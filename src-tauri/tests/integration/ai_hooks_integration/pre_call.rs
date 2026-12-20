use serde_json::{Value, json};
use sqllumen_lib::ai::harness::budget::HarnessLimits;
use sqllumen_lib::ai::harness::events::{ModelPhase, TurnOutcome};
use sqllumen_lib::ai::harness::hooks::{
    AcceptedCall, BatchResult, CallCapHook, CandidateCall, HarnessHook, HookPhase, HookSet,
    MEMORY_REVIEW_REASON_CODE, MEMORY_REVIEW_TOOL, MemoryReviewHook, PreToolContext,
    PreToolDecision, QuerySizeHook, RepeatCallHook, SearchSyntaxHook, TurnEndContext,
    TurnEndDecision, ZeroResultNarrowingHook,
};
use sqllumen_lib::ai::harness::transcript::Transcript;
use sqllumen_lib::ai::tools::memory::SAVE_MEMORY_TOOL;
use sqllumen_lib::ai::tools::{SearchMatching, ToolKind, ToolStatus, ValidatedInput};

use super::{
    SEARCH_TOOL, fixture_text, result_record, search_input, search_input_matching, search_result,
    search_result_matching, transcript_with,
};

const FIRST_POSITION: usize = 0;
const LAST_ALLOWED_POSITION: usize = 4;
const FIRST_DENIED_POSITION: usize = 5;
const NO_RESULTS: usize = 0;
const OVERSIZED_QUERY_CHARACTERS: usize = 201;
const WORDY_QUERY: &str = "one two three four five six seven eight nine";

struct Check<'a> {
    input: &'a ValidatedInput,
    arguments: &'a Value,
    position: usize,
}

struct History<'a> {
    transcript: &'a Transcript,
    earlier_in_round: &'a [AcceptedCall],
}

fn decide(hook: &dyn HarnessHook, check: &Check<'_>, transcript: &Transcript) -> PreToolDecision {
    let history = History {
        transcript,
        earlier_in_round: &[],
    };
    decide_with_earlier(hook, check, &history)
}

fn decide_with_earlier(
    hook: &dyn HarnessHook,
    check: &Check<'_>,
    history: &History<'_>,
) -> PreToolDecision {
    let limits = HarnessLimits::default();
    let call = CandidateCall {
        tool: SEARCH_TOOL,
        kind: ToolKind::SchemaSearch,
        arguments: check.arguments,
        input: check.input,
        position: check.position,
    };
    let context = PreToolContext {
        transcript: history.transcript,
        earlier_in_round: history.earlier_in_round,
        limits: &limits,
        phase: HookPhase::Investigating,
    };
    hook.before_call(&call, &context)
}

fn check_at<'a>(input: &'a ValidatedInput, arguments: &'a Value, position: usize) -> Check<'a> {
    Check {
        input,
        arguments,
        position,
    }
}

fn deny(key: &str) -> PreToolDecision {
    PreToolDecision::Deny(fixture_text(key))
}

#[test]
fn call_cap_allows_five_calls_per_round() {
    let input = search_input("orders");
    let arguments = json!({ "query": "orders" });
    let empty = Transcript::default();

    let last_allowed = decide(
        &CallCapHook,
        &check_at(&input, &arguments, LAST_ALLOWED_POSITION),
        &empty,
    );
    let first_denied = decide(
        &CallCapHook,
        &check_at(&input, &arguments, FIRST_DENIED_POSITION),
        &empty,
    );

    assert_eq!(last_allowed, PreToolDecision::Allow);
    assert_eq!(first_denied, deny("callCapDenial"));
}

#[test]
fn repeated_calls_are_denied_in_the_round_earlier_and_after_refusal() {
    let input = search_input("orders");
    let arguments = json!({ "query": "orders" });
    let check = check_at(&input, &arguments, FIRST_POSITION);
    let earlier = [AcceptedCall {
        tool: SEARCH_TOOL.to_string(),
        canonical_key: input.canonical_key.clone(),
    }];
    let completed = transcript_with(result_record(&input, ToolStatus::Completed));
    let rejected = transcript_with(result_record(&input, ToolStatus::Rejected));
    let other = search_input("deliveries");

    let no_transcript = Transcript::default();
    let history = History {
        transcript: &no_transcript,
        earlier_in_round: &earlier,
    };
    let same_round = decide_with_earlier(&RepeatCallHook, &check, &history);
    let earlier_result = decide(&RepeatCallHook, &check, &completed);
    let refused = decide(&RepeatCallHook, &check, &rejected);
    let different = decide(
        &RepeatCallHook,
        &check_at(&other, &arguments, FIRST_POSITION),
        &completed,
    );

    assert_eq!(same_round, deny("repeatInRoundDenial"));
    assert_eq!(earlier_result, deny("repeatEarlierDenial"));
    assert_eq!(refused, deny("refusedRepeatDenial"));
    assert_eq!(different, PreToolDecision::Allow);
}

#[test]
fn search_syntax_and_size_are_checked() {
    let arguments = json!({});
    let empty = Transcript::default();
    let cases = [
        ("orders OR deliveries", "operatorDenial"),
        ("orders%", "wildcardDenial"),
        ("   ", "emptyDenial"),
    ];
    for (query, denial) in cases {
        let input = search_input(query);
        assert_eq!(
            decide(
                &SearchSyntaxHook,
                &check_at(&input, &arguments, FIRST_POSITION),
                &empty
            ),
            deny(denial)
        );
    }
    let wordy = search_input(WORDY_QUERY);
    let long = search_input(&"x".repeat(OVERSIZED_QUERY_CHARACTERS));
    let plain = search_input("late deliveries");
    let not_a_search = ValidatedInput::new(json!({ "table": "orders" }));

    assert_eq!(
        decide(
            &QuerySizeHook,
            &check_at(&wordy, &arguments, FIRST_POSITION),
            &empty
        ),
        deny("sizeDenial")
    );
    assert_eq!(
        decide(
            &QuerySizeHook,
            &check_at(&long, &arguments, FIRST_POSITION),
            &empty
        ),
        deny("lengthDenial")
    );

    assert_eq!(
        decide(
            &QuerySizeHook,
            &check_at(&plain, &arguments, FIRST_POSITION),
            &empty
        ),
        PreToolDecision::Allow
    );
    assert_eq!(
        decide(
            &SearchSyntaxHook,
            &check_at(&not_a_search, &arguments, FIRST_POSITION),
            &empty
        ),
        PreToolDecision::Allow
    );
}

#[test]
fn concept_and_pattern_searches_skip_the_literal_syntax_checks() {
    let arguments = json!({});
    let empty = Transcript::default();
    let sentence = search_input_matching(
        "bookings made yesterday OR cancelled ones",
        SearchMatching::Concept,
    );
    let wordy = search_input_matching(WORDY_QUERY, SearchMatching::Concept);
    let pattern = search_input_matching("D1[0-9]* fails?", SearchMatching::Pattern);

    let syntax = decide(
        &SearchSyntaxHook,
        &check_at(&sentence, &arguments, FIRST_POSITION),
        &empty,
    );
    let size = decide(
        &QuerySizeHook,
        &check_at(&wordy, &arguments, FIRST_POSITION),
        &empty,
    );

    let pattern_syntax = decide(
        &SearchSyntaxHook,
        &check_at(&pattern, &arguments, FIRST_POSITION),
        &empty,
    );

    assert_eq!(
        (syntax, size, pattern_syntax),
        (
            PreToolDecision::Allow,
            PreToolDecision::Allow,
            PreToolDecision::Allow
        )
    );
}

#[test]
fn narrowing_an_empty_search_is_denied_until_evidence_is_replaced() {
    let mut hook = ZeroResultNarrowingHook::default();
    let mut batch: Vec<BatchResult> = vec![search_result("late deliveries", NO_RESULTS)];
    hook.after_round(&mut batch);
    let arguments = json!({});
    let empty = Transcript::default();
    let narrower = search_input("late deliveries postal");
    let broader = search_input("late");

    let narrowed = decide(
        &hook,
        &check_at(&narrower, &arguments, FIRST_POSITION),
        &empty,
    );
    let widened = decide(
        &hook,
        &check_at(&broader, &arguments, FIRST_POSITION),
        &empty,
    );
    hook.on_evidence_replaced();
    let after_reset = decide(
        &hook,
        &check_at(&narrower, &arguments, FIRST_POSITION),
        &empty,
    );

    let mut substring_hook = ZeroResultNarrowingHook::default();
    substring_hook.after_round(&mut [search_result_matching(
        "late deliveries",
        NO_RESULTS,
        SearchMatching::Substring,
    )]);
    let extended = search_input_matching("late deliveries_v2", SearchMatching::Substring);
    let reordered = search_input_matching("deliveries late", SearchMatching::Substring);
    let substring_decisions = [&extended, &reordered].map(|input| {
        decide(
            &substring_hook,
            &check_at(input, &arguments, FIRST_POSITION),
            &empty,
        )
    });
    let mut concept_hook = ZeroResultNarrowingHook::default();
    concept_hook.after_round(&mut [search_result_matching(
        "late deliveries",
        NO_RESULTS,
        SearchMatching::Concept,
    )]);
    let concept_narrower = search_input_matching("late deliveries postal", SearchMatching::Concept);
    let concept_decision = decide(
        &concept_hook,
        &check_at(&concept_narrower, &arguments, FIRST_POSITION),
        &empty,
    );

    assert_eq!(narrowed, deny("narrowingDenial"));
    assert_eq!(
        substring_decisions,
        [deny("narrowingDenial"), PreToolDecision::Allow]
    );
    assert_eq!(concept_decision, PreToolDecision::Allow);
    assert_eq!(
        (widened, after_reset),
        (PreToolDecision::Allow, PreToolDecision::Allow)
    );
}

#[test]
fn hook_set_runs_the_safety_policy_first() {
    let hooks = HookSet::standard();
    let input = search_input("orders");
    let forbidden = json!({ "query": "orders", "commit": true });
    let limits = HarnessLimits::default();
    let transcript = Transcript::default();
    let call = CandidateCall {
        tool: SEARCH_TOOL,
        kind: ToolKind::DatabaseRead,
        arguments: &forbidden,
        input: &input,
        position: FIRST_POSITION,
    };
    let context = PreToolContext {
        transcript: &transcript,
        earlier_in_round: &[],
        limits: &limits,
        phase: HookPhase::Investigating,
    };

    let decision = hooks.before_call(&call, &context);

    let PreToolDecision::Deny(reason) = decision else {
        panic!("the safety policy must deny");
    };
    assert!(
        reason.starts_with("The database safety policy refused this request because committing")
    );
}

#[test]
fn memory_review_hook_filters_calls_by_phase_and_checks_turn_end_gate() {
    let mut hook = MemoryReviewHook;
    let limits = HarnessLimits::default();
    let mut transcript = Transcript::default();
    transcript.push_exchange("hello".to_string());

    let review_ctx = PreToolContext {
        transcript: &transcript,
        earlier_in_round: &[],
        limits: &limits,
        phase: HookPhase::TurnEnd(MEMORY_REVIEW_REASON_CODE),
    };
    let input = search_input("orders");
    let args = json!({ "query": "orders" });
    let search_call = CandidateCall {
        tool: SEARCH_TOOL,
        kind: ToolKind::SchemaSearch,
        arguments: &args,
        input: &input,
        position: FIRST_POSITION,
    };
    assert!(matches!(
        hook.before_call(&search_call, &review_ctx),
        PreToolDecision::Deny(_)
    ));
    let save_call = CandidateCall {
        tool: SAVE_MEMORY_TOOL,
        kind: ToolKind::MemoryWrite,
        arguments: &args,
        input: &input,
        position: FIRST_POSITION,
    };
    assert_eq!(
        hook.before_call(&save_call, &review_ctx),
        PreToolDecision::Allow
    );

    let follow_up_with_summary = TurnEndContext {
        transcript: &transcript,
        outcome: TurnOutcome::Answered,
        has_earlier_summary: true,
        offered_kinds: &[ToolKind::MemoryWrite],
    };
    let TurnEndDecision::Continue(prompt) = hook.on_turn_end(&follow_up_with_summary) else {
        panic!("follow-up with summary must qualify for memory review");
    };
    assert_eq!(prompt.tool, MEMORY_REVIEW_TOOL);
    assert_eq!(prompt.phase, ModelPhase::ReviewingMemories);
    assert_eq!(
        prompt.payload,
        r#"{"event":"turnEnd","review":"memory","writeLimit":3}"#
    );

    let round_limit = TurnEndContext {
        transcript: &transcript,
        outcome: TurnOutcome::RoundLimit,
        has_earlier_summary: true,
        offered_kinds: &[ToolKind::MemoryWrite],
    };
    assert_eq!(hook.on_turn_end(&round_limit), TurnEndDecision::Finish);
}
