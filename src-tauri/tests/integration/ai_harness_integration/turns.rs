use serde_json::{Value, json};
use sqllumen_lib::ai::harness::StartTurnRequest;
use sqllumen_lib::ai::harness::budget::{
    DEFAULT_MAX_CALLS_PER_ROUND, DEFAULT_ROUND_LIMIT, HarnessLimits,
};
use sqllumen_lib::ai::harness::events::{AssistantEventPayload, ModelPhase, TurnOutcome};
use sqllumen_lib::ai::harness::hooks::{MEMORY_REVIEW_TOOL, STALL_ANSWER_AFTER};
use sqllumen_lib::ai::harness::instructions::TurnPreparation;
use sqllumen_lib::ai::provider::{
    ConversationItem, ModelSettings, ProviderError, ProviderErrorKind,
};
use sqllumen_lib::ai::tools::memory::{READ_MEMORY_TOOL, SAVE_MEMORY_TOOL};
use sqllumen_lib::ai::tools::{ProviderOrigin, ToolKind, ToolOutcome};

use super::{
    SEARCH_TOOL, SLOW_TOOL, fixture, fixture_text, search_tool, start, tool_harness, transcript,
    wait_for,
};
use crate::common::ai_fixtures::{
    AssistantHarness, FakeBehaviour, FakeCapabilityProvider, FakeTool, RecordedInvocation,
    ScriptedRound, TEST_CONNECTION_ID, TEST_CONNECTION_LABEL, cut_off_round, event_kinds,
    native_call, probe_round, text_round, tool_round,
};
use crate::common::log_capture::LogCaptureGuard;

const QUESTION: &str = "Where is shipment status stored?";
const ANSWER: &str = "Shipment status lives in shop.deliveries.status.";
const PARTIAL_ANSWER: &str = "Shipment status lives";
const CONTINUE_QUESTION: &str = "Continue";
const SEARCH_REPLY: &str = "shop.deliveries.status (varchar)";
const FIRST_ROUND: usize = 1;
const SECOND_ROUND: usize = 2;
const PROBE_AND_FIRST_ROUND: usize = 2;
const CUSTOM_ROUND_LIMIT: usize = 5;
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
    let logs = LogCaptureGuard::start();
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
    let captured_logs = logs.contents();
    let expected_fragments = fixture("toolTurnDebugLogFragments");
    let missing_fragments: Vec<&str> = expected_fragments
        .as_array()
        .expect("fragment list")
        .iter()
        .filter_map(Value::as_str)
        .filter(|fragment| !captured_logs.contains(fragment))
        .collect();
    assert_eq!(missing_fragments, Vec::<&str>::new());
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
async fn unsupported_verdict_is_probed_again_and_support_is_cached() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push_all(vec![
        text_round("I cannot call tools"),
        probe_round(),
        text_round(ANSWER),
        text_round(ANSWER),
    ]);

    let unsupported = harness.ask(&key, QUESTION).await;
    assert_eq!(unsupported.outcome, TurnOutcome::SetupRequired);
    assert_eq!(unsupported.error, Some(fixture_text("textOnlySetupError")));
    assert_eq!(
        json!(requested_tool_names(&harness)),
        fixture("probeOnlyRequests")
    );
    assert_eq!(transcript(&harness, &key), json!({ "exchanges": [] }));

    let probed_again = harness.ask(&key, QUESTION).await;
    let cached = harness.ask(&key, QUESTION).await;
    assert_eq!(
        (probed_again.outcome, cached.outcome),
        (TurnOutcome::Answered, TurnOutcome::Answered)
    );
    assert_eq!(harness.model.remaining(), 0);
}

#[tokio::test]
async fn a_cut_off_answer_is_kept_and_continue_answers_after_it() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push_all(vec![
        probe_round(),
        cut_off_round(PARTIAL_ANSWER),
        text_round(ANSWER),
    ]);

    let cut_off = harness.ask(&key, QUESTION).await;
    assert_eq!(
        (cut_off.outcome, cut_off.final_round, cut_off.error),
        (TurnOutcome::OutputLimit, FIRST_ROUND, None)
    );
    let continued = harness.ask(&key, CONTINUE_QUESTION).await;

    assert_eq!(continued.outcome, TurnOutcome::Answered);
    assert_eq!(
        last_conversation(&harness)[1..],
        [
            user(QUESTION),
            assistant(PARTIAL_ANSWER),
            user(CONTINUE_QUESTION)
        ]
    );
}

#[tokio::test]
async fn a_round_cut_off_while_thinking_keeps_the_question_and_a_sendable_reply() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push_all(vec![
        probe_round(),
        ScriptedRound::CutOff {
            thinking: "Looking for".to_string(),
            text: String::new(),
        },
        text_round(ANSWER),
    ]);

    let cut_off = harness.ask(&key, QUESTION).await;
    assert_eq!(cut_off.outcome, TurnOutcome::OutputLimit);
    assert_eq!(
        transcript(&harness, &key)["exchanges"][0]["turns"],
        json!([{ "kind": "assistantText", "thinking": "Looking for", "text": "" }])
    );
    harness.ask(&key, CONTINUE_QUESTION).await;

    assert_eq!(
        last_conversation(&harness)[1..],
        [
            user(QUESTION),
            assistant(&fixture_text("cutOffBeforeAnswer")),
            user(CONTINUE_QUESTION)
        ]
    );
}

fn last_conversation(harness: &AssistantHarness) -> Vec<ConversationItem> {
    let requests = harness.model.requests();
    let last = requests.last().expect("a request was sent");
    last.conversation.clone()
}

fn user(text: &str) -> ConversationItem {
    ConversationItem::User {
        text: text.to_string(),
    }
}

fn assistant(text: &str) -> ConversationItem {
    ConversationItem::Assistant {
        text: Some(text.to_string()),
        tool_calls: Vec::new(),
    }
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
async fn a_repeated_question_that_fails_before_it_starts_keeps_the_earlier_exchange() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push_all(vec![
        probe_round(),
        text_round(ANSWER),
        text_round("I cannot call tools"),
    ]);
    harness.ask(&key, QUESTION).await;
    let answered = transcript(&harness, &key);

    let unprobed_model = ModelSettings {
        model: "text-only-model".to_string(),
        ..harness.settings()
    };
    let repeated = harness
        .ask_with(StartTurnRequest {
            key: key.clone(),
            question: QUESTION.to_string(),
            model: unprobed_model,
            preparation: TurnPreparation::default(),
            round_limit: None,
        })
        .await;

    assert_eq!(repeated.outcome, TurnOutcome::SetupRequired);
    assert_eq!(transcript(&harness, &key), answered);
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
async fn per_turn_limit_overrides_the_default_and_forces_a_final_answer() {
    let harness = AssistantHarness::new();
    let provider =
        FakeCapabilityProvider::new(ProviderOrigin::BuiltIn, vec![search_tool(SEARCH_REPLY)]);
    harness.runtime.register_provider(provider);
    let key = harness.open_chat();
    harness.model.push(probe_round());
    for round in 0..CUSTOM_ROUND_LIMIT {
        let call = native_call(
            &format!("call_{round}"),
            SEARCH_TOOL,
            json!({ "query": format!("orders {round}") }),
        );
        harness.model.push(tool_round(vec![call]));
    }
    harness.model.push(text_round(ANSWER));

    let summary = harness
        .ask_with(StartTurnRequest {
            key,
            question: QUESTION.to_string(),
            model: harness.settings(),
            preparation: TurnPreparation::default(),
            round_limit: Some(CUSTOM_ROUND_LIMIT),
        })
        .await;
    let finish = harness
        .events
        .events()
        .into_iter()
        .find_map(|event| match event.payload {
            AssistantEventPayload::TurnFinished {
                outcome,
                round_limit,
                final_round,
                ..
            } => Some((outcome, round_limit, final_round)),
            _ => None,
        });

    assert_eq!(
        finish,
        Some((summary.outcome, CUSTOM_ROUND_LIMIT, summary.final_round))
    );
    assert_eq!(
        (summary.outcome, summary.final_round),
        (TurnOutcome::RoundLimit, CUSTOM_ROUND_LIMIT + 1)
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
        round_limit: None,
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

fn memory_save_tool() -> FakeTool {
    FakeTool::new(
        SAVE_MEMORY_TOOL,
        ToolKind::MemoryWrite,
        FakeBehaviour::Text(r#"{"saved":true,"id":42,"summary":"Shipment table"}"#.to_string()),
    )
}

fn memory_read_tool() -> FakeTool {
    FakeTool::new(
        READ_MEMORY_TOOL,
        ToolKind::MemoryRead,
        FakeBehaviour::Text("[]".to_string()),
    )
}

fn save_memory_call(id: &str) -> sqllumen_lib::ai::provider::NativeToolCall {
    native_call(
        id,
        SAVE_MEMORY_TOOL,
        json!({
            "type": "domain",
            "summary": "Shipment table",
            "content": "Shipment status is in shop.deliveries."
        }),
    )
}

fn assert_review_prefix_and_payload(
    answer_req: &sqllumen_lib::ai::provider::RoundRequest,
    review_req: &sqllumen_lib::ai::provider::RoundRequest,
) {
    assert_eq!(review_req.tools, answer_req.tools);
    assert_eq!(review_req.conversation[0], answer_req.conversation[0]);
    assert_eq!(
        review_req.conversation[..answer_req.conversation.len()],
        answer_req.conversation[..]
    );
    let review_tail = &review_req.conversation[answer_req.conversation.len()..];
    assert_eq!(review_tail.len(), 2);
    let ConversationItem::Assistant { text, tool_calls } = &review_tail[0] else {
        panic!("expected answer + synthetic memory_review call");
    };
    assert_eq!(text.as_deref(), Some(ANSWER));
    assert_eq!(tool_calls[0].name, MEMORY_REVIEW_TOOL);
    let ConversationItem::ToolResult { call_id, content } = &review_tail[1] else {
        panic!("expected memory_review payload result");
    };
    assert_eq!(call_id, &tool_calls[0].id);
    assert_eq!(
        content,
        r#"{"event":"turnEnd","review":"memory","writeLimit":3}"#
    );
}

fn has_reviewing_waiting_event(
    harness: &AssistantHarness,
    chat: &sqllumen_lib::ai::harness::session::ChatId,
) -> bool {
    harness.events.events().into_iter().any(|event| {
        event.chat.as_ref() == Some(chat)
            && matches!(
                event.payload,
                AssistantEventPayload::ModelWaiting {
                    phase: ModelPhase::ReviewingMemories,
                    ..
                }
            )
    })
}

fn has_review_deltas(harness: &AssistantHarness, round: usize) -> bool {
    harness.events.events().into_iter().any(|event| {
        matches!(
            event.payload,
            AssistantEventPayload::TextDelta { round: delta_round, .. }
                | AssistantEventPayload::ThinkingDelta { round: delta_round, .. }
                if delta_round == round
        )
    })
}

#[tokio::test]
async fn memory_review_preserves_prefix_saves_memory_and_replays_cleanly() {
    let tools = tool_harness(vec![search_tool(SEARCH_REPLY), memory_save_tool()]);
    let key = tools.harness.open_chat();
    let search = native_call("call_search", SEARCH_TOOL, json!({ "query": "shipment" }));
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![search]),
        text_round(ANSWER),
        ScriptedRound::Reply {
            thinking: vec!["Checking memory worthiness".to_string()],
            text: vec!["Saving".to_string()],
            tool_calls: vec![save_memory_call("call_save")],
        },
        text_round("Follow-up answer."),
        text_round("NONE"),
    ]);

    let summary = tools.harness.ask(&key, QUESTION).await;
    assert_eq!(
        (summary.outcome, summary.final_round),
        (TurnOutcome::Answered, SECOND_ROUND)
    );
    let requests = tools.harness.model.requests();
    assert_review_prefix_and_payload(&requests[2], &requests[3]);
    assert!(has_reviewing_waiting_event(&tools.harness, &key.chat));
    assert!(!has_review_deltas(&tools.harness, 3));

    let follow_up = tools.harness.ask(&key, "thanks!").await;
    assert_eq!(follow_up.outcome, TurnOutcome::Answered);
    let next_send = &tools.harness.model.requests()[4].conversation;
    let ack_pos = next_send
        .iter()
        .position(|item| {
            matches!(item, ConversationItem::Assistant { text: Some(body), tool_calls }
                if body == "Memory review complete." && tool_calls.is_empty())
        })
        .expect("synthetic close ack present before follow-up");
    assert_eq!(
        next_send[ack_pos + 1],
        ConversationItem::User {
            text: "thanks!".to_string()
        }
    );
    let stored = transcript(&tools.harness, &key);
    assert_eq!(
        stored["exchanges"][0]["turnEnd"]["calls"][0]["tool"],
        json!(SAVE_MEMORY_TOOL)
    );
    assert_eq!(stored["exchanges"][1]["turnEnd"]["ack"], json!("NONE"));
    assert_eq!(stored["exchanges"][1]["turnEnd"]["calls"], json!([]));
}

#[tokio::test]
async fn memory_review_runs_on_forced_evidence_exhausted_answer() {
    let reply =
        ToolOutcome::completed_text("shop.bookings").evidenced(vec!["shop.bookings".into()]);
    let stalled_search = FakeTool::new(
        SEARCH_TOOL,
        ToolKind::SchemaSearch,
        FakeBehaviour::Reply(Box::new(reply)),
    );
    let tools = tool_harness(vec![stalled_search, memory_save_tool()]);
    let key = tools.harness.open_chat();
    tools.harness.model.push(probe_round());
    for idx in 0..=STALL_ANSWER_AFTER {
        let call = native_call(
            &format!("stall_{idx}"),
            SEARCH_TOOL,
            json!({ "query": format!("term {idx}") }),
        );
        tools.harness.model.push(tool_round(vec![call]));
    }
    tools.harness.model.push_all(vec![
        text_round("Forced answer."),
        tool_round(vec![save_memory_call("review_save")]),
    ]);

    let summary = tools.harness.ask(&key, QUESTION).await;
    assert_eq!(summary.outcome, TurnOutcome::EvidenceExhausted);
    let stored = transcript(&tools.harness, &key);
    assert_eq!(
        stored["exchanges"][0]["turnEnd"]["calls"][0]["tool"],
        json!(SAVE_MEMORY_TOOL)
    );
}

#[tokio::test]
async fn memory_review_skips_when_gate_or_round_budget_fails() {
    let tools = tool_harness(vec![
        search_tool(SEARCH_REPLY),
        memory_read_tool(),
        memory_save_tool(),
    ]);
    let key_plain = tools.harness.open_chat();
    tools
        .harness
        .model
        .push_all(vec![probe_round(), text_round("Plain reply.")]);
    let plain = tools.harness.ask(&key_plain, "Explain JOIN").await;
    assert_eq!(plain.outcome, TurnOutcome::Answered);
    assert!(transcript(&tools.harness, &key_plain)["exchanges"][0]["turnEnd"].is_null());

    let key_mem_only = tools.harness.open_chat();
    let read_call = native_call("call_read_mem", READ_MEMORY_TOOL, json!({ "ids": [1] }));
    tools.harness.model.push_all(vec![
        tool_round(vec![read_call]),
        text_round("Read memory."),
    ]);
    let mem_only = tools.harness.ask(&key_mem_only, "Check memory").await;
    assert_eq!(mem_only.outcome, TurnOutcome::Answered);
    assert!(transcript(&tools.harness, &key_mem_only)["exchanges"][0]["turnEnd"].is_null());

    let key_inline = tools.harness.open_chat();
    tools.harness.model.push_all(vec![
        tool_round(vec![save_memory_call("inline_save")]),
        text_round("Saved inline."),
    ]);
    let inline = tools.harness.ask(&key_inline, "Remember this").await;
    assert_eq!(inline.outcome, TurnOutcome::Answered);
    assert!(transcript(&tools.harness, &key_inline)["exchanges"][0]["turnEnd"].is_null());

    let tight = HarnessLimits {
        round_limit: SECOND_ROUND,
        max_calls_per_round: DEFAULT_MAX_CALLS_PER_ROUND,
    };
    let tight_harness = AssistantHarness::with_limits(tight);
    let provider = FakeCapabilityProvider::new(
        ProviderOrigin::BuiltIn,
        vec![search_tool(SEARCH_REPLY), memory_save_tool()],
    );
    tight_harness.runtime.register_provider(provider);
    let key_tight = tight_harness.open_chat();
    let search = native_call("call_tight", SEARCH_TOOL, json!({ "query": "tight" }));
    tight_harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![search]),
        text_round(ANSWER),
    ]);
    let tight_summary = tight_harness.ask(&key_tight, QUESTION).await;
    assert_eq!(
        (tight_summary.outcome, tight_summary.final_round),
        (TurnOutcome::Answered, SECOND_ROUND)
    );
    assert!(transcript(&tight_harness, &key_tight)["exchanges"][0]["turnEnd"].is_null());
}

#[tokio::test]
async fn memory_review_denies_non_memory_calls_and_skips_after_round() {
    let tools = tool_harness(vec![search_tool(SEARCH_REPLY), memory_save_tool()]);
    let key = tools.harness.open_chat();
    let search = native_call("call_s1", SEARCH_TOOL, json!({ "query": "deliveries" }));
    let forbidden = native_call("call_bad", SEARCH_TOOL, json!({ "query": "forbidden" }));
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![search]),
        text_round(ANSWER),
        tool_round(vec![forbidden]),
    ]);

    let summary = tools.harness.ask(&key, QUESTION).await;
    assert_eq!(summary.outcome, TurnOutcome::Answered);
    let stored = transcript(&tools.harness, &key);
    assert_eq!(
        stored["exchanges"][0]["turnEnd"]["results"][0]["status"],
        json!("denied")
    );
    let has_hook_notice = tools
        .harness
        .events
        .events()
        .into_iter()
        .any(|event| matches!(event.payload, AssistantEventPayload::HookNotice { .. }));
    assert!(!has_hook_notice);
}

#[tokio::test]
async fn memory_review_error_cut_off_or_cancellation_keeps_answer_and_detaches_record() {
    let tools = tool_harness(vec![search_tool(SEARCH_REPLY), memory_save_tool()]);
    let key_fail = tools.harness.open_chat();
    let search_fail = native_call("call_s2", SEARCH_TOOL, json!({ "query": "orders" }));
    let failure = ProviderError::new(ProviderErrorKind::Server, SERVER_FAILURE);
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![search_fail]),
        text_round(ANSWER),
        ScriptedRound::Fail(failure),
    ]);
    let failed_review = tools.harness.ask(&key_fail, QUESTION).await;
    assert_eq!(failed_review.outcome, TurnOutcome::Answered);
    assert!(transcript(&tools.harness, &key_fail)["exchanges"][0]["turnEnd"].is_null());

    let key_cut_off = tools.harness.open_chat();
    let search_cut_off = native_call("call_s4", SEARCH_TOOL, json!({ "query": "limit" }));
    tools.harness.model.push_all(vec![
        tool_round(vec![search_cut_off]),
        text_round(ANSWER),
        cut_off_round("Saving"),
    ]);
    let cut_off_review = tools.harness.ask(&key_cut_off, QUESTION).await;
    assert_eq!(cut_off_review.outcome, TurnOutcome::Answered);
    assert!(transcript(&tools.harness, &key_cut_off)["exchanges"][0]["turnEnd"].is_null());

    let key_cancel = tools.harness.open_chat();
    let search_cancel = native_call("call_s3", SEARCH_TOOL, json!({ "query": "cancel" }));
    tools.harness.model.push_all(vec![
        tool_round(vec![search_cancel]),
        text_round(ANSWER),
        ScriptedRound::WaitForCancel,
    ]);
    let started = start(&tools.harness, &key_cancel, QUESTION);
    wait_for(|| has_reviewing_waiting_event(&tools.harness, &key_cancel.chat)).await;
    tools.harness.runtime.stop_turn(&key_cancel).expect("chat");
    let cancelled_review = started.completion.await.expect("completes");
    assert_eq!(cancelled_review.outcome, TurnOutcome::Answered);
    assert!(transcript(&tools.harness, &key_cancel)["exchanges"][0]["turnEnd"].is_null());
}
