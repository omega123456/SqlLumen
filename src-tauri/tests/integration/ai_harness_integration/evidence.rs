use serde_json::{Value, json};
use sqllumen_lib::ai::harness::events::TurnOutcome;
use sqllumen_lib::ai::harness::evidence::{EvidenceLedger, LedgerEntry};
use sqllumen_lib::ai::harness::transcript::ReadOutcome;
use sqllumen_lib::ai::provider::{ConversationItem, ToolChoice};
use sqllumen_lib::ai::tool_results::Completeness;
use sqllumen_lib::ai::tools::{ToolKind, ToolOutcome, ToolStatus};

use super::{SEARCH_TOOL, fixture, tool_harness};
use crate::common::ai_fixtures::{
    FakeBehaviour, FakeTool, native_call, probe_round, text_round, tool_round,
};

const ANSWER: &str = "Only shop.bookings matched; no count was read.";
const SEARCH_ROUNDS: usize = 5;
const STALLED_ROUND_REQUEST: usize = 4;
const FORCED_ANSWER_REQUEST: usize = 6;

fn evidence_fixture(key: &str) -> Value {
    fixture("evidence")[key].clone()
}

fn evidence_text(key: &str) -> String {
    evidence_fixture(key)
        .as_str()
        .unwrap_or_default()
        .to_string()
}

struct Call<'a> {
    kind: ToolKind,
    status: ToolStatus,
    target: Option<&'a str>,
    evidence: &'a [String],
    completeness: Completeness,
}

fn record(ledger: &mut EvidenceLedger, call: Call<'_>) -> Option<ReadOutcome> {
    ledger.record(&LedgerEntry {
        kind: Some(call.kind),
        status: call.status,
        target: call.target,
        evidence: call.evidence,
        completeness: call.completeness,
    })
}

fn read(status: ToolStatus, completeness: Completeness) -> Call<'static> {
    Call {
        kind: ToolKind::DatabaseRead,
        status,
        target: None,
        evidence: &[],
        completeness,
    }
}

#[test]
fn ledger_names_the_next_useful_step_and_summarises_without_promoting_guesses() {
    let mut ledger = EvidenceLedger::default();
    let candidates: Vec<String> = serde_json::from_value(evidence_fixture("candidates")).unwrap();
    let inspected_first = evidence_text("inspected");
    let mut corrections = vec![ledger.correction(true)];
    let empty_summary = ledger.summary();

    let search = Call {
        kind: ToolKind::SchemaSearch,
        status: ToolStatus::Completed,
        target: None,
        evidence: &candidates,
        completeness: Completeness::Complete,
    };
    let inspect_first = inspection(&inspected_first);
    let mut outcomes = vec![
        record(&mut ledger, search),
        record(&mut ledger, inspect_first),
    ];
    corrections.push(ledger.correction(true));
    let inspect_second = inspection("`shop`.`booking_import`");
    outcomes.push(record(&mut ledger, inspect_second));
    corrections.push(ledger.correction(true));
    corrections.push(ledger.correction(false));
    outcomes.push(record(
        &mut ledger,
        read(ToolStatus::Completed, Completeness::Complete),
    ));
    corrections.push(ledger.correction(true));
    outcomes.push(record(
        &mut ledger,
        read(ToolStatus::Completed, Completeness::Incomplete),
    ));
    outcomes.push(record(
        &mut ledger,
        read(ToolStatus::Failed, Completeness::Complete),
    ));
    corrections.push(ledger.correction(true));
    outcomes.push(record(
        &mut ledger,
        read(ToolStatus::Rejected, Completeness::Complete),
    ));
    corrections.push(ledger.correction(true));

    assert_eq!(json!(corrections), evidence_fixture("corrections"));
    assert_eq!(empty_summary, evidence_text("emptySummary"));
    assert_eq!(ledger.summary(), evidence_text("summary"));
    assert_eq!(
        outcomes,
        vec![
            None,
            None,
            None,
            Some(ReadOutcome::Successful),
            Some(ReadOutcome::Limited),
            Some(ReadOutcome::Unsuccessful),
            Some(ReadOutcome::Unsuccessful),
        ]
    );
}

fn inspection(target: &str) -> Call<'_> {
    Call {
        kind: ToolKind::SchemaMetadata,
        status: ToolStatus::Completed,
        target: Some(target),
        evidence: &[],
        completeness: Completeness::Complete,
    }
}

#[tokio::test]
async fn stalled_rounds_get_one_named_next_step_and_the_forced_answer_gets_the_evidence_summary() {
    let reply =
        ToolOutcome::completed_text("shop.bookings").evidenced(vec!["shop.bookings".into()]);
    let tools = tool_harness(vec![FakeTool::new(
        SEARCH_TOOL,
        ToolKind::SchemaSearch,
        FakeBehaviour::Reply(Box::new(reply)),
    )]);
    let key = tools.harness.open_chat();
    let mut rounds = vec![probe_round()];
    for round in 0..SEARCH_ROUNDS {
        let call_id = format!("call_{round}");
        let query = json!({ "query": format!("booking {round}") });
        rounds.push(tool_round(vec![native_call(&call_id, SEARCH_TOOL, query)]));
    }
    rounds.push(text_round(ANSWER));
    tools.harness.model.push_all(rounds);

    let summary = tools
        .harness
        .ask(&key, "How many bookings yesterday?")
        .await;

    let requests = tools.harness.model.requests();
    let stalled_notice = ConversationItem::User {
        text: evidence_text("stalledNotice"),
    };
    let final_notice = ConversationItem::User {
        text: evidence_text("finalNotice"),
    };
    assert_eq!(summary.outcome, TurnOutcome::EvidenceExhausted);
    assert_eq!(
        requests[STALLED_ROUND_REQUEST].conversation.last(),
        Some(&stalled_notice)
    );
    assert_eq!(
        requests[FORCED_ANSWER_REQUEST].conversation.last(),
        Some(&final_notice)
    );
    assert_eq!(
        requests[FORCED_ANSWER_REQUEST].tools,
        requests[STALLED_ROUND_REQUEST].tools
    );
    assert_eq!(
        requests[STALLED_ROUND_REQUEST].tool_choice,
        ToolChoice::Auto
    );
    assert_eq!(
        requests[FORCED_ANSWER_REQUEST].tool_choice,
        ToolChoice::None
    );
}
