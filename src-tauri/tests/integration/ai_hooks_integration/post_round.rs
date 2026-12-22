use serde_json::json;
use sqllumen_lib::ai::harness::hooks::{
    BatchResult, FAILURES_BEFORE_NOTICE, HarnessHook, HookSet, INVALID_ROUNDS_BEFORE_ANSWER,
    Observation, ObservedCall, PostRoundDecision, SearchStallHook, ToolErrorRetryHook,
    ZeroResultStreakHook,
};
use sqllumen_lib::ai::tools::{ToolKind, ToolOutcome, ToolStatus, ValidatedInput};

use super::{SEARCH_TOOL, fixture_text, observed, search_input, search_result};

const READ_TOOL: &str = "read_data";
const NO_RESULTS: usize = 0;
const SOME_RESULTS: usize = 3;
const STALLED_ROUNDS_BEFORE_ANSWER: usize = 2;

fn evidence(keys: &[&str]) -> BatchResult {
    observed(Observation::Evidence {
        evidence: keys.iter().map(|key| key.to_string()).collect(),
    })
}

#[test]
fn observations_follow_outcomes() {
    let search = search_input("late deliveries");
    let plain = ValidatedInput::new(json!({ "table": "orders" }));
    let counted = ToolOutcome::completed_text("rows").counted(SOME_RESULTS);
    let empty = ToolOutcome::completed_text("none").counted(NO_RESULTS);
    let uncounted = ToolOutcome::completed_text("done");
    let rejected = ToolOutcome::ended(ToolStatus::Rejected, "no");
    let failed = ToolOutcome::ended(ToolStatus::TimedOut, "slow");
    let observe = |input: &ValidatedInput, outcome: &ToolOutcome| {
        Observation::from_call(&ObservedCall {
            tool: SEARCH_TOOL,
            kind: None,
            input: Some(input),
            outcome,
        })
    };
    let unmeasured_read = Observation::from_call(&ObservedCall {
        tool: READ_TOOL,
        kind: Some(ToolKind::DatabaseRead),
        input: Some(&plain),
        outcome: &uncounted,
    });

    let found = observe(&search, &counted);
    let nothing = observe(&search, &empty);
    let defaulted = observe(&plain, &uncounted);

    assert_eq!(
        found,
        Observation::Search {
            request: search.search.clone().expect("search"),
            result_count: SOME_RESULTS,
            evidence: vec![format!("{SEARCH_TOOL}:{}", search.canonical_key)]
        }
    );
    assert_eq!(
        nothing,
        Observation::Search {
            request: search.search.clone().expect("search"),
            result_count: NO_RESULTS,
            evidence: Vec::new()
        }
    );
    assert_eq!(
        defaulted,
        Observation::Evidence {
            evidence: vec![format!("{SEARCH_TOOL}:{}", plain.canonical_key)]
        }
    );
    assert_eq!(
        unmeasured_read,
        Observation::Evidence {
            evidence: Vec::new()
        }
    );
    assert_eq!(observe(&plain, &rejected), Observation::Refused);
    assert_eq!(observe(&plain, &failed), Observation::Failure);
}

#[test]
fn three_distinct_empty_searches_in_a_row_request_an_answer() {
    let mut hook = ZeroResultStreakHook::default();

    let first = hook.after_round(&mut [
        search_result("late", NO_RESULTS),
        search_result("late", NO_RESULTS),
    ]);
    let second = hook.after_round(&mut [search_result("postal", NO_RESULTS)]);
    let third = hook.after_round(&mut [search_result("barcode", NO_RESULTS)]);
    hook.on_evidence_replaced();
    let after_reset = hook.after_round(&mut [search_result("label", NO_RESULTS)]);
    let found = hook.after_round(&mut [search_result("orders", SOME_RESULTS)]);

    assert_eq!(
        (first, second),
        (PostRoundDecision::Continue, PostRoundDecision::Continue)
    );
    assert_eq!(third, PostRoundDecision::Answer);
    assert_eq!(
        (after_reset, found),
        (PostRoundDecision::Continue, PostRoundDecision::Continue)
    );
}

#[test]
fn second_consecutive_failure_of_a_tool_adds_a_notice() {
    let mut hook = ToolErrorRetryHook::default();

    let first = hook.after_round(&mut [observed(Observation::Failure)]);
    let refused = hook.after_round(&mut [observed(Observation::Refused)]);
    let second = hook.after_round(&mut [observed(Observation::Failure)]);
    let recovered = hook.after_round(&mut [evidence(&["table:orders"])]);
    let after_recovery = hook.after_round(&mut [observed(Observation::Failure)]);

    assert_eq!(
        (first, refused),
        (PostRoundDecision::Continue, PostRoundDecision::Continue)
    );
    assert_eq!(
        second,
        PostRoundDecision::Notice(fixture_text("retryNotice"))
    );
    assert_eq!(
        (recovered, after_recovery),
        (PostRoundDecision::Continue, PostRoundDecision::Continue)
    );
}

#[test]
fn invalid_requests_get_a_fix_notice_and_more_rounds_before_the_answer() {
    let mut hooks = HookSet::standard();
    let invalid_request = Observation::from_call(&ObservedCall {
        tool: READ_TOOL,
        kind: Some(ToolKind::DatabaseRead),
        input: None,
        outcome: &ToolOutcome::ended(ToolStatus::Failed, "Missing limit"),
    });
    assert_eq!(invalid_request, Observation::InvalidRequest);
    let mut invalid = [observed(invalid_request)];
    let mut decisions = Vec::new();
    for _ in 0..INVALID_ROUNDS_BEFORE_ANSWER {
        decisions.push(hooks.after_round(&mut invalid));
    }

    let mut expected = vec![PostRoundDecision::Continue; INVALID_ROUNDS_BEFORE_ANSWER];
    expected[FAILURES_BEFORE_NOTICE - 1] =
        PostRoundDecision::Notice(fixture_text("invalidRequestNotice"));
    expected[INVALID_ROUNDS_BEFORE_ANSWER - 1] = PostRoundDecision::Answer;
    assert_eq!(decisions, expected);
}

#[test]
fn rounds_without_new_evidence_warn_then_end_the_investigation() {
    let mut hook = SearchStallHook::default();
    let mut decisions = vec![hook.after_round(&mut [evidence(&["table:orders"])])];
    for _ in 0..STALLED_ROUNDS_BEFORE_ANSWER {
        decisions.push(hook.after_round(&mut [evidence(&["table:orders"])]));
    }
    decisions.push(hook.after_round(&mut [observed(Observation::Failure)]));
    decisions.push(hook.after_round(&mut [observed(Observation::Refused)]));
    hook.on_evidence_replaced();
    decisions.push(hook.after_round(&mut [evidence(&["table:orders"])]));

    assert_eq!(
        decisions,
        vec![
            PostRoundDecision::Continue,
            PostRoundDecision::Continue,
            PostRoundDecision::Stalled {
                notices: Vec::new()
            },
            PostRoundDecision::Continue,
            PostRoundDecision::Answer,
            PostRoundDecision::Continue,
        ]
    );
}

#[test]
fn hook_set_combines_notices_and_prefers_answers() {
    let mut hooks = HookSet::standard();
    let mut failing = [observed(Observation::Failure)];

    let first = hooks.after_round(&mut failing);
    let second = hooks.after_round(&mut failing);
    let third = hooks.after_round(&mut failing);
    let fourth = hooks.after_round(&mut failing);

    assert_eq!(first, PostRoundDecision::Continue);
    assert_eq!(
        second,
        PostRoundDecision::Stalled {
            notices: vec![fixture_text("retryNotice")]
        }
    );
    assert_eq!(
        (third, fourth),
        (PostRoundDecision::Continue, PostRoundDecision::Answer)
    );
}
