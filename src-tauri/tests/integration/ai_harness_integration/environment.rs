use std::sync::Arc;

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::AccessDefaults;
use sqllumen_lib::ai::harness::environment::{CURRENT_CONTEXT_TOOL, DatabaseClock};
use sqllumen_lib::ai::harness::events::AssistantEventPayload;
use sqllumen_lib::ai::harness::session::ChatKey;
use sqllumen_lib::ai::harness::session::ExecutionPoolGeneration;
use sqllumen_lib::ai::provider::{ConversationItem, RoundRequest};
use sqllumen_lib::ai::tools::ToolKind;

use super::{READ_TOOL, ToolHarness, fixture, search_tool, tool_harness, transcript};
use crate::common::ai_fixtures::{
    FakeBehaviour, FakeClockSource, FakeTool, TEST_CONNECTION_ID, native_call, probe_round,
    text_round, tool_round,
};

const FIRST_QUESTION: &str = "How many bookings did we have yesterday?";
const SECOND_QUESTION: &str = "And the day before?";
const ANSWER: &str = "42 bookings, from shop.bookings.";
const FIRST_GENERATION: u64 = 1;
const PAIR_END: usize = 4;
const FIRST_TURN_FIRST_ROUND: usize = 1;
const FIRST_TURN_SECOND_ROUND: usize = 2;
const SECOND_TURN_ROUND: usize = 3;

fn environment(key: &str) -> Value {
    fixture("environment")[key].clone()
}

fn environment_text(key: &str) -> String {
    environment(key).as_str().unwrap_or_default().to_string()
}

fn context_pair(items: &[ConversationItem]) -> (String, String) {
    let ConversationItem::Assistant { tool_calls, text } = &items[0] else {
        panic!("context call expected, got {:?}", items[0]);
    };
    assert_eq!(text, &None);
    assert_eq!(tool_calls.len(), 1);
    assert_eq!(tool_calls[0].name, CURRENT_CONTEXT_TOOL);
    assert_eq!(tool_calls[0].arguments, json!({}));
    let ConversationItem::ToolResult { call_id, content } = &items[1] else {
        panic!("context result expected, got {:?}", items[1]);
    };
    assert_eq!(call_id, &tool_calls[0].id);
    (call_id.clone(), content.clone())
}

fn second_question_position(items: &[ConversationItem]) -> usize {
    items
        .iter()
        .position(|item| matches!(item, ConversationItem::User { text } if text == SECOND_QUESTION))
        .expect("second question is in the request")
}

fn finished_read_summaries(events: &[sqllumen_lib::ai::harness::events::AssistantEvent]) -> Value {
    let summaries: Vec<Value> = events
        .iter()
        .filter_map(|event| match &event.payload {
            AssistantEventPayload::TurnFinished { read_summary, .. } => Some(json!(read_summary)),
            _ => None,
        })
        .collect();
    json!(summaries)
}

struct EnvironmentHarness {
    tools: ToolHarness,
    clock: Arc<FakeClockSource>,
}

fn environment_harness() -> EnvironmentHarness {
    let read_tool = FakeTool::new(
        READ_TOOL,
        ToolKind::DatabaseRead,
        FakeBehaviour::Text(environment_text("readReply")),
    );
    let tools = tool_harness(vec![search_tool("shop.bookings"), read_tool]);
    let clock = Arc::new(FakeClockSource::default());
    clock.reply(Some(DatabaseClock {
        zone: environment_text("zone"),
        text: environment_text("clockText"),
    }));
    clock.reply(None);
    tools
        .harness
        .runtime
        .set_clock_source(Arc::clone(&clock) as _);
    tools.harness.runtime.set_access_defaults(AccessDefaults {
        allow_select: true,
        require_approval: false,
    });
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![
            native_call("call_context", CURRENT_CONTEXT_TOOL, json!({})),
            native_call("call_read", READ_TOOL, environment("readArguments")),
        ]),
        text_round(ANSWER),
        text_round(ANSWER),
    ]);
    EnvironmentHarness { tools, clock }
}

fn assert_context_pairs(requests: &[RoundRequest]) {
    let first_round = &requests[FIRST_TURN_FIRST_ROUND].conversation;
    let second_round = &requests[FIRST_TURN_SECOND_ROUND].conversation;
    let later_send = &requests[SECOND_TURN_ROUND].conversation;
    assert_eq!(
        first_round[1],
        ConversationItem::User {
            text: FIRST_QUESTION.to_string()
        }
    );
    let (first_id, first_content) = context_pair(&first_round[2..PAIR_END]);
    assert_eq!(first_content, environment_text("firstContent"));
    assert_eq!(second_round[..PAIR_END], first_round[..PAIR_END]);
    assert_eq!(later_send[..PAIR_END], first_round[..PAIR_END]);
    let second_start = second_question_position(later_send) + 1;
    let (second_id, second_content) = context_pair(&later_send[second_start..]);
    assert_ne!(second_id, first_id);
    assert_eq!(second_content, environment_text("unavailableContent"));
    let frozen_reply = second_round.iter().any(|item| {
        matches!(item, ConversationItem::ToolResult { call_id, content }
            if call_id == "call_context" && *content == first_content)
    });
    assert!(frozen_reply);
}

fn assert_read_bookkeeping(environment_harness: &EnvironmentHarness, key: &ChatKey) {
    let tools = &environment_harness.tools;
    let read_zones: Vec<Option<String>> = tools
        .provider
        .invocations()
        .into_iter()
        .map(|invocation| invocation.expected_zone)
        .collect();
    assert_eq!(read_zones, vec![Some(environment_text("zone"))]);
    let generation = Some(ExecutionPoolGeneration(FIRST_GENERATION));
    let expected_request = (TEST_CONNECTION_ID.to_string(), generation);
    assert_eq!(
        environment_harness.clock.requests(),
        vec![expected_request.clone(), expected_request]
    );
    let stored = transcript(&tools.harness, key);
    let stored_summaries: Vec<Value> = stored["exchanges"]
        .as_array()
        .expect("exchanges")
        .iter()
        .map(|exchange| exchange["readSummary"].clone())
        .collect();
    assert_eq!(json!(stored_summaries), environment("readSummaries"));
    assert_eq!(
        finished_read_summaries(&tools.harness.events.events()),
        environment("readSummaries")
    );
}

#[tokio::test]
async fn each_send_projects_one_frozen_context_pair_that_later_rounds_and_sends_reuse() {
    let environment_harness = environment_harness();
    let harness = &environment_harness.tools.harness;
    let key = harness.open_chat();

    harness.ask(&key, FIRST_QUESTION).await;
    harness.ask(&key, SECOND_QUESTION).await;

    assert_context_pairs(&harness.model.requests());
    assert_read_bookkeeping(&environment_harness, &key);
}
