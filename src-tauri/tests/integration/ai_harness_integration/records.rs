use std::sync::Arc;

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::{AccessBoard, ApprovalError};
use sqllumen_lib::ai::harness::events::{
    AssistantEvent, AssistantEventPayload, EventPublisher, EventSink, OperationBoard,
    OperationDetails, OperationKind, SilentEventSink, ToolEventParts, ToolEventPublisher,
};
use sqllumen_lib::ai::harness::hooks::HookSet;
use sqllumen_lib::ai::harness::prompt::render_tool_message;
use sqllumen_lib::ai::harness::session::{
    ApprovalId, CallId, CallIdentity, ChatId, ConnectedSessionId, OperationId, SessionError, TurnId,
};
use sqllumen_lib::ai::harness::transcript::{
    ToolCallRecord, ToolResultRecord, Transcript, TranscriptTurn,
};
use sqllumen_lib::ai::tool_results::{
    Completeness, RecordedResult, ResultReference, ResultSource, RetainedForm,
};
use sqllumen_lib::ai::tools::{ToolOutcome, ToolPayload, ToolStatus};

use super::fixture;
use crate::common::ai_fixtures::{AssistantHarness, RecordingEventSink};

const KNOWN_REFERENCE: &str = "res_00000000000000000000000000000001";
const RETAINED_BYTES: u64 = 2_048;

fn earlier_conversation() -> Transcript {
    let reference = ResultReference::parse(KNOWN_REFERENCE).expect("reference");
    let mut transcript = Transcript::default();
    transcript.push_exchange("Which codes fail?".to_string());
    transcript.push_turn(TranscriptTurn::ToolRound {
        thinking: None,
        interim_text: Some("Looking.".to_string()),
        calls: vec![ToolCallRecord {
            call_id: "call_doc".to_string(),
            tool: "fetch_document".to_string(),
            label: None,
            target: None,
            arguments: json!({ "document": "handbook" }),
            canonical_key: Some("{\"document\":\"handbook\"}".to_string()),
        }],
        results: vec![ToolResultRecord {
            call_id: "call_doc".to_string(),
            tool: "fetch_document".to_string(),
            canonical_key: Some("{\"document\":\"handbook\"}".to_string()),
            status: ToolStatus::Completed,
            content: "Large result stored".to_string(),
            message: None,
            operation: None,
            reference: Some(reference),
            completeness: Completeness::Incomplete,
            intact: true,
        }],
    });
    transcript.push_turn(TranscriptTurn::UserNotice {
        text: "Answer now.".to_string(),
    });
    transcript.push_turn(TranscriptTurn::AssistantText {
        thinking: None,
        text: "D17 fails most.".to_string(),
    });
    transcript.push_exchange("And D18?".to_string());
    transcript
}

#[test]
fn earlier_exchanges_render_for_summaries_and_stub_without_losing_references() {
    let mut transcript = earlier_conversation();

    let rendered = transcript.render_earlier_exchanges(Some("Earlier: nothing"));
    let stubbed = transcript.stub_oldest_intact_result();
    let stubbed_again = transcript.stub_oldest_intact_result();
    let dropped = transcript.drop_oldest_exchange();

    assert_eq!(
        rendered,
        Some(
            fixture("renderedEarlierExchanges")
                .as_str()
                .unwrap_or_default()
                .to_string()
        )
    );
    assert_eq!((stubbed, stubbed_again, dropped), (true, false, true));
    assert_eq!(
        json!(transcript.exchanges()),
        fixture("transcriptAfterTrimming")
    );
    let original_stub = earlier_conversation();
    let mut stub_only = original_stub.clone();
    stub_only.stub_oldest_intact_result();
    assert_eq!(
        json!(stub_only.exchanges()[0].turns[0]),
        fixture("stubbedToolRound")
    );
}

fn push_tool_result(transcript: &mut Transcript, result: ToolResultRecord, arguments: Value) {
    let call = ToolCallRecord {
        call_id: result.call_id.clone(),
        tool: result.tool.clone(),
        label: None,
        target: None,
        arguments,
        canonical_key: result.canonical_key.clone(),
    };
    transcript.push_turn(TranscriptTurn::ToolRound {
        thinking: None,
        interim_text: None,
        calls: vec![call],
        results: vec![result],
    });
}

#[test]
fn a_memory_write_invalidates_reads_but_keeps_intact_skill_results() {
    use crate::ai_hooks_integration::result_record;
    use crate::common::ai_instructions_fixtures::instructions_text;
    use sqllumen_lib::ai::harness::instructions::{LOAD_SKILL_TOOL, PinnedSkill};
    use sqllumen_lib::ai::tools::ValidatedInput;
    use sqllumen_lib::ai::tools::memory::{READ_MEMORY_TOOL, SEARCH_MEMORIES_TOOL};

    const SKILL: &str = "check-naming";
    const UNAVAILABLE: &str = "missing-skill";
    const QUESTION: &str = "Which names violate our rules?";
    let mut transcript = Transcript::default();
    transcript.push_exchange(QUESTION.to_string());
    let body = instructions_text("checkNamingBody");
    let successful = ValidatedInput::new(json!({"name": SKILL}));
    let failed = ValidatedInput::new(json!({"name": UNAVAILABLE}));
    for (input, status) in [
        (&successful, ToolStatus::Completed),
        (&failed, ToolStatus::Failed),
    ] {
        let result = ToolResultRecord {
            tool: LOAD_SKILL_TOOL.to_string(),
            content: body.clone(),
            ..result_record(input, status)
        };
        push_tool_result(&mut transcript, result, input.canonical.clone());
    }
    let reads = [
        (READ_MEMORY_TOOL, ValidatedInput::new(json!({"ids": [1]}))),
        (
            SEARCH_MEMORIES_TOOL,
            ValidatedInput::new(json!({"query": QUESTION})),
        ),
    ];
    for (tool, input) in &reads {
        let result = ToolResultRecord {
            tool: tool.to_string(),
            ..result_record(input, ToolStatus::Completed)
        };
        push_tool_result(&mut transcript, result, input.canonical.clone());
        assert!(transcript.has_intact_call(tool, &input.canonical_key));
    }
    transcript.invalidate_memory_reads();
    for (tool, input) in reads {
        assert!(!transcript.has_intact_call(tool, &input.canonical_key));
    }
    let pinned = PinnedSkill {
        name: SKILL.to_string(),
        body,
    };
    assert_eq!(transcript.loaded_skills(), vec![pinned]);
    assert!(transcript.stub_oldest_intact_result());
    assert!(transcript.loaded_skills().is_empty());
}

fn recorded(form: RetainedForm, observed_bytes: Option<u64>) -> RecordedResult {
    RecordedResult {
        source: ResultSource {
            tool: "fetch_document".to_string(),
            label: Some("Operations handbook".to_string()),
        },
        form,
        reference: ResultReference::parse(KNOWN_REFERENCE),
        inline_text: Some("partial rows".to_string()),
        preview: "Delivery codes".to_string(),
        observed_bytes,
        retained_bytes: RETAINED_BYTES,
        completeness: Completeness::Unknown,
        truncated: observed_bytes.is_none(),
        message: Some("The chat's private result storage is full.".to_string()),
    }
}

#[test]
fn tool_messages_describe_status_size_and_completeness() {
    let statuses = [
        ToolStatus::Completed,
        ToolStatus::Failed,
        ToolStatus::Denied,
        ToolStatus::Rejected,
        ToolStatus::Cancelled,
        ToolStatus::TimedOut,
        ToolStatus::Invalidated,
        ToolStatus::Unavailable,
    ];
    let labels: Vec<String> = statuses
        .iter()
        .map(|status| render_tool_message(*status, Some("detail"), None))
        .collect();
    let stored = recorded(RetainedForm::Stored, None);
    let inline = recorded(RetainedForm::Inline, None);
    let full = recorded(RetainedForm::StorageFull, Some(RETAINED_BYTES));

    let rendered = json!([
        render_tool_message(ToolStatus::Completed, None, Some(&stored)),
        render_tool_message(ToolStatus::Completed, None, Some(&inline)),
        render_tool_message(ToolStatus::Completed, None, Some(&full)),
    ]);

    assert_eq!(json!(labels), fixture("statusMessages"));
    assert_eq!(rendered, fixture("recordedMessages"));
}

#[test]
fn identities_errors_and_small_contracts_are_stable() {
    let identities = json!([
        ConnectedSessionId::from_text("session-a").as_str(),
        ChatId::from_text("chat-a").as_str(),
        TurnId::from_text("turn-a").as_str(),
        CallId::from_text("call-a").as_str(),
        OperationId::from_text("operation-a").as_str(),
        ApprovalId::from_text("approval-a").as_str(),
    ]);
    let errors: Vec<String> = [
        ApprovalError::UnknownApproval,
        ApprovalError::WrongChat,
        ApprovalError::ChangedRequest,
        ApprovalError::AlreadyUsed,
        ApprovalError::MismatchedGrant,
    ]
    .iter()
    .map(ToString::to_string)
    .collect();
    let session_errors: Vec<String> = [
        SessionError::UnknownSession,
        SessionError::UnknownChat,
        SessionError::TurnActive,
        SessionError::StaleTurn,
    ]
    .iter()
    .map(ToString::to_string)
    .collect();

    assert_eq!(identities, fixture("identityTexts"));
    assert_eq!(
        json!({ "approval": errors, "session": session_errors }),
        fixture("errorTexts")
    );
    assert_eq!(
        json!(AccessBoard::default().defaults()),
        fixture("defaultAccess")
    );
    assert_eq!(
        ToolOutcome::completed(ToolPayload::Empty).status,
        ToolStatus::Completed
    );
    HookSet::standard().on_evidence_replaced();
}

fn identity() -> CallIdentity {
    CallIdentity {
        session: ConnectedSessionId::from_text("session-records"),
        connection_id: "conn-records".to_string(),
        chat: ChatId::from_text("chat-records"),
        turn: TurnId::from_text("turn-records"),
        call: CallId::from_text("call-records"),
        pool_generation: None,
    }
}

#[test]
fn operation_lists_are_ordered_and_publishers_keep_their_identity() {
    let sink = Arc::new(RecordingEventSink::default());
    let board = Arc::new(OperationBoard::default());
    let publisher = ToolEventPublisher::new(ToolEventParts {
        publisher: EventPublisher::new(Arc::clone(&sink) as Arc<dyn EventSink>),
        operations: Arc::clone(&board),
        identity: identity(),
        environment: None,
    });
    let details = OperationDetails {
        kind: OperationKind::Query,
        label: "read_rows".to_string(),
        target: None,
        statement: None,
        bound_values: Vec::new(),
        time_limit_seconds: None,
    };

    let first = publisher.begin_operation(details.clone());
    let second = publisher.begin_operation(details);
    let listed: Vec<OperationId> = board
        .list()
        .into_iter()
        .map(|operation| operation.operation_id)
        .collect();
    let mut expected = vec![first.id().clone(), second.id().clone()];
    expected.sort();
    SilentEventSink.deliver(&sink.events()[0]);

    assert_eq!(listed, expected);
    assert_eq!(publisher.identity(), &identity());
    assert!(
        board
            .request_stop(&OperationId::from_text("operation-missing"))
            .is_none()
    );
    let published: Vec<AssistantEvent> = sink.events();
    assert!(matches!(
        published[0].payload,
        AssistantEventPayload::OperationUpdated { .. }
    ));
}

#[test]
fn chats_cannot_be_created_for_unknown_sessions() {
    let harness = AssistantHarness::new();

    let created = harness
        .runtime
        .create_chat(&ConnectedSessionId::from_text("session-gone"), None);

    assert_eq!(created, Err(SessionError::UnknownSession));
    let value: Value = json!(harness.runtime.list_operations());
    assert_eq!(value, json!([]));
}
