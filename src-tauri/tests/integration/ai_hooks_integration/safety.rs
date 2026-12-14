use std::sync::Arc;

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::{AccessOverrides, AccessSetting};
use sqllumen_lib::ai::harness::events::{AssistantEventPayload, TurnOutcome};
use sqllumen_lib::ai::harness::hooks::database_safety::{SafetyRequest, evaluate};
use sqllumen_lib::ai::tools::{CapabilityProvider, ProviderOrigin, ToolKind};

use super::{fixture, fixture_text};
use crate::ai_harness_integration::{result_statuses, transcript};
use crate::common::ai_fixtures::{
    AssistantHarness, FakeBehaviour, FakeCapabilityProvider, FakeTool, native_call, probe_round,
    text_round, tool_round,
};

const READ_TOOL: &str = "read_rows";
const QUESTION: &str = "Count failed deliveries";

#[test]
fn safety_policy_classifies_requested_operations() {
    for case in fixture("safetyCases").as_array().expect("cases") {
        let kind: Option<ToolKind> = serde_json::from_value(case["kind"].clone()).expect("kind");
        let request = SafetyRequest {
            tool: READ_TOOL,
            kind,
            arguments: &case["arguments"],
        };

        let verdict = serde_json::to_value(evaluate(&request)).expect("verdict serializes");

        assert_eq!(verdict, case["expected"], "{}", case["name"]);
    }
}

fn denials(harness: &AssistantHarness) -> Vec<String> {
    harness
        .events
        .events()
        .iter()
        .filter_map(|event| match &event.payload {
            AssistantEventPayload::ToolCallDenied { reason, .. } => Some(reason.clone()),
            _ => None,
        })
        .collect()
}

fn approval_events(harness: &AssistantHarness) -> Vec<Value> {
    harness
        .events
        .events()
        .iter()
        .filter(|event| {
            matches!(
                event.payload,
                AssistantEventPayload::ApprovalRequested { .. }
            )
        })
        .map(|event| json!(event.payload))
        .collect()
}

#[tokio::test]
async fn forbidden_requests_are_denied_even_with_reads_on_and_approval_off() {
    let harness = AssistantHarness::new();
    let reader = FakeCapabilityProvider::new(
        ProviderOrigin::BuiltIn,
        vec![FakeTool::new(
            READ_TOOL,
            ToolKind::DatabaseRead,
            FakeBehaviour::RequestApproval,
        )],
    );
    harness
        .runtime
        .register_provider(Arc::clone(&reader) as Arc<dyn CapabilityProvider>);
    let key = harness.open_chat();
    let permissive = AccessOverrides {
        allow_select: AccessSetting::On,
        require_approval: AccessSetting::Off,
    };
    harness
        .runtime
        .set_chat_access(&key, permissive)
        .expect("access");
    let calls = fixture("forbiddenRequests")
        .as_array()
        .expect("requests")
        .iter()
        .enumerate()
        .map(|(position, arguments)| {
            native_call(&format!("call_{position}"), READ_TOOL, arguments.clone())
        })
        .collect();
    harness.model.push_all(vec![
        probe_round(),
        tool_round(calls),
        text_round(&fixture_text("sqlDraftAnswer")),
    ]);

    let summary = harness.ask(&key, QUESTION).await;

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    assert_eq!(reader.invoked_tools(), Vec::<String>::new());
    assert_eq!(approval_events(&harness), Vec::<Value>::new());
    assert_eq!(harness.runtime.approvals().pending(), Vec::new());
    let statuses = result_statuses(&transcript(&harness, &key));
    assert_eq!(json!(statuses), fixture("deniedRoundStatuses"));
    assert_eq!(denials(&harness)[0], fixture_text("commitDenial"));
}
