pub mod access;
pub mod budget;
pub mod compaction;
pub mod context;
#[cfg(not(feature = "test-utils"))]
mod diagnostics;
#[cfg(feature = "test-utils")]
pub mod diagnostics;
pub mod environment;
pub mod events;
pub mod evidence;
pub mod hooks;
pub mod instructions;
pub mod memory_recall;
pub mod prompt;
mod runner;
pub mod session;
pub mod transcript;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use serde::Serialize;

use self::access::{
    AccessBoard, AccessDefaults, AccessOverrides, ApprovalDecisionInput, ApprovalDesk,
    ApprovalError, ApprovalSnapshot, ChatAccessSnapshot,
};
use self::budget::HarnessLimits;
use self::context::ChatContext;
use self::environment::{ClockSource, CurrentContextProvider};
use self::events::{
    AssistantEventPayload, EventPublisher, EventScope, EventSink, OperationBoard, OperationSnapshot,
};
use self::instructions::{ResolvedSkill, TurnPreparation};
use self::memory_recall::MemoryRecallSource;
use self::session::{
    AttachmentOrigin, ChatId, ChatKey, Clock, ConnectedSessionId, ConnectedSessionInfo, NewChat,
    OperationId, PoolGenerationSource, SessionError, SessionRegistry, TurnId, TurnStart,
};
use self::transcript::Transcript;
use crate::ai::provider::capabilities::NativeToolSupport;
use crate::ai::provider::{ModelProviderFactory, ModelSettings, ReasoningLevel};
use crate::ai::tool_results::inspect::ResultInspectionProvider;
use crate::ai::tool_results::{
    ChatResults, CleanupReport, Completeness, ResultReference, ResultRoot, ResultSource,
    StorageError,
};
use crate::ai::tools::{AvailabilityScope, CapabilityProvider, CapabilityRegistry, ToolCatalogue};

pub use runner::TurnSummary;

pub const QUESTION_CHARACTER_LIMIT: usize = 8_000;
const DEFAULT_CHAT_TITLE: &str = "New chat";
const CHAT_TITLE_CHARACTER_LIMIT: usize = 48;
const TITLE_ELLIPSIS: char = '…';
const CHAT_DELETED_REASON: &str = "The chat was deleted.";
const SESSION_CLOSED_REASON: &str = "The connection was closed.";
const SELECT_DISABLED_REASON: &str = "Data reads were turned off for this chat.";

pub struct AssistantRuntimeParts {
    pub events: Arc<dyn EventSink>,
    pub models: Arc<dyn ModelProviderFactory>,
    pub clock: Arc<dyn Clock>,
    pub pool_generations: Arc<dyn PoolGenerationSource>,
    pub results_base: PathBuf,
    pub limits: HarnessLimits,
}

pub struct AssistantRuntime {
    sessions: SessionRegistry,
    access: Arc<AccessBoard>,
    approvals: ApprovalDesk,
    operations: Arc<OperationBoard>,
    events: EventPublisher,
    capabilities: CapabilityRegistry,
    clock_source: OnceLock<Arc<dyn ClockSource>>,
    memory_recall: OnceLock<Arc<dyn MemoryRecallSource>>,
    models: Arc<dyn ModelProviderFactory>,
    clock: Arc<dyn Clock>,
    pool_generations: Arc<dyn PoolGenerationSource>,
    results_base: PathBuf,
    results_root: OnceLock<Result<ResultRoot, StorageError>>,
    tool_support: Mutex<HashMap<String, NativeToolSupport>>,
    limits: HarnessLimits,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredResultSummary {
    pub reference: ResultReference,
    pub source: ResultSource,
    pub retained_bytes: u64,
    pub observed_bytes: Option<u64>,
    pub completeness: Completeness,
    pub truncated: bool,
    pub line_count: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSnapshot {
    pub chat: ChatId,
    pub title: String,
    pub created_at: String,
    pub access: Option<ChatAccessSnapshot>,
    pub reasoning: Option<ReasoningLevel>,
    pub active_turn: Option<TurnId>,
    pub attachment: Option<AttachmentOrigin>,
    pub transcript: Transcript,
    pub summary: Option<String>,
    pub context: ChatContext,
    pub results: Vec<StoredResultSummary>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSnapshot {
    pub session: ConnectedSessionId,
    pub info: ConnectedSessionInfo,
    pub last_sequence: u64,
    pub chats: Vec<ChatSnapshot>,
    pub pending_approvals: Vec<ApprovalSnapshot>,
    pub operations: Vec<OperationSnapshot>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatDirectoryEntry {
    pub chat: ChatId,
    pub title: String,
    pub active_turn: Option<TurnId>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDirectoryEntry {
    pub session: ConnectedSessionId,
    pub info: ConnectedSessionInfo,
    pub chats: Vec<ChatDirectoryEntry>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivitySnapshot {
    pub last_sequence: u64,
    pub sessions: Vec<SessionDirectoryEntry>,
    pub pending_approvals: Vec<ApprovalSnapshot>,
    pub operations: Vec<OperationSnapshot>,
}

pub struct StartTurnRequest {
    pub key: ChatKey,
    pub question: String,
    pub model: ModelSettings,
    pub preparation: TurnPreparation,
    pub round_limit: Option<usize>,
}

pub struct StartedTurn {
    pub turn: TurnId,
    pub completion: tokio::task::JoinHandle<TurnSummary>,
}

pub fn validate_question(question: &str, skill: Option<&ResolvedSkill>) -> Result<String, String> {
    let trimmed = question.trim();
    let is_blank = trimmed.is_empty();
    if let Some(run_skill) = skill
        && is_blank
    {
        return Ok(run_skill.default_question());
    }
    if is_blank {
        return Err("Ask a question first".to_string());
    }
    if trimmed.chars().count() > QUESTION_CHARACTER_LIMIT {
        return Err(format!(
            "Questions are limited to {QUESTION_CHARACTER_LIMIT} characters"
        ));
    }
    Ok(trimmed.to_string())
}

fn session_scope(session: &ConnectedSessionId) -> EventScope {
    EventScope {
        session: session.clone(),
        chat: None,
        turn: None,
    }
}

fn chat_scope(key: &ChatKey) -> EventScope {
    EventScope {
        session: key.session.clone(),
        chat: Some(key.chat.clone()),
        turn: None,
    }
}

impl AssistantRuntime {
    pub fn new(parts: AssistantRuntimeParts) -> Arc<Self> {
        let events = EventPublisher::new(parts.events);
        let runtime = Self {
            sessions: SessionRegistry::default(),
            access: Arc::new(AccessBoard::default()),
            approvals: ApprovalDesk::new(events.clone()),
            operations: Arc::new(OperationBoard::default()),
            events,
            capabilities: CapabilityRegistry::default(),
            clock_source: OnceLock::new(),
            memory_recall: OnceLock::new(),
            models: parts.models,
            clock: parts.clock,
            pool_generations: parts.pool_generations,
            results_base: parts.results_base,
            results_root: OnceLock::new(),
            tool_support: Mutex::new(HashMap::new()),
            limits: parts.limits,
        };
        runtime.register_provider(Arc::new(ResultInspectionProvider));
        Arc::new(runtime)
    }

    pub fn register_provider(&self, provider: Arc<dyn CapabilityProvider>) {
        self.capabilities.register(provider);
    }

    pub fn set_clock_source(&self, source: Arc<dyn ClockSource>) {
        let first_source = self.clock_source.set(source).is_ok();
        if first_source {
            self.register_provider(Arc::new(CurrentContextProvider));
        }
    }

    fn clock_source(&self) -> Option<&Arc<dyn ClockSource>> {
        self.clock_source.get()
    }

    pub fn set_memory_recall_source(&self, source: Arc<dyn MemoryRecallSource>) {
        let _ = self.memory_recall.set(source);
    }

    fn memory_recall_source(&self) -> Option<&Arc<dyn MemoryRecallSource>> {
        self.memory_recall.get()
    }

    pub fn catalogue_for(&self, scope: &AvailabilityScope<'_>) -> ToolCatalogue {
        self.capabilities.catalogue(scope)
    }

    pub fn events(&self) -> &EventPublisher {
        &self.events
    }

    pub fn approvals(&self) -> &ApprovalDesk {
        &self.approvals
    }

    pub fn access_board(&self) -> &Arc<AccessBoard> {
        &self.access
    }

    fn results_root(&self) -> &Result<ResultRoot, StorageError> {
        self.results_root
            .get_or_init(|| ResultRoot::open(&self.results_base))
    }

    pub fn initialize_storage(&self) -> Result<CleanupReport, StorageError> {
        match self.results_root() {
            Ok(root) => Ok(root.cleanup_abandoned()),
            Err(error) => Err(error.clone()),
        }
    }

    fn new_chat_results(&self) -> ChatResults {
        let created = self
            .results_root()
            .as_ref()
            .map_err(Clone::clone)
            .and_then(ResultRoot::create_chat_store);
        match created {
            Ok(store) => ChatResults::new(store),
            Err(error) => {
                tracing::warn!(error = %error, "assistant chat starts without private result storage");
                ChatResults::unavailable()
            }
        }
    }

    pub fn open_session(&self, info: ConnectedSessionInfo) -> ConnectedSessionId {
        let session = self.sessions.open(info);
        self.events.publish(
            &session_scope(&session),
            AssistantEventPayload::SessionOpened,
        );
        session
    }

    pub fn close_session(&self, session: &ConnectedSessionId) -> bool {
        self.approvals
            .invalidate_session(session, SESSION_CLOSED_REASON);
        let Some(closed) = self.sessions.close(session) else {
            return false;
        };
        for chat in &closed.chats {
            self.access.forget_chat(chat);
        }
        self.capabilities.forget_session(session);
        self.events.publish(
            &session_scope(session),
            AssistantEventPayload::SessionClosed,
        );
        true
    }

    pub fn close_sessions_for_connection(&self, connection_id: &str) -> usize {
        let matching: Vec<ConnectedSessionId> = self
            .sessions
            .session_ids()
            .into_iter()
            .filter(|session| {
                self.sessions
                    .info(session)
                    .is_some_and(|info| info.connection_id == connection_id)
            })
            .collect();
        matching
            .iter()
            .filter(|session| self.close_session(session))
            .count()
    }

    pub fn session_for_connection(&self, connection_id: &str) -> Option<ConnectedSessionId> {
        self.sessions.session_ids().into_iter().find(|session| {
            self.sessions
                .info(session)
                .is_some_and(|info| info.connection_id == connection_id)
        })
    }

    pub fn activity(&self) -> ActivitySnapshot {
        let last_sequence = self.events.last_sequence();
        let mut sessions: Vec<SessionDirectoryEntry> = self
            .sessions
            .session_ids()
            .iter()
            .filter_map(|session| self.sessions.with_session(session, directory_entry).ok())
            .collect();
        sessions.sort_by(|left, right| left.info.label.cmp(&right.info.label));
        ActivitySnapshot {
            last_sequence,
            sessions,
            pending_approvals: self.approvals.pending(),
            operations: self.operations.list(),
        }
    }

    pub fn create_chat(
        &self,
        session: &ConnectedSessionId,
        title: Option<String>,
    ) -> Result<ChatId, SessionError> {
        let title = title
            .map(|text| text.trim().to_string())
            .filter(|text| !text.is_empty())
            .unwrap_or_else(|| DEFAULT_CHAT_TITLE.to_string());
        let results = self.new_chat_results();
        let created = self.sessions.create_chat(NewChat {
            session: session.clone(),
            title: title.clone(),
            created_at: self.clock.now(),
            results: results.clone(),
        });
        let chat = created.inspect_err(|_| results.close())?;
        self.access.register_chat(&chat);
        let key = ChatKey {
            session: session.clone(),
            chat: chat.clone(),
        };
        self.events.publish(
            &chat_scope(&key),
            AssistantEventPayload::ChatCreated { title },
        );
        Ok(chat)
    }

    pub fn delete_chat(&self, key: &ChatKey) -> Result<(), SessionError> {
        self.approvals.invalidate_chat(key, CHAT_DELETED_REASON);
        self.sessions.delete_chat(key)?;
        self.access.forget_chat(&key.chat);
        self.capabilities.forget_chat(key);
        self.events
            .publish(&chat_scope(key), AssistantEventPayload::ChatDeleted);
        Ok(())
    }

    pub fn set_attachment(
        &self,
        key: &ChatKey,
        attachment: Option<AttachmentOrigin>,
    ) -> Result<(), SessionError> {
        self.sessions
            .with_chat_mut(key, |chat| chat.attachment = attachment)
    }

    pub fn set_access_defaults(&self, defaults: AccessDefaults) {
        self.access.set_defaults(defaults);
        self.invalidate_approvals_without_select();
    }

    pub fn set_chat_access(
        &self,
        key: &ChatKey,
        overrides: AccessOverrides,
    ) -> Result<ChatAccessSnapshot, SessionError> {
        self.sessions.with_chat_mut(key, |_chat| ())?;
        let access = self
            .access
            .set_overrides(&key.chat, overrides)
            .ok_or(SessionError::UnknownChat)?;
        self.invalidate_approvals_without_select();
        self.events.publish(
            &chat_scope(key),
            AssistantEventPayload::AccessChanged { access },
        );
        Ok(access)
    }

    pub fn set_chat_reasoning(
        &self,
        key: &ChatKey,
        reasoning: Option<ReasoningLevel>,
    ) -> Result<Option<ReasoningLevel>, SessionError> {
        self.sessions
            .with_chat_mut(key, |chat| chat.reasoning_override = reasoning)?;
        self.events.publish(
            &chat_scope(key),
            AssistantEventPayload::ReasoningChanged { reasoning },
        );
        Ok(reasoning)
    }

    fn invalidate_approvals_without_select(&self) {
        let access = Arc::clone(&self.access);
        self.approvals.invalidate_where(
            |identity| {
                access
                    .permissions(&identity.chat)
                    .is_none_or(|permissions| !permissions.effective.allow_select)
            },
            SELECT_DISABLED_REASON,
        );
    }

    pub fn decide_approval(&self, input: &ApprovalDecisionInput) -> Result<(), ApprovalError> {
        self.approvals.decide(input)
    }

    pub fn list_operations(&self) -> Vec<OperationSnapshot> {
        self.operations.list()
    }

    pub fn stop_operation(&self, operation: &OperationId) -> bool {
        let Some(snapshot) = self.operations.request_stop(operation) else {
            return false;
        };
        let scope = events::call_scope(&snapshot.identity);
        self.events.publish(
            &scope,
            AssistantEventPayload::OperationUpdated {
                operation: snapshot,
            },
        );
        true
    }

    pub fn stop_turn(&self, key: &ChatKey) -> Result<bool, SessionError> {
        self.sessions.cancel_turn(key)
    }

    pub fn snapshot(&self, session: &ConnectedSessionId) -> Result<SessionSnapshot, SessionError> {
        let last_sequence = self.events.last_sequence();
        let contents = self
            .sessions
            .with_session(session, |found| session_contents(found, &self.access))?;
        let belongs = |candidate: &ConnectedSessionId| candidate == session;
        Ok(SessionSnapshot {
            session: session.clone(),
            info: contents.info,
            last_sequence,
            chats: contents.chats,
            pending_approvals: self
                .approvals
                .pending()
                .into_iter()
                .filter(|approval| belongs(&approval.request.identity.session))
                .collect(),
            operations: self
                .operations
                .list()
                .into_iter()
                .filter(|operation| belongs(&operation.identity.session))
                .collect(),
        })
    }

    pub fn session_info(&self, session: &ConnectedSessionId) -> Option<ConnectedSessionInfo> {
        self.sessions.info(session)
    }

    pub fn start_turn(self: &Arc<Self>, request: StartTurnRequest) -> Result<StartedTurn, String> {
        let question = validate_question(&request.question, request.preparation.skill.as_ref())?;
        let turn = TurnId::generate();
        let seed = self
            .sessions
            .begin_turn(TurnStart {
                key: request.key.clone(),
                turn: turn.clone(),
                instructions: request.preparation.instructions.fingerprint.clone(),
            })
            .map_err(|error| error.to_string())?;
        self.title_untitled_chat(&request.key, &question);
        let connection_label = self
            .sessions
            .info(&request.key.session)
            .map(|info| info.label)
            .unwrap_or_default();
        let model = request
            .model
            .with_reasoning_override(seed.reasoning_override);
        let limits = HarnessLimits {
            round_limit: request
                .round_limit
                .unwrap_or(self.limits.round_limit)
                .max(1),
            ..self.limits
        };
        let launch = runner::TurnLaunch {
            runtime: Arc::clone(self),
            limits,
            key: request.key,
            turn: turn.clone(),
            question,
            model,
            seed,
            connection_label,
            preparation: request.preparation,
        };
        let completion = tokio::spawn(runner::run_turn(launch));
        Ok(StartedTurn { turn, completion })
    }

    fn title_untitled_chat(&self, key: &ChatKey, question: &str) {
        let renamed = self
            .sessions
            .with_chat_mut(key, |chat| title_if_untitled(chat, question));
        if renamed.is_err() {
            tracing::debug!("chat was removed before it could be titled");
        }
    }

    fn cached_tool_support(&self, settings: &ModelSettings) -> Option<NativeToolSupport> {
        self.tool_support
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&settings.capability_key())
            .cloned()
    }

    fn remember_tool_support(&self, settings: &ModelSettings, support: &NativeToolSupport) {
        let conclusive = matches!(
            support,
            NativeToolSupport::Supported | NativeToolSupport::Unsupported { .. }
        );
        if !conclusive {
            return;
        }
        self.tool_support
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(settings.capability_key(), support.clone());
    }

    pub fn forget_tool_support(&self) {
        self.tool_support
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clear();
    }
}

fn title_if_untitled(chat: &mut session::Chat, question: &str) {
    let untitled = chat.title == DEFAULT_CHAT_TITLE && chat.transcript.exchanges().is_empty();
    if untitled {
        chat.title = title_from_question(question);
    }
}

fn title_from_question(question: &str) -> String {
    let first_line = question.lines().next().unwrap_or_default().trim();
    let fits = first_line.chars().count() <= CHAT_TITLE_CHARACTER_LIMIT;
    if fits {
        return first_line.to_string();
    }
    let shortened: String = first_line
        .chars()
        .take(CHAT_TITLE_CHARACTER_LIMIT)
        .collect();
    format!("{}{TITLE_ELLIPSIS}", shortened.trim_end())
}

fn directory_entry(session: &session::ConnectedSession) -> SessionDirectoryEntry {
    SessionDirectoryEntry {
        session: session.id.clone(),
        info: session.info.clone(),
        chats: session
            .chats
            .iter()
            .map(|chat| ChatDirectoryEntry {
                chat: chat.id.clone(),
                title: chat.title.clone(),
                active_turn: chat.active_turn.as_ref().map(|active| active.turn.clone()),
            })
            .collect(),
    }
}

struct SessionContents {
    info: ConnectedSessionInfo,
    chats: Vec<ChatSnapshot>,
}

fn session_contents(session: &session::ConnectedSession, access: &AccessBoard) -> SessionContents {
    SessionContents {
        info: session.info.clone(),
        chats: session
            .chats
            .iter()
            .map(|chat| chat_snapshot(chat, access))
            .collect(),
    }
}

fn chat_snapshot(chat: &session::Chat, access: &AccessBoard) -> ChatSnapshot {
    let results = chat
        .results
        .store()
        .map(|store| store.entries())
        .unwrap_or_default()
        .into_iter()
        .map(|entry| StoredResultSummary {
            reference: entry.reference,
            source: entry.source,
            retained_bytes: entry.retained_bytes,
            observed_bytes: entry.observed_bytes,
            completeness: entry.completeness,
            truncated: entry.truncated,
            line_count: entry.line_count,
        })
        .collect();
    ChatSnapshot {
        chat: chat.id.clone(),
        title: chat.title.clone(),
        created_at: crate::timestamps::stored_timestamp(chat.created_at),
        access: access.chat_access(&chat.id),
        reasoning: chat.reasoning_override,
        active_turn: chat.active_turn.as_ref().map(|active| active.turn.clone()),
        attachment: chat.attachment.clone(),
        transcript: chat.transcript.clone(),
        summary: chat.summary.clone(),
        context: chat.context,
        results,
    }
}
