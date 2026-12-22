use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Instant;

use serde::Serialize;
use serde_json::Value;
use tauri::{Emitter, Runtime};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

use super::access::{ApprovalSnapshot, BoundValueDisplay, ChatAccessSnapshot};
use super::context::{ChatContext, CompactionReason, CompactionRecord};
use super::environment::TurnEnvironment;
use super::instructions::SkillInvocation;
use super::memory_recall::RecalledMemory;
use super::session::{CallIdentity, ChatId, ConnectedSessionId, OperationId, TurnId};
use super::transcript::ReadSummary;
use crate::ai::provider::ReasoningLevel;
use crate::ai::tool_results::RecordedResult;
use crate::ai::tools::contracts::ToolStatus;

pub const ASSISTANT_EVENT_NAME: &str = "assistant-event";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ModelPhase {
    Investigating,
    FinalAnswer,
    ReviewingMemories,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TurnOutcome {
    Answered,
    Stopped,
    Failed,
    SetupRequired,
    RoundLimit,
    EvidenceExhausted,
    OutputLimit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CompactionMode {
    Summarised,
    Trimmed,
    Failed,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum OperationState {
    AwaitingApproval,
    Queued { position: usize },
    Running,
    Stopping,
    StopFailed { message: String },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "terminal",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum OperationTerminal {
    Completed,
    Failed { message: String },
    TimedOut,
    Rejected,
    Cancelled,
    Stopped,
    Invalidated { reason: String },
    Abandoned,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OperationKind {
    Query,
    RemoteCall,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationDetails {
    pub kind: OperationKind,
    pub label: String,
    pub target: Option<String>,
    pub statement: Option<String>,
    pub bound_values: Vec<BoundValueDisplay>,
    pub time_limit_seconds: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowCount {
    pub returned: usize,
    pub more: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationMetrics {
    pub rows: Option<RowCount>,
    pub elapsed_ms: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationRecord {
    pub operation_id: OperationId,
    pub details: OperationDetails,
    pub terminal: OperationTerminal,
    pub metrics: OperationMetrics,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationSnapshot {
    pub operation_id: OperationId,
    pub identity: CallIdentity,
    pub details: OperationDetails,
    pub state: OperationState,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolCallFinished {
    pub call_id: String,
    pub round: usize,
    pub status: ToolStatus,
    pub message: Option<String>,
    pub result: Option<RecordedResult>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum AssistantEventPayload {
    SessionOpened,
    SessionClosed,
    ChatCreated {
        title: String,
    },
    ChatDeleted,
    AccessChanged {
        access: ChatAccessSnapshot,
    },
    ReasoningChanged {
        reasoning: Option<ReasoningLevel>,
    },
    TurnStarted {
        question: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        skill: Option<SkillInvocation>,
    },
    MemoriesRecalled {
        memories: Vec<RecalledMemory>,
    },
    ModelWaiting {
        round: usize,
        phase: ModelPhase,
    },
    ThinkingDelta {
        round: usize,
        text: String,
    },
    TextDelta {
        round: usize,
        text: String,
    },
    ToolCallStarted {
        call_id: String,
        round: usize,
        tool: String,
        label: Option<String>,
        target: Option<String>,
        input: Value,
    },
    ToolCallDenied {
        call_id: String,
        round: usize,
        tool: String,
        reason: String,
    },
    ToolCallFinished(ToolCallFinished),
    HookNotice {
        round: usize,
        text: String,
    },
    CompactionStarted {
        reason: CompactionReason,
    },
    CompactionFinished(CompactionRecord),
    ContextChanged {
        context: ChatContext,
    },
    ApprovalRequested {
        approval: ApprovalSnapshot,
    },
    ApprovalResolved {
        approval_id: String,
        resolution: String,
    },
    OperationUpdated {
        operation: OperationSnapshot,
    },
    OperationFinished {
        operation_id: OperationId,
        identity: CallIdentity,
        terminal: OperationTerminal,
        metrics: OperationMetrics,
    },
    TurnFinished {
        outcome: TurnOutcome,
        final_round: usize,
        round_limit: usize,
        error: Option<String>,
        read_summary: Option<ReadSummary>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventScope {
    pub session: ConnectedSessionId,
    pub chat: Option<ChatId>,
    pub turn: Option<TurnId>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantEvent {
    pub sequence: u64,
    pub session: ConnectedSessionId,
    pub chat: Option<ChatId>,
    pub turn: Option<TurnId>,
    pub payload: AssistantEventPayload,
}

pub trait EventSink: Send + Sync {
    fn deliver(&self, event: &AssistantEvent);
}

pub struct TauriEventSink<R: Runtime> {
    app: tauri::AppHandle<R>,
}

impl<R: Runtime> TauriEventSink<R> {
    pub fn new(app: tauri::AppHandle<R>) -> Self {
        Self { app }
    }
}

impl<R: Runtime> EventSink for TauriEventSink<R> {
    fn deliver(&self, event: &AssistantEvent) {
        if let Err(error) = self.app.emit(ASSISTANT_EVENT_NAME, event) {
            tracing::warn!(error = %error, sequence = event.sequence, "failed to emit assistant event");
        }
    }
}

pub struct SilentEventSink;

impl EventSink for SilentEventSink {
    fn deliver(&self, _event: &AssistantEvent) {}
}

#[derive(Clone)]
pub struct EventPublisher {
    sink: Arc<dyn EventSink>,
    sequence: Arc<AtomicU64>,
}

impl EventPublisher {
    pub fn new(sink: Arc<dyn EventSink>) -> Self {
        Self {
            sink,
            sequence: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn last_sequence(&self) -> u64 {
        self.sequence.load(Ordering::SeqCst)
    }

    pub fn publish(&self, scope: &EventScope, payload: AssistantEventPayload) {
        let sequence = self.sequence.fetch_add(1, Ordering::SeqCst) + 1;
        let event = AssistantEvent {
            sequence,
            session: scope.session.clone(),
            chat: scope.chat.clone(),
            turn: scope.turn.clone(),
            payload,
        };
        self.sink.deliver(&event);
    }
}

pub fn call_scope(identity: &CallIdentity) -> EventScope {
    EventScope {
        session: identity.session.clone(),
        chat: Some(identity.chat.clone()),
        turn: Some(identity.turn.clone()),
    }
}

struct LiveOperation {
    snapshot: OperationSnapshot,
    stop: CancellationToken,
    stop_requests: watch::Sender<u64>,
}

#[derive(Default)]
pub struct OperationBoard {
    operations: Mutex<HashMap<OperationId, LiveOperation>>,
}

impl OperationBoard {
    fn lock(&self) -> MutexGuard<'_, HashMap<OperationId, LiveOperation>> {
        self.operations
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    pub fn list(&self) -> Vec<OperationSnapshot> {
        let mut snapshots: Vec<OperationSnapshot> = self
            .lock()
            .values()
            .map(|operation| operation.snapshot.clone())
            .collect();
        snapshots.sort_by(|left, right| left.operation_id.cmp(&right.operation_id));
        snapshots
    }

    pub fn request_stop(&self, operation: &OperationId) -> Option<OperationSnapshot> {
        let mut operations = self.lock();
        let live = operations.get_mut(operation)?;
        if matches!(live.snapshot.state, OperationState::Stopping) {
            return None;
        }
        live.stop_requests.send_modify(|count| *count += 1);
        live.stop.cancel();
        live.snapshot.state = OperationState::Stopping;
        Some(live.snapshot.clone())
    }

    fn update(&self, operation: &OperationId, state: OperationState) -> Option<OperationSnapshot> {
        let mut operations = self.lock();
        let live = operations.get_mut(operation)?;
        live.snapshot.state = state;
        Some(live.snapshot.clone())
    }

    fn insert(&self, operation: LiveOperation) {
        let id = operation.snapshot.operation_id.clone();
        self.lock().insert(id, operation);
    }

    fn remove(&self, operation: &OperationId) -> bool {
        self.lock().remove(operation).is_some()
    }
}

#[derive(Clone)]
pub struct ToolEventPublisher {
    publisher: EventPublisher,
    operations: Arc<OperationBoard>,
    identity: CallIdentity,
    environment: Option<Arc<TurnEnvironment>>,
    recorded_operation: Arc<Mutex<Option<OperationRecord>>>,
}

pub struct ToolEventParts {
    pub publisher: EventPublisher,
    pub operations: Arc<OperationBoard>,
    pub identity: CallIdentity,
    pub environment: Option<Arc<TurnEnvironment>>,
}

impl ToolEventPublisher {
    pub fn new(parts: ToolEventParts) -> Self {
        Self {
            publisher: parts.publisher,
            operations: parts.operations,
            identity: parts.identity,
            environment: parts.environment,
            recorded_operation: Arc::new(Mutex::new(None)),
        }
    }

    pub fn take_recorded_operation(&self) -> Option<OperationRecord> {
        self.recorded_operation
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take()
    }

    fn record_operation(&self, record: OperationRecord) {
        *self
            .recorded_operation
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = Some(record);
    }

    pub fn identity(&self) -> &CallIdentity {
        &self.identity
    }

    pub fn environment(&self) -> Option<&TurnEnvironment> {
        self.environment.as_deref()
    }

    pub fn expected_zone(&self) -> Option<&str> {
        self.environment()
            .and_then(|environment| environment.zone.as_deref())
    }

    pub fn publish(&self, payload: AssistantEventPayload) {
        self.publisher.publish(&call_scope(&self.identity), payload);
    }

    pub fn begin_operation(&self, details: OperationDetails) -> OperationHandle {
        let snapshot = OperationSnapshot {
            operation_id: OperationId::generate(),
            identity: self.identity.clone(),
            details: details.clone(),
            state: OperationState::AwaitingApproval,
        };
        let stop = CancellationToken::new();
        let (stop_requests, _) = watch::channel(0_u64);
        self.operations.insert(LiveOperation {
            snapshot: snapshot.clone(),
            stop: stop.clone(),
            stop_requests: stop_requests.clone(),
        });
        self.publish(AssistantEventPayload::OperationUpdated {
            operation: snapshot.clone(),
        });
        OperationHandle {
            events: self.clone(),
            operation: snapshot.operation_id,
            details,
            stop,
            stop_requests,
            running_since: OnceLock::new(),
            finished: false,
        }
    }
}

pub struct OperationHandle {
    events: ToolEventPublisher,
    operation: OperationId,
    details: OperationDetails,
    stop: CancellationToken,
    stop_requests: watch::Sender<u64>,
    running_since: OnceLock<Instant>,
    finished: bool,
}

impl OperationHandle {
    pub fn id(&self) -> &OperationId {
        &self.operation
    }

    pub fn stop_signal(&self) -> CancellationToken {
        self.stop.clone()
    }

    pub fn stop_requests(&self) -> watch::Receiver<u64> {
        self.stop_requests.subscribe()
    }

    pub fn update(&self, state: OperationState) {
        if state == OperationState::Running {
            self.running_since.get_or_init(Instant::now);
        }
        let Some(snapshot) = self.events.operations.update(&self.operation, state) else {
            return;
        };
        self.events
            .publish(AssistantEventPayload::OperationUpdated {
                operation: snapshot,
            });
    }

    pub fn finish(self, terminal: OperationTerminal) {
        self.finish_with(terminal, None);
    }

    pub fn finish_with(mut self, terminal: OperationTerminal, rows: Option<RowCount>) {
        self.publish_terminal(terminal, rows);
    }

    fn elapsed_ms(&self) -> Option<u64> {
        let started = self.running_since.get()?;
        let elapsed = started.elapsed().as_millis();
        Some(u64::try_from(elapsed).unwrap_or(u64::MAX))
    }

    fn publish_terminal(&mut self, terminal: OperationTerminal, rows: Option<RowCount>) {
        self.finished = true;
        if !self.events.operations.remove(&self.operation) {
            return;
        }
        let metrics = OperationMetrics {
            rows,
            elapsed_ms: self.elapsed_ms(),
        };
        self.events.record_operation(OperationRecord {
            operation_id: self.operation.clone(),
            details: self.details.clone(),
            terminal: terminal.clone(),
            metrics,
        });
        self.events
            .publish(AssistantEventPayload::OperationFinished {
                operation_id: self.operation.clone(),
                identity: self.events.identity.clone(),
                terminal,
                metrics,
            });
    }
}

impl Drop for OperationHandle {
    fn drop(&mut self) {
        if !self.finished {
            self.publish_terminal(OperationTerminal::Abandoned, None);
        }
    }
}
