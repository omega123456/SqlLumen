use std::collections::{BTreeSet, HashMap};
use std::sync::{Mutex, MutexGuard, PoisonError};

use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use super::context::ChatContext;
use super::instructions::{InstructionsFingerprint, InstructionsUpdate, PinnedSkill};
use super::transcript::Transcript;
use crate::ai::provider::ReasoningLevel;
use crate::ai::tool_results::ChatResults;

macro_rules! identity_type {
    ($name:ident, $prefix:literal) => {
        #[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
        pub struct $name(String);

        impl $name {
            pub fn generate() -> Self {
                Self(format!("{}{}", $prefix, uuid::Uuid::new_v4().simple()))
            }

            pub fn from_text(text: &str) -> Self {
                Self(text.to_string())
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }
    };
}

identity_type!(ConnectedSessionId, "session-");
identity_type!(ChatId, "chat-");
identity_type!(TurnId, "turn-");
identity_type!(CallId, "call-");
identity_type!(OperationId, "operation-");
identity_type!(ApprovalId, "approval-");

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ExecutionPoolGeneration(pub u64);

pub trait PoolGenerationSource: Send + Sync {
    fn current_generation(&self, connection_id: &str) -> Option<ExecutionPoolGeneration>;
}

pub struct NoPoolGenerations;

impl PoolGenerationSource for NoPoolGenerations {
    fn current_generation(&self, _connection_id: &str) -> Option<ExecutionPoolGeneration> {
        None
    }
}

pub trait Clock: Send + Sync {
    fn now(&self) -> Timestamp;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> Timestamp {
        Timestamp::now()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CallIdentity {
    pub session: ConnectedSessionId,
    pub connection_id: String,
    pub chat: ChatId,
    pub turn: TurnId,
    pub call: CallId,
    pub pool_generation: Option<ExecutionPoolGeneration>,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatKey {
    pub session: ConnectedSessionId,
    pub chat: ChatId,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedSessionInfo {
    pub connection_id: String,
    pub profile_id: String,
    pub label: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentOrigin {
    pub tab_id: String,
    pub text_fingerprint: String,
}

#[derive(Clone)]
pub struct ActiveTurn {
    pub turn: TurnId,
    pub cancellation: CancellationToken,
}

pub struct Chat {
    pub id: ChatId,
    pub title: String,
    pub created_at: Timestamp,
    pub transcript: Transcript,
    pub summary: Option<String>,
    pub context: ChatContext,
    pub active_turn: Option<ActiveTurn>,
    pub attachment: Option<AttachmentOrigin>,
    pub reasoning_override: Option<ReasoningLevel>,
    pub results: ChatResults,
    pub instructions: Option<InstructionsFingerprint>,
    pub pinned_skills: Vec<PinnedSkill>,
    pub surfaced_memories: BTreeSet<i64>,
}

pub struct ConnectedSession {
    pub id: ConnectedSessionId,
    pub info: ConnectedSessionInfo,
    pub chats: Vec<Chat>,
}

impl ConnectedSession {
    pub fn chat_mut(&mut self, chat: &ChatId) -> Option<&mut Chat> {
        self.chats
            .iter_mut()
            .find(|candidate| candidate.id == *chat)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SessionError {
    UnknownSession,
    UnknownChat,
    TurnActive,
    StaleTurn,
}

impl std::fmt::Display for SessionError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let message = match self {
            Self::UnknownSession => "The connection's assistant session has ended",
            Self::UnknownChat => "The chat no longer exists",
            Self::TurnActive => "The chat is already answering a question",
            Self::StaleTurn => "The turn is no longer active",
        };
        formatter.write_str(message)
    }
}

pub struct NewChat {
    pub session: ConnectedSessionId,
    pub title: String,
    pub created_at: Timestamp,
    pub results: ChatResults,
}

pub struct TurnStart {
    pub key: ChatKey,
    pub turn: TurnId,
    pub instructions: InstructionsFingerprint,
}

#[derive(Clone)]
pub struct TurnSeed {
    pub connection_id: String,
    pub transcript: Transcript,
    pub summary: Option<String>,
    pub context: ChatContext,
    pub results: ChatResults,
    pub reasoning_override: Option<ReasoningLevel>,
    pub cancellation: CancellationToken,
    pub previous_instructions: Option<InstructionsFingerprint>,
    pub instructions_update: Option<InstructionsUpdate>,
    pub pinned_skills: Vec<PinnedSkill>,
    pub surfaced_memories: BTreeSet<i64>,
}

pub struct TurnCommit {
    pub key: ChatKey,
    pub turn: TurnId,
    pub transcript: Transcript,
    pub summary: Option<String>,
    pub context: ChatContext,
    pub instructions: Option<InstructionsFingerprint>,
    pub pinned_skills: Vec<PinnedSkill>,
    pub surfaced_memories: BTreeSet<i64>,
}

pub struct ClosedSession {
    pub chats: Vec<ChatId>,
}

#[derive(Default)]
pub struct SessionRegistry {
    sessions: Mutex<HashMap<ConnectedSessionId, ConnectedSession>>,
}

impl SessionRegistry {
    fn lock(&self) -> MutexGuard<'_, HashMap<ConnectedSessionId, ConnectedSession>> {
        self.sessions.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn open(&self, info: ConnectedSessionInfo) -> ConnectedSessionId {
        let id = ConnectedSessionId::generate();
        let session = ConnectedSession {
            id: id.clone(),
            info,
            chats: Vec::new(),
        };
        self.lock().insert(id.clone(), session);
        id
    }

    pub fn close(&self, session: &ConnectedSessionId) -> Option<ClosedSession> {
        let removed = self.lock().remove(session)?;
        let chats = removed.chats.iter().map(|chat| chat.id.clone()).collect();
        removed.chats.iter().for_each(retire_chat);
        Some(ClosedSession { chats })
    }

    pub fn session_ids(&self) -> Vec<ConnectedSessionId> {
        self.lock().keys().cloned().collect()
    }

    pub fn info(&self, session: &ConnectedSessionId) -> Option<ConnectedSessionInfo> {
        self.lock().get(session).map(|found| found.info.clone())
    }

    pub fn create_chat(&self, request: NewChat) -> Result<ChatId, SessionError> {
        let mut sessions = self.lock();
        let session = sessions
            .get_mut(&request.session)
            .ok_or(SessionError::UnknownSession)?;
        let id = ChatId::generate();
        session.chats.push(Chat {
            id: id.clone(),
            title: request.title,
            created_at: request.created_at,
            transcript: Transcript::default(),
            summary: None,
            context: ChatContext::default(),
            active_turn: None,
            attachment: None,
            reasoning_override: None,
            results: request.results,
            instructions: None,
            pinned_skills: Vec::new(),
            surfaced_memories: BTreeSet::new(),
        });
        Ok(id)
    }

    pub fn delete_chat(&self, key: &ChatKey) -> Result<(), SessionError> {
        let removed = {
            let mut sessions = self.lock();
            let found = sessions
                .get_mut(&key.session)
                .ok_or(SessionError::UnknownSession)?;
            let position = found
                .chats
                .iter()
                .position(|candidate| candidate.id == key.chat)
                .ok_or(SessionError::UnknownChat)?;
            found.chats.remove(position)
        };
        retire_chat(&removed);
        Ok(())
    }

    pub fn with_session<Output>(
        &self,
        session: &ConnectedSessionId,
        read: impl FnOnce(&ConnectedSession) -> Output,
    ) -> Result<Output, SessionError> {
        let sessions = self.lock();
        let found = sessions.get(session).ok_or(SessionError::UnknownSession)?;
        Ok(read(found))
    }

    pub fn with_chat_mut<Output>(
        &self,
        key: &ChatKey,
        update: impl FnOnce(&mut Chat) -> Output,
    ) -> Result<Output, SessionError> {
        let mut sessions = self.lock();
        let session = sessions
            .get_mut(&key.session)
            .ok_or(SessionError::UnknownSession)?;
        let chat = session
            .chat_mut(&key.chat)
            .ok_or(SessionError::UnknownChat)?;
        Ok(update(chat))
    }

    pub fn begin_turn(&self, start: TurnStart) -> Result<TurnSeed, SessionError> {
        let mut sessions = self.lock();
        let session = sessions
            .get_mut(&start.key.session)
            .ok_or(SessionError::UnknownSession)?;
        let connection_id = session.info.connection_id.clone();
        let chat = session
            .chat_mut(&start.key.chat)
            .ok_or(SessionError::UnknownChat)?;
        if chat.active_turn.is_some() {
            return Err(SessionError::TurnActive);
        }
        let cancellation = CancellationToken::new();
        chat.active_turn = Some(ActiveTurn {
            turn: start.turn,
            cancellation: cancellation.clone(),
        });
        Ok(TurnSeed {
            connection_id,
            transcript: chat.transcript.clone(),
            summary: chat.summary.clone(),
            context: chat.context,
            results: chat.results.clone(),
            reasoning_override: chat.reasoning_override,
            cancellation,
            previous_instructions: chat.instructions.clone(),
            instructions_update: instructions_update(chat, &start.instructions),
            pinned_skills: chat.pinned_skills.clone(),
            surfaced_memories: chat.surfaced_memories.clone(),
        })
    }

    pub fn commit_turn(&self, commit: TurnCommit) -> Result<(), SessionError> {
        let key = commit.key.clone();
        self.with_chat_mut(&key, |chat| apply_commit(chat, commit))?
    }

    pub fn retire_turn(&self, key: &ChatKey, turn: &TurnId) {
        let retired = self.with_chat_mut(key, |chat| release_turn(chat, turn));
        if retired.is_err() {
            tracing::debug!("turn retired after its chat was removed");
        }
    }

    pub fn cancel_turn(&self, key: &ChatKey) -> Result<bool, SessionError> {
        self.with_chat_mut(key, cancel_active_turn)
    }
}

fn instructions_update(
    chat: &Chat,
    current: &InstructionsFingerprint,
) -> Option<InstructionsUpdate> {
    let has_exchanges = !chat.transcript.exchanges().is_empty();
    if !has_exchanges {
        return None;
    }
    let previous = chat.instructions.as_ref()?;
    let scopes = current.changes_since(previous);
    if scopes.is_empty() {
        return None;
    }
    Some(InstructionsUpdate { scopes })
}

fn owns_turn(chat: &Chat, turn: &TurnId) -> bool {
    chat.active_turn
        .as_ref()
        .is_some_and(|active| active.turn == *turn)
}

fn apply_commit(chat: &mut Chat, commit: TurnCommit) -> Result<(), SessionError> {
    if !owns_turn(chat, &commit.turn) {
        return Err(SessionError::StaleTurn);
    }
    chat.transcript = commit.transcript;
    chat.summary = commit.summary;
    chat.context = commit.context;
    chat.instructions = commit.instructions;
    chat.pinned_skills = commit.pinned_skills;
    chat.surfaced_memories = commit.surfaced_memories;
    chat.active_turn = None;
    Ok(())
}

fn release_turn(chat: &mut Chat, turn: &TurnId) {
    if owns_turn(chat, turn) {
        chat.active_turn = None;
    }
}

fn cancel_active_turn(chat: &mut Chat) -> bool {
    let Some(active) = &chat.active_turn else {
        return false;
    };
    active.cancellation.cancel();
    true
}

fn retire_chat(chat: &Chat) {
    if let Some(active) = &chat.active_turn {
        active.cancellation.cancel();
    }
    chat.results.close();
}
