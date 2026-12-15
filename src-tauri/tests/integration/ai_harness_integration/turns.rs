use serde_json::{Value, json};
use sqllumen_lib::ai::harness::StartTurnRequest;
use sqllumen_lib::ai::harness::budget::{
    DEFAULT_MAX_CALLS_PER_ROUND, DEFAULT_ROUND_LIMIT, HarnessLimits,
};
use sqllumen_lib::ai::harness::events::{AssistantEventPayload, TurnOutcome};
use sqllumen_lib::ai::harness::instructions::TurnPreparation;
use sqllumen_lib::ai::provider::{
    ConversationItem, ModelSettings, ProviderError, ProviderErrorKind,
};
use sqllumen_lib::ai::tools::{ProviderOrigin, ToolKind};

use super::{
    SEARCH_TOOL, SLOW_TOOL, fixture, fixture_text, search_tool, start, tool_harness, transcript,
    wait_for,
};
use crate::common::ai_fixtures::{
    AssistantHarness, FakeBehaviour, FakeCapabilityProvider, FakeTool, RecordedInvocation,
    ScriptedRound, TEST_CONNECTION_ID, TEST_CONNECTION_LABEL, event_kinds, native_call,
    probe_round, text_round, tool_round,
};

const QUESTION: &str = "Where is shipment status stored?";
const ANSWER: &str = "Shipment status lives in shop.deliveries.status.";
const SEARCH_REPLY: &str = "shop.deliveries.status (varchar)";
const FIRST_ROUND: usize = 1;
const SECOND_ROUND: usize = 2;
const PROBE_AND_FIRST_ROUND: usize = 2;
const SMALL_ROUND_LIMIT: usize = 3;
const FIRST_GENERATION: u64 = 1;
const SERVER_FAILURE: &str = "HTTP 503: overloaded";

#[tokio::test]
async fn plain_text_answer_is_committed_without_tools() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness
        .model
        .push_all(vec![probe_round(), text_round(ANSWER)]);

    let summary = harness.ask(&key, QUESTION).await;

    assert_eq!(
        (summary.outcome, summary.final_round, summary.error),
        (TurnOutcome::Answered, FIRST_ROUND, None)
    );
    assert_eq!(transcript(&harness, &key), fixture("plainAnswerTranscript"));
    assert_eq!(
        json!(event_kinds(&harness.events.events())),
        fixture("plainAnswerEventKinds")
    );
}

#[tokio::test]
async fn text_that_looks_like_a_tool_call_never_runs_a_tool() {
    let tools = tool_harness(vec![search_tool(SEARCH_REPLY)]);
    let key = tools.harness.open_chat();
    let lookalike = fixture_text("toolCallLookalike");
    tools
        .harness
        .model
        .push_all(vec![probe_round(), text_round(&lookalike)]);

    let summary = tools.harness.ask(&key, QUESTION).await;

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    assert_eq!(tools.provider.invoked_tools(), Vec::<String>::new());
}

#[tokio::test]
async fn native_tool_call_runs_and_feeds_the_next_round() {
    let tools = tool_harness(vec![search_tool(SEARCH_REPLY)]);
    let key = tools.harness.open_chat();
    let call = native_call("call_1", SEARCH_TOOL, json!({ "query": "shipment status" }));
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![call]),
        text_round(ANSWER),
    ]);

    let summary = tools.harness.ask(&key, QUESTION).await;

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    assert_eq!(summary.final_round, SECOND_ROUND);
    let invocation: &RecordedInvocation = &tools.provider.invocations()[0];
    assert_eq!(invocation.canonical, json!({ "query": "shipment status" }));
    assert_eq!(
        json!({ "permissions": invocation.permissions.effective, "budget": invocation.budget }),
        fixture("defaultInvocationLimits")
    );
    let created: Vec<ModelSettings> = tools
        .harness
        .factory
        .created_with
        .lock()
        .expect("factory lock")
        .clone();
    assert_eq!(created, vec![tools.harness.settings()]);
    let system_prompt = format!("{:?}", tools.harness.model.requests()[1].conversation[0]);
    assert!(system_prompt.contains(TEST_CONNECTION_LABEL));
    assert_eq!(invocation.identity.connection_id, TEST_CONNECTION_ID);
    assert_eq!(
        invocation
            .identity
            .pool_generation
            .map(|generation| generation.0),
        Some(FIRST_GENERATION)
    );
    let last_request = tools.harness.model.requests().pop().expect("answer round");
    let tool_result = ConversationItem::ToolResult {
        call_id: "call_1".to_string(),
        content: SEARCH_REPLY.to_string(),
    };
    assert!(last_request.conversation.contains(&tool_result));
}

fn requested_tool_names(harness: &AssistantHarness) -> Vec<Vec<String>> {
    harness
        .model
        .requests()
        .iter()
        .map(|request| request.tools.iter().map(|tool| tool.name.clone()).collect())
        .collect()
}

#[tokio::test]
async fn unsupported_model_requires_setup_and_the_verdict_is_cached() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push(text_round("I cannot call tools"));

    let first = harness.ask(&key, QUESTION).await;
    let second = harness.ask(&key, QUESTION).await;

    assert_eq!(first.outcome, TurnOutcome::SetupRequired);
    assert_eq!(first.error, Some(fixture_text("textOnlySetupError")));
    assert_eq!(second.outcome, TurnOutcome::SetupRequired);
    assert_eq!(
        json!(requested_tool_names(&harness)),
        fixture("probeOnlyRequests")
    );
    assert_eq!(transcript(&harness, &key), json!({ "exchanges": [] }));
}

#[tokio::test]
async fn provider_failure_fails_the_turn_and_discards_the_question() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    let failure = ProviderError::new(ProviderErrorKind::Server, SERVER_FAILURE);
    harness
        .model
        .push_all(vec![probe_round(), ScriptedRound::Fail(failure)]);

    let summary = harness.ask(&key, QUESTION).await;

    assert_eq!(
        (summary.outcome, summary.error),
        (TurnOutcome::Failed, Some(SERVER_FAILURE.to_string()))
    );
    assert_eq!(transcript(&harness, &key), json!({ "exchanges": [] }));
}

#[tokio::test]
async fn stopping_a_turn_cancels_the_model_stream() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness
        .model
        .push_all(vec![probe_round(), ScriptedRound::WaitForCancel]);

    let started = start(&harness, &key, QUESTION);
    wait_for(|| harness.model.requests().len() == PROBE_AND_FIRST_ROUND).await;
    let stopped = harness.runtime.stop_turn(&key).expect("chat exists");
    let summary = started.completion.await.expect("turn completes");

    assert!(stopped);
    assert_eq!(summary.outcome, TurnOutcome::Stopped);
    assert_eq!(transcript(&harness, &key), json!({ "exchanges": [] }));
}

#[tokio::test]
async fn stopping_during_a_tool_call_cancels_the_tool() {
    let slow = FakeTool::new(
        SLOW_TOOL,
        ToolKind::SchemaMetadata,
        FakeBehaviour::WaitForCancel,
    );
    let tools = tool_harness(vec![slow]);
    let key = tools.harness.open_chat();
    let call = native_call("call_slow", SLOW_TOOL, json!({ "table": "deliveries" }));
    tools
        .harness
        .model
        .push_all(vec![probe_round(), tool_round(vec![call])]);

    let started = start(&tools.harness, &key, QUESTION);
    wait_for(|| !tools.provider.invocations().is_empty()).await;
    tools.harness.runtime.stop_turn(&key).expect("chat exists");
    let summary = started.completion.await.expect("turn completes");

    assert_eq!(summary.outcome, TurnOutcome::Stopped);
    assert_eq!(
        super::result_statuses(&transcript(&tools.harness, &key)),
        vec![json!("cancelled")]
    );
}

#[tokio::test]
async fn round_limit_forces_a_final_answer() {
    let limits = HarnessLimits {
        round_limit: SMALL_ROUND_LIMIT,
        max_calls_per_round: DEFAULT_MAX_CALLS_PER_ROUND,
    };
    let harness = AssistantHarness::with_limits(limits);
    let provider =
        FakeCapabilityProvider::new(ProviderOrigin::BuiltIn, vec![search_tool(SEARCH_REPLY)]);
    harness.runtime.register_provider(provider);
    let key = harness.open_chat();
    harness.model.push(probe_round());
    for round in 0..SMALL_ROUND_LIMIT {
        let call = native_call(
            &format!("call_{round}"),
            SEARCH_TOOL,
            json!({ "query": format!("orders {round}") }),
        );
        harness.model.push(tool_round(vec![call]));
    }
    harness.model.push(text_round(ANSWER));

    let summary = harness.ask(&key, QUESTION).await;

    assert_eq!(
        (summary.outcome, summary.final_round),
        (TurnOutcome::RoundLimit, SMALL_ROUND_LIMIT + 1)
    );
    assert_eq!(
        HarnessLimits::default(),
        HarnessLimits {
            round_limit: DEFAULT_ROUND_LIMIT,
            max_calls_per_round: DEFAULT_MAX_CALLS_PER_ROUND
        }
    );
}

#[tokio::test]
async fn one_turn_per_chat_while_other_chats_proceed() {
    let harness = AssistantHarness::new();
    let session = harness.open_session();
    let busy = harness.new_chat(&session);
    let other = harness.new_chat(&session);
    harness.model.push_all(vec![
        probe_round(),
        ScriptedRound::WaitForCancel,
        text_round(ANSWER),
    ]);

    let started = start(&harness, &busy, QUESTION);
    wait_for(|| harness.model.requests().len() == PROBE_AND_FIRST_ROUND).await;
    let second_on_busy = harness.runtime.start_turn(StartTurnRequest {
        key: busy.clone(),
        question: QUESTION.to_string(),
        model: harness.settings(),
        preparation: TurnPreparation::default(),
    });
    let other_summary = harness.ask(&other, QUESTION).await;
    harness.runtime.stop_turn(&busy).expect("chat exists");
    let busy_summary = started.completion.await.expect("turn completes");

    assert_eq!(second_on_busy.err(), Some(fixture_text("turnActiveError")));
    assert_eq!(other_summary.outcome, TurnOutcome::Answered);
    assert_eq!(busy_summary.outcome, TurnOutcome::Stopped);
    let empty: Value = json!({ "exchanges": [] });
    assert_eq!(transcript(&harness, &busy), empty);
}

#[tokio::test]
async fn thinking_persists_on_committed_turns_is_excluded_from_model_history_and_coalesces_deltas()
{
    let tools = tool_harness(vec![search_tool(SEARCH_REPLY)]);
    let key = tools.harness.open_chat();
    let call = native_call("call_think", SEARCH_TOOL, json!({ "query": "shipment" }));
    tools.harness.model.push_all(vec![
        probe_round(),
        ScriptedRound::Reply {
            thinking: vec!["Check ".to_string(), "schema".to_string()],
            text: vec!["Searching ".to_string(), "now.".to_string()],
            tool_calls: vec![call],
        },
        ScriptedRound::Reply {
            thinking: vec!["Verify ".to_string(), "answer".to_string()],
            text: vec!["Shipment ".to_string(), "status.".to_string()],
            tool_calls: Vec::new(),
        },
    ]);

    let summary = tools.harness.ask(&key, QUESTION).await;

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    let committed = transcript(&tools.harness, &key);
    let turns = &committed["exchanges"][0]["turns"];
    assert_eq!(turns[0]["thinking"], json!("Check schema"));
    assert_eq!(turns[0]["interimText"], json!("Searching now."));
    assert_eq!(turns[1]["thinking"], json!("Verify answer"));
    assert_eq!(turns[1]["text"], json!("Shipment status."));

    let streamed: Vec<(usize, &str, String)> = tools
        .harness
        .events
        .events()
        .into_iter()
        .filter_map(|event| match event.payload {
            AssistantEventPayload::ThinkingDelta { round, text } => Some((round, "thinking", text)),
            AssistantEventPayload::TextDelta { round, text } => Some((round, "text", text)),
            _ => None,
        })
        .collect();
    assert_eq!(
        streamed,
        vec![
            (FIRST_ROUND, "thinking", "Check schema".to_string()),
            (FIRST_ROUND, "text", "Searching now.".to_string()),
            (SECOND_ROUND, "thinking", "Verify answer".to_string()),
            (SECOND_ROUND, "text", "Shipment status.".to_string()),
        ]
    );

    let second_request = tools.harness.model.requests().pop().expect("second round");
    let serialized = format!("{:?}", second_request.conversation);
    assert!(!serialized.contains("Check schema"));
}
