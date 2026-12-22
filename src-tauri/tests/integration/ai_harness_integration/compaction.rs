use sqllumen_lib::ai::harness::instructions::TurnPreparation;
use std::collections::BTreeSet;

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::StartTurnRequest;
use sqllumen_lib::ai::harness::budget::{
    BudgetInput, ContextBudgets, TokenCalibration, estimate_tokens,
};
use sqllumen_lib::ai::harness::compaction::{SummaryLimits, validate_summary};
use sqllumen_lib::ai::harness::events::{AssistantEventPayload, CompactionMode, TurnOutcome};
use sqllumen_lib::ai::harness::session::ChatKey;
use sqllumen_lib::ai::provider::{
    ConversationItem, ProviderError, ProviderErrorKind, ReasoningLevel, RoundThinking, Thinking,
};
use sqllumen_lib::ai::tool_results::{Completeness, INLINE_LIMIT_BYTES, ResultReference};
use sqllumen_lib::ai::tools::memory::SAVE_MEMORY_TOOL;
use sqllumen_lib::ai::tools::{ProviderOrigin, ToolKind, ToolStatus};

use super::{BIG_TOOL, SEARCH_TOOL, fixture, fixture_text, search_tool, tool_harness, transcript};
use crate::common::ai_fixtures::{
    AssistantHarness, FakeBehaviour, FakeCapabilityProvider, FakeTool, ScriptedRound,
    TEST_CONTEXT_WINDOW, event_kinds, native_call, probe_round, reported_text_round,
    settings_with_window, text_round, tool_round,
};

const SMALL_CONTEXT_WINDOW: usize = 4_096;
const TIGHT_TURN_CONTEXT_WINDOW: usize = 6_144;
const LONG_QUESTION_CHARACTERS: usize = 4_000;
const CALIBRATION_CONTEXT_WINDOW: usize = 12_288;
const CALIBRATED_QUESTION_CHARACTERS: usize = 7_700;
const OVERSTATED_PROMPT_TOKENS: usize = 8_000;
const SHORT_QUESTION: &str = "How many?";
const OVERSIZED_QUESTION_CHARACTERS: usize = 7_900;
const SUMMARY_WORD_LIMIT: usize = 40;
const SHORT_ANSWER: &str = "Answer.";
const QUESTION_PHRASE: &str = "where are late deliveries ";
const DEFAULT_REPLY_RESERVE: u32 = 8_192;
const ONE_EXCHANGE: usize = 1;
const NO_ROUNDS_LEFT: usize = 0;
const CONTEXT_FAILURE: &str = "The conversation no longer fits the model's context window.";

fn long_question(characters: usize) -> String {
    QUESTION_PHRASE.repeat(characters / QUESTION_PHRASE.len())
}

fn long_turn(key: &ChatKey, characters: usize) -> StartTurnRequest {
    let mut model = settings_with_window(TIGHT_TURN_CONTEXT_WINDOW);
    model.thinking = Thinking::from_level(ReasoningLevel::Medium, None);
    StartTurnRequest {
        key: key.clone(),
        question: long_question(characters),
        model,
        round_limit: None,
        preparation: TurnPreparation::default(),
    }
}

fn calibration_turn(key: &ChatKey) -> StartTurnRequest {
    StartTurnRequest {
        key: key.clone(),
        question: long_question(CALIBRATED_QUESTION_CHARACTERS),
        model: settings_with_window(CALIBRATION_CONTEXT_WINDOW),
        round_limit: None,
        preparation: TurnPreparation::default(),
    }
}

fn compaction_records(harness: &AssistantHarness) -> Value {
    let records: Vec<Value> = harness
        .events
        .events()
        .iter()
        .filter_map(|event| match &event.payload {
            AssistantEventPayload::CompactionFinished(record) => {
                Some(serde_json::to_value(record).expect("record serializes"))
            }
            _ => None,
        })
        .collect();
    Value::Array(records)
}

fn compaction_modes(harness: &AssistantHarness) -> Vec<CompactionMode> {
    harness
        .events
        .events()
        .iter()
        .filter_map(|event| match &event.payload {
            AssistantEventPayload::CompactionFinished(record) => Some(record.mode),
            _ => None,
        })
        .collect()
}

fn compaction_event_kinds(harness: &AssistantHarness) -> Vec<String> {
    event_kinds(&harness.events.events())
        .into_iter()
        .filter(|kind| kind.starts_with("compaction"))
        .collect()
}

fn chat_context(harness: &AssistantHarness, key: &ChatKey) -> Value {
    let snapshot = harness.runtime.snapshot(&key.session).expect("snapshot");
    serde_json::to_value(snapshot.chats[0].context).expect("context serializes")
}

#[test]
fn budgets_follow_the_context_window_and_token_estimates() {
    let prompt = fixture_text("budgetSystemPrompt");
    let budgets = ContextBudgets::derive(&BudgetInput {
        context_window: TEST_CONTEXT_WINDOW,
        thinking: Thinking::from_level(ReasoningLevel::Medium, None),
        system_prompt: &prompt,
        definitions: &[],
    });
    let capped = ContextBudgets::derive(&BudgetInput {
        context_window: SMALL_CONTEXT_WINDOW,
        thinking: Thinking::from_level(ReasoningLevel::Xhigh, None),
        system_prompt: &prompt,
        definitions: &[],
    });
    let off = ContextBudgets::derive(&BudgetInput {
        context_window: SMALL_CONTEXT_WINDOW,
        thinking: Thinking::OFF,
        system_prompt: &prompt,
        definitions: &[],
    });

    let snapshot = json!({
        "contextWindow": budgets.context_window,
        "replyReserve": budgets.reply_reserve,
        "compactionTrigger": budgets.compaction_trigger,
        "summaryWordLimit": budgets.summary_word_limit,
        "fixedOverhead": budgets.fixed_overhead,
        "perToolResultBytes": budgets.per_tool_result_bytes,
        "cappedReplyReserve": capped.reply_reserve,
        "cappedCompactionTrigger": capped.compaction_trigger,
        "offReplyReserve": off.reply_reserve,
        "estimates": [estimate_tokens(""), estimate_tokens("seven c"), estimate_tokens("Größe")],
        "calibrated": [
            TokenCalibration { reported: 150, estimated: 100 }.apply(100),
            TokenCalibration { reported: 900, estimated: 100 }.apply(100),
            TokenCalibration { reported: 10, estimated: 100 }.apply(100),
            TokenCalibration { reported: 10, estimated: 0 }.apply(100),
        ],
    });
    assert_eq!(snapshot, fixture("budgets"));

    let roomy_input = budgets.context_window - budgets.reply_reserve;
    let tight_input = budgets.context_window - budgets.summary_max_tokens();
    assert_eq!(
        [roomy_input, tight_input, tight_input + 1]
            .map(|input_tokens| budgets.summary_output_cap(input_tokens)),
        [
            Some(budgets.reply_reserve),
            Some(budgets.summary_max_tokens()),
            None
        ]
    );
}

#[test]
fn summaries_need_headings_and_lose_unknown_references() {
    let known: BTreeSet<ResultReference> =
        [ResultReference::parse(&fixture_text("knownReference")).expect("reference")]
            .into_iter()
            .collect();
    let limits = SummaryLimits {
        word_limit: SUMMARY_WORD_LIMIT,
        known_references: &known,
    };

    let cleaned = validate_summary(&fixture_text("summaryWithReferences"), &limits);
    let missing_heading = validate_summary(&fixture_text("summaryWithoutHeadings"), &limits);
    let too_long = validate_summary(
        &fixture_text("summaryWithReferences").repeat(SUMMARY_WORD_LIMIT),
        &limits,
    );

    let repeated_headings = fixture_text("validSummary").repeat(2);
    assert_eq!(validate_summary(&repeated_headings, &limits), None);
    assert_eq!(cleaned, Some(fixture_text("cleanedSummary")));
    assert_eq!((missing_heading, too_long), (None, None));
}

#[tokio::test]
async fn long_history_is_summarised_before_the_next_round() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push_all(vec![
        probe_round(),
        text_round(SHORT_ANSWER),
        text_round(&fixture_text("validSummary")),
        text_round(SHORT_ANSWER),
    ]);

    harness
        .ask_with(long_turn(&key, LONG_QUESTION_CHARACTERS))
        .await;
    let summary = harness
        .ask_with(long_turn(&key, LONG_QUESTION_CHARACTERS))
        .await;

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    assert_eq!(
        compaction_records(&harness),
        fixture("budgetSummaryRecords")
    );
    assert_eq!(
        compaction_event_kinds(&harness),
        ["compactionStarted", "compactionFinished"]
    );
    assert_eq!(
        transcript(&harness, &key)["exchanges"][0]["compaction"],
        fixture("budgetSummaryRecords")[0]
    );
    let snapshot = harness.runtime.snapshot(&key.session).expect("snapshot");
    assert_eq!(
        snapshot.chats[0].summary,
        Some(fixture_text("validSummary"))
    );
    let questions = transcript(&harness, &key)["exchanges"]
        .as_array()
        .map(Vec::len);
    assert_eq!(questions, Some(ONE_EXCHANGE));
}

#[tokio::test]
async fn provider_overflow_compacts_and_retries_once() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    let overflow = ProviderError::new(ProviderErrorKind::ContextExceeded, "maximum context length");
    harness.model.push_all(vec![
        probe_round(),
        text_round(SHORT_ANSWER),
        ScriptedRound::Fail(overflow),
        text_round(&fixture_text("validSummary")),
        text_round(SHORT_ANSWER),
    ]);

    let first = fixture_text("quotedQuestion");
    let second = fixture_text("followUpQuestion");
    harness.ask(&key, &first).await;
    let summary = harness.ask(&key, &second).await;
    let requests = harness.model.requests();
    let [_, _, _, compaction, _] = requests.as_slice() else {
        panic!("expected a probe, two questions, a summary and a retry")
    };
    assert!(compaction.tools.is_empty());
    assert_eq!(compaction.thinking, RoundThinking::Off);
    assert_eq!(compaction.max_output_tokens, DEFAULT_REPLY_RESERVE);
    let [
        ConversationItem::System { .. },
        ConversationItem::User { text },
    ] = compaction.conversation.as_slice()
    else {
        panic!("expected summary instructions and an escaped transcript")
    };
    let transcript: String = serde_json::from_str(text.lines().last().unwrap()).unwrap();
    assert!(transcript.contains(&first));
    assert!(!transcript.contains(&second));

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    assert_eq!(
        compaction_records(&harness),
        fixture("overflowSummaryRecords")
    );
    assert_eq!(harness.model.remaining(), NO_ROUNDS_LEFT);
}

#[tokio::test]
async fn a_second_summary_keeps_references_that_only_the_first_summary_holds() {
    let document = FakeTool::new(
        BIG_TOOL,
        ToolKind::SchemaMetadata,
        FakeBehaviour::Text("x".repeat(INLINE_LIMIT_BYTES + 1)),
    );
    let tools = tool_harness(vec![document]);
    let harness = &tools.harness;
    let key = harness.open_chat();
    let fetch = native_call("call_fetch", BIG_TOOL, json!({}));
    harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![fetch]),
        text_round(SHORT_ANSWER),
    ]);
    harness.ask(&key, "Fetch the handbook").await;
    let stored = &transcript(harness, &key)["exchanges"][0]["turns"][0]["results"][0];
    let reference = stored["reference"].as_str().expect("stored reference");
    let summary_text = fixture_text("validSummary").replace("None yet.", reference);

    for question in ["What does it say?", "And after that?"] {
        let overflow = ProviderError::new(ProviderErrorKind::ContextExceeded, "context length");
        harness.model.push_all(vec![
            ScriptedRound::Fail(overflow),
            text_round(&summary_text),
            text_round(SHORT_ANSWER),
        ]);
        harness.ask(&key, question).await;
    }

    let snapshot = harness.runtime.snapshot(&key.session).expect("snapshot");
    assert_eq!(
        compaction_modes(harness),
        vec![CompactionMode::Summarised, CompactionMode::Summarised]
    );
    assert_eq!(snapshot.chats[0].summary, Some(summary_text));
}

#[tokio::test]
async fn a_question_that_cannot_fit_fails_with_a_clear_reason() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push(probe_round());

    let summary = harness
        .ask_with(long_turn(&key, OVERSIZED_QUESTION_CHARACTERS))
        .await;

    assert_eq!(
        (summary.outcome, summary.error),
        (TurnOutcome::Failed, Some(CONTEXT_FAILURE.to_string()))
    );
    assert_eq!(compaction_modes(&harness), vec![CompactionMode::Failed]);
    assert_eq!(
        chat_context(&harness, &key),
        fixture("failedCompactionContext")
    );

    harness.model.push(text_round(SHORT_ANSWER));
    harness.ask(&key, SHORT_QUESTION).await;
    assert_eq!(chat_context(&harness, &key), fixture("recoveredContext"));
}

#[tokio::test]
async fn reported_tokens_calibrate_the_summary_trigger() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    harness.model.push_all(vec![
        probe_round(),
        reported_text_round(SHORT_ANSWER, OVERSTATED_PROMPT_TOKENS),
        text_round(&fixture_text("validSummary")),
        text_round(SHORT_ANSWER),
    ]);
    harness.ask_with(calibration_turn(&key)).await;
    assert_eq!(chat_context(&harness, &key), fixture("reportedContext"));
    let summary = harness.ask_with(calibration_turn(&key)).await;

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    assert_eq!(compaction_modes(&harness), vec![CompactionMode::Summarised]);
    assert_eq!(chat_context(&harness, &key), fixture("calibratedContext"));
}

#[tokio::test]
async fn memory_review_skips_when_budget_needs_compaction_and_runs_after_summary_drop() {
    let harness = AssistantHarness::new();
    let save_tool = FakeTool::new(
        SAVE_MEMORY_TOOL,
        ToolKind::MemoryWrite,
        FakeBehaviour::Text(r#"{"saved":true,"id":7}"#.to_string()),
    );
    let provider = FakeCapabilityProvider::new(
        ProviderOrigin::BuiltIn,
        vec![search_tool("shop.bookings"), save_tool],
    );
    harness.runtime.register_provider(provider);
    let key = harness.open_chat();

    // Budget guard: tight window where answer pushes past compaction trigger -> skip review with no compaction!
    let search = native_call("call_big", SEARCH_TOOL, json!({ "query": "bookings" }));
    harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![search]),
        text_round(&"x".repeat(LONG_QUESTION_CHARACTERS)),
    ]);
    let big_turn = StartTurnRequest {
        key: key.clone(),
        question: "How many bookings?".to_string(),
        model: settings_with_window(TIGHT_TURN_CONTEXT_WINDOW),
        round_limit: None,
        preparation: TurnPreparation::default(),
    };
    let first = harness.ask_with(big_turn).await;
    assert_eq!(first.outcome, TurnOutcome::Answered);
    assert!(compaction_event_kinds(&harness).is_empty());
    assert!(transcript(&harness, &key)["exchanges"][0]["turnEnd"].is_null());

    // Follow-up after summary drops earlier exchanges (summary present, exchanges.len() == 1) STILL triggers review!
    let summary_key = harness.open_chat();
    harness.model.push_all(vec![
        text_round(SHORT_ANSWER),
        text_round(&fixture_text("validSummary")),
        text_round(SHORT_ANSWER),
        text_round("NONE"),
    ]);
    harness
        .ask_with(long_turn(&summary_key, LONG_QUESTION_CHARACTERS))
        .await;
    let second = harness
        .ask_with(long_turn(&summary_key, LONG_QUESTION_CHARACTERS / 2))
        .await;
    assert_eq!(second.outcome, TurnOutcome::Answered);
    let stored = transcript(&harness, &summary_key);
    assert_eq!(
        stored["exchanges"].as_array().map(Vec::len),
        Some(ONE_EXCHANGE)
    );
    assert_eq!(stored["exchanges"][0]["turnEnd"]["ack"], json!("NONE"));
}

#[test]
fn render_earlier_exchanges_includes_completed_memory_writes_and_skips_no_op_reviews() {
    use sqllumen_lib::ai::harness::transcript::{
        ToolCallRecord, ToolResultRecord, Transcript, TranscriptTurn, TurnEndRecord,
    };

    let mut transcript = Transcript::default();
    transcript.push_exchange("First?".to_string());
    transcript.push_turn(TranscriptTurn::AssistantText {
        thinking: None,
        text: "Answer 1.".to_string(),
    });
    transcript.attach_turn_end(TurnEndRecord {
        hook: "memory_review".to_string(),
        tool: "memory_review".to_string(),
        call_id: "mr-1".to_string(),
        payload: "{}".to_string(),
        calls: vec![ToolCallRecord {
            call_id: "s-1".to_string(),
            tool: SAVE_MEMORY_TOOL.to_string(),
            label: None,
            target: None,
            arguments: json!({}),
            canonical_key: None,
        }],
        results: vec![ToolResultRecord {
            call_id: "s-1".to_string(),
            tool: SAVE_MEMORY_TOOL.to_string(),
            canonical_key: None,
            status: ToolStatus::Completed,
            content: r#"{"saved":true,"id":42}"#.to_string(),
            message: None,
            operation: None,
            reference: None,
            completeness: Completeness::Complete,
            intact: true,
        }],
        ack: "Memory review complete.".to_string(),
    });
    transcript.push_exchange("Second?".to_string());
    transcript.push_turn(TranscriptTurn::AssistantText {
        thinking: None,
        text: "Answer 2.".to_string(),
    });
    transcript.attach_turn_end(TurnEndRecord {
        hook: "memory_review".to_string(),
        tool: "memory_review".to_string(),
        call_id: "mr-2".to_string(),
        payload: "{}".to_string(),
        calls: Vec::new(),
        results: Vec::new(),
        ack: "NONE".to_string(),
    });
    transcript.push_exchange("Third?".to_string());

    let rendered = transcript.render_earlier_exchanges(None).expect("rendered");
    assert!(rendered.contains(r#"MEMORY REVIEW: saved — {"saved":true,"id":42}"#));
    assert!(!rendered.contains("NONE"));
}
