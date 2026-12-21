use std::sync::{Arc, Mutex};

use jiff::SignedDuration;

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::events::{
    ASSISTANT_EVENT_NAME, AssistantEventPayload, EventPublisher, EventScope, EventSink,
    OperationBoard, OperationDetails, OperationKind, OperationMetrics, OperationState,
    OperationTerminal, RowCount, TauriEventSink, ToolEventParts, ToolEventPublisher,
};
use sqllumen_lib::ai::harness::session::{
    AttachmentOrigin, CallId, CallIdentity, ChatId, ChatKey, ConnectedSessionId, SessionError,
    TurnId,
};
use tauri::Listener;

use super::fixture;
use crate::common::ai_fixtures::{
    AssistantHarness, RecordingEventSink, TEST_CONNECTION_ID, event_kinds,
};

const CUSTOM_TITLE: &str = "  Failed deliveries  ";
const OTHER_CONNECTION: &str = "conn-other";
const ONE_SESSION: usize = 1;
const CLOCK_ADVANCE_SECONDS: i64 = 90;
const FIRST_SEQUENCE: u64 = 1;

#[test]
fn snapshot_describes_chats_access_and_attachment() {
    let harness = AssistantHarness::new();
    let session = harness.open_session();
    harness
        .clock
        .advance(SignedDuration::from_secs(CLOCK_ADVANCE_SECONDS));
    let named = harness
        .runtime
        .create_chat(&session, Some(CUSTOM_TITLE.to_string()))
        .expect("chat");
    let key = ChatKey {
        session: session.clone(),
        chat: named,
    };
    let attachment = AttachmentOrigin {
        tab_id: "tab-1".to_string(),
        text_fingerprint: "fingerprint-1".to_string(),
    };
    harness
        .runtime
        .set_attachment(&key, Some(attachment))
        .expect("attachment");

    let snapshot = harness.runtime.snapshot(&session).expect("snapshot");

    let chat = serde_json::to_value(&snapshot.chats[0]).expect("chat serializes");
    let comparable = json!({
        "title": chat["title"],
        "createdAt": chat["createdAt"],
        "access": chat["access"],
        "activeTurn": chat["activeTurn"],
        "attachment": chat["attachment"],
        "results": chat["results"],
        "info": snapshot.info,
    });
    assert_eq!(comparable, fixture("chatSnapshot"));
}

#[test]
fn closing_a_session_ends_its_chats_and_a_new_session_starts_fresh() {
    let harness = AssistantHarness::new();
    let first = harness.open_chat();
    let chat_directory = chat_directory(&harness);

    let closed = harness.runtime.close_session(&first.session);
    let reopened = harness.open_session();

    assert!(closed);
    assert_eq!(
        harness.runtime.snapshot(&first.session).err(),
        Some(SessionError::UnknownSession)
    );
    assert_eq!(
        harness.runtime.snapshot(&reopened).expect("snapshot").chats,
        Vec::new()
    );
    assert!(!chat_directory.exists());
    assert!(!harness.runtime.close_session(&first.session));
}

fn chat_directory(harness: &AssistantHarness) -> std::path::PathBuf {
    let instance = std::fs::read_dir(harness.results_base().join("sqllumen").join("assistant"))
        .expect("assistant directory")
        .flatten()
        .next()
        .expect("instance directory")
        .path();
    std::fs::read_dir(instance)
        .expect("instance listing")
        .flatten()
        .map(|entry| entry.path())
        .find(|path| path.is_dir())
        .expect("chat directory")
}

#[test]
fn closing_by_connection_only_touches_matching_sessions() {
    let harness = AssistantHarness::new();
    let matching = harness.open_session();
    let other =
        harness
            .runtime
            .open_session(sqllumen_lib::ai::harness::session::ConnectedSessionInfo {
                connection_id: OTHER_CONNECTION.to_string(),
                profile_id: "profile-other".to_string(),
                label: "Other".to_string(),
            });

    let closed = harness
        .runtime
        .close_sessions_for_connection(TEST_CONNECTION_ID);

    assert_eq!(closed, ONE_SESSION);
    assert_eq!(
        harness.runtime.snapshot(&matching).err(),
        Some(SessionError::UnknownSession)
    );
    assert!(harness.runtime.snapshot(&other).is_ok());
}

#[test]
fn deleting_one_chat_keeps_the_others() {
    let harness = AssistantHarness::new();
    let session = harness.open_session();
    let doomed = harness.new_chat(&session);
    let kept = harness.new_chat(&session);

    harness.runtime.delete_chat(&doomed).expect("deleted");
    let repeated = harness.runtime.delete_chat(&doomed);

    let remaining: Vec<ChatId> = harness
        .runtime
        .snapshot(&session)
        .expect("snapshot")
        .chats
        .into_iter()
        .map(|chat| chat.chat)
        .collect();
    assert_eq!(remaining, vec![kept.chat]);
    assert_eq!(repeated, Err(SessionError::UnknownChat));
    assert_eq!(
        harness.runtime.access_board().permissions(&doomed.chat),
        None
    );
}

fn call_identity() -> CallIdentity {
    CallIdentity {
        session: ConnectedSessionId::from_text("session-ops"),
        connection_id: TEST_CONNECTION_ID.to_string(),
        chat: ChatId::from_text("chat-ops"),
        turn: TurnId::from_text("turn-ops"),
        call: CallId::from_text("call-ops"),
        pool_generation: None,
    }
}

fn details() -> OperationDetails {
    OperationDetails {
        kind: OperationKind::Query,
        label: "read_rows".to_string(),
        target: Some("shop.deliveries".to_string()),
        statement: Some("SELECT 1".to_string()),
        bound_values: Vec::new(),
        time_limit_seconds: None,
    }
}

fn finish_summary(terminal: &OperationTerminal, metrics: &OperationMetrics) -> Value {
    json!({
        "terminal": terminal,
        "rows": metrics.rows,
        "timed": metrics.elapsed_ms.is_some(),
    })
}

#[test]
fn operations_are_listed_stopped_and_finished_by_their_owner() {
    let sink = Arc::new(RecordingEventSink::default());
    let board = Arc::new(OperationBoard::default());
    let publisher = ToolEventPublisher::new(ToolEventParts {
        publisher: EventPublisher::new(Arc::clone(&sink) as Arc<dyn EventSink>),
        operations: Arc::clone(&board),
        identity: call_identity(),
        environment: None,
    });

    let finished = publisher.begin_operation(details());
    let abandoned = publisher.begin_operation(details());
    let mut stop_requests = finished.stop_requests();
    finished.update(OperationState::Queued { position: 2 });
    finished.update(OperationState::Running);
    let stopping = board
        .request_stop(finished.id())
        .expect("operation is live");
    assert!(board.request_stop(finished.id()).is_none());
    assert_eq!(*stop_requests.borrow_and_update(), 1);
    let stop_requested = finished.stop_signal().is_cancelled();
    finished.finish_with(
        OperationTerminal::Stopped,
        Some(RowCount {
            returned: 3,
            more: true,
        }),
    );
    let finished_metrics = publisher
        .take_recorded_operation()
        .map(|record| record.metrics);
    drop(abandoned);

    assert_eq!(stopping.state, OperationState::Stopping);
    assert!(stop_requested);
    assert_eq!(board.list(), Vec::new());
    let finishes: Vec<Value> = sink
        .events()
        .iter()
        .filter_map(|event| match &event.payload {
            AssistantEventPayload::OperationFinished {
                terminal, metrics, ..
            } => Some(finish_summary(terminal, metrics)),
            _ => None,
        })
        .collect();
    assert_eq!(json!(finishes), fixture("operationFinishes"));
    assert!(finished_metrics.is_some_and(|metrics| metrics.elapsed_ms.is_some()));
    assert_eq!(
        publisher
            .take_recorded_operation()
            .map(|record| record.metrics),
        Some(OperationMetrics::default())
    );
    assert_eq!(
        json!(event_kinds(&sink.events())),
        fixture("operationEventKinds")
    );
}

#[test]
fn tauri_sink_emits_sequenced_events() {
    let app = tauri::test::mock_app();
    let received: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let recorder = Arc::clone(&received);
    app.listen_any(ASSISTANT_EVENT_NAME, move |event| {
        recorder
            .lock()
            .expect("recorder")
            .push(event.payload().to_string());
    });
    let publisher = EventPublisher::new(Arc::new(TauriEventSink::new(app.handle().clone())));
    let scope = EventScope {
        session: ConnectedSessionId::from_text("session-tauri"),
        chat: None,
        turn: None,
    };

    publisher.publish(&scope, AssistantEventPayload::SessionOpened);

    let payloads: Vec<Value> = received
        .lock()
        .expect("recorder")
        .iter()
        .map(|payload| serde_json::from_str(payload).expect("event JSON"))
        .collect();
    assert_eq!(json!(payloads), fixture("tauriEvents"));
    assert_eq!(publisher.last_sequence(), FIRST_SEQUENCE);
}
