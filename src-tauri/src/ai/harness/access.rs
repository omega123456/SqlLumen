use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::sync::{oneshot, watch};
use tokio_util::sync::CancellationToken;

use super::events::{AssistantEventPayload, EventPublisher, call_scope};
use super::session::{
    ApprovalId, CallIdentity, ChatId, ChatKey, ConnectedSessionId, ExecutionPoolGeneration,
};

pub const ALLOW_SELECT_SETTING: &str = "ai.assistant.allowSelect";
pub const REQUIRE_APPROVAL_SETTING: &str = "ai.assistant.requireApproval";
const TRUE_SETTING: &str = "true";
const FALSE_SETTING: &str = "false";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AccessSetting {
    #[default]
    Inherit,
    On,
    Off,
}

impl AccessSetting {
    fn resolve(self, default_value: bool) -> bool {
        match self {
            Self::Inherit => default_value,
            Self::On => true,
            Self::Off => false,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessOverrides {
    pub allow_select: AccessSetting,
    pub require_approval: AccessSetting,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessDefaults {
    pub allow_select: bool,
    pub require_approval: bool,
}

impl Default for AccessDefaults {
    fn default() -> Self {
        Self {
            allow_select: false,
            require_approval: true,
        }
    }
}

pub struct StoredAccessSettings<'a> {
    pub allow_select: Option<&'a str>,
    pub require_approval: Option<&'a str>,
}

impl AccessDefaults {
    pub fn from_settings(stored: &StoredAccessSettings<'_>) -> Self {
        let defaults = Self::default();
        Self {
            allow_select: parse_flag(stored.allow_select).unwrap_or(defaults.allow_select),
            require_approval: parse_flag(stored.require_approval)
                .unwrap_or(defaults.require_approval),
        }
    }
}

fn parse_flag(stored: Option<&str>) -> Option<bool> {
    match stored?.trim() {
        TRUE_SETTING => Some(true),
        FALSE_SETTING => Some(false),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectivePermissions {
    pub schema_inspection: bool,
    pub allow_select: bool,
    pub require_approval: bool,
}

impl EffectivePermissions {
    fn resolve(defaults: AccessDefaults, overrides: AccessOverrides) -> Self {
        Self {
            schema_inspection: true,
            allow_select: overrides.allow_select.resolve(defaults.allow_select),
            require_approval: overrides
                .require_approval
                .resolve(defaults.require_approval),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionRevision {
    pub global: u64,
    pub chat: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionSnapshot {
    pub effective: EffectivePermissions,
    pub revision: PermissionRevision,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAccessSnapshot {
    pub overrides: AccessOverrides,
    pub defaults: AccessDefaults,
    pub effective: EffectivePermissions,
    pub revision: PermissionRevision,
}

#[derive(Clone, Copy, Default)]
struct ChatAccess {
    defaults: AccessDefaults,
    overrides: AccessOverrides,
    revision: u64,
}

#[derive(Default)]
struct AccessState {
    defaults: AccessDefaults,
    global_revision: u64,
    chats: HashMap<ChatId, ChatAccess>,
}

impl AccessState {
    fn snapshot(&self, chat: &ChatId) -> Option<ChatAccessSnapshot> {
        let access = self.chats.get(chat)?;
        Some(ChatAccessSnapshot {
            overrides: access.overrides,
            defaults: access.defaults,
            effective: EffectivePermissions::resolve(access.defaults, access.overrides),
            revision: PermissionRevision {
                global: self.global_revision,
                chat: access.revision,
            },
        })
    }
}

pub struct AccessBoard {
    state: Mutex<AccessState>,
    changes: watch::Sender<u64>,
}

impl Default for AccessBoard {
    fn default() -> Self {
        Self::new(AccessDefaults::default())
    }
}

impl AccessBoard {
    pub fn new(defaults: AccessDefaults) -> Self {
        let (changes, _receiver) = watch::channel(0);
        Self {
            state: Mutex::new(AccessState {
                defaults,
                ..AccessState::default()
            }),
            changes,
        }
    }

    fn lock(&self) -> MutexGuard<'_, AccessState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn announce_change(&self) {
        self.changes.send_modify(|counter| *counter += 1);
    }

    pub fn defaults(&self) -> AccessDefaults {
        self.lock().defaults
    }

    pub fn register_chat(&self, chat: &ChatId) {
        let mut state = self.lock();
        let access = ChatAccess {
            defaults: state.defaults,
            ..ChatAccess::default()
        };
        state.chats.insert(chat.clone(), access);
    }

    pub fn forget_chat(&self, chat: &ChatId) {
        self.lock().chats.remove(chat);
        self.announce_change();
    }

    pub fn set_defaults(&self, defaults: AccessDefaults) {
        self.lock().defaults = defaults;
    }

    pub fn bump_global_revision(&self) {
        self.lock().global_revision += 1;
        self.announce_change();
    }

    pub fn set_overrides(
        &self,
        chat: &ChatId,
        overrides: AccessOverrides,
    ) -> Option<ChatAccessSnapshot> {
        let snapshot = {
            let mut state = self.lock();
            let access = state.chats.get_mut(chat)?;
            access.overrides = overrides;
            access.revision += 1;
            state.snapshot(chat)
        };
        self.announce_change();
        snapshot
    }

    pub fn chat_access(&self, chat: &ChatId) -> Option<ChatAccessSnapshot> {
        self.lock().snapshot(chat)
    }

    pub fn permissions(&self, chat: &ChatId) -> Option<PermissionSnapshot> {
        let access = self.chat_access(chat)?;
        Some(PermissionSnapshot {
            effective: access.effective,
            revision: access.revision,
        })
    }
}

#[derive(Clone)]
pub struct AccessWatch {
    board: Arc<AccessBoard>,
    chat: ChatId,
}

impl AccessWatch {
    pub fn new(board: Arc<AccessBoard>, chat: ChatId) -> Self {
        Self { board, chat }
    }

    pub fn current(&self) -> Option<PermissionSnapshot> {
        self.board.permissions(&self.chat)
    }

    pub fn is_current(&self, snapshot: &PermissionSnapshot) -> bool {
        self.current()
            .is_some_and(|current| current.revision == snapshot.revision)
    }

    pub async fn changed_since(&self, snapshot: &PermissionSnapshot) {
        let mut receiver = self.board.changes.subscribe();
        while self.is_current(snapshot) && receiver.changed().await.is_ok() {}
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoundValueDisplay {
    pub type_name: String,
    pub value: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadExtension {
    pub timed_out_after_seconds: u64,
    pub requested_seconds: u64,
    pub reason: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequest {
    pub identity: CallIdentity,
    pub target: String,
    pub statement: String,
    pub bound_values: Vec<BoundValueDisplay>,
    pub limits: String,
    pub extension: Option<ReadExtension>,
}

impl ApprovalRequest {
    pub fn fingerprint(&self) -> String {
        fingerprint(self)
    }
}

pub(crate) fn fingerprint(value: &impl Serialize) -> String {
    let encoded = serde_json::to_vec(value).unwrap_or_default();
    hex::encode(Sha256::digest(encoded))
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalSnapshot {
    pub approval_id: ApprovalId,
    pub fingerprint: String,
    pub request: ApprovalRequest,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ApprovalDecision {
    Approve,
    Reject,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalDecisionInput {
    pub approval_id: ApprovalId,
    pub session: ConnectedSessionId,
    pub chat: ChatId,
    pub fingerprint: String,
    pub decision: ApprovalDecision,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ApprovalError {
    UnknownApproval,
    WrongChat,
    ChangedRequest,
    AlreadyUsed,
    MismatchedGrant,
}

impl std::fmt::Display for ApprovalError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let message = match self {
            Self::UnknownApproval => "The approval request is no longer pending",
            Self::WrongChat => "The approval belongs to another chat",
            Self::ChangedRequest => "The request changed after it was shown",
            Self::AlreadyUsed => "The approval was already used",
            Self::MismatchedGrant => "The approval does not match this execution",
        };
        formatter.write_str(message)
    }
}

#[derive(Debug)]
pub struct ApprovalGrant {
    approval_id: ApprovalId,
    fingerprint: String,
    identity: CallIdentity,
    used: std::sync::atomic::AtomicBool,
}

pub struct GrantCheck<'a> {
    pub fingerprint: &'a str,
    pub identity: &'a CallIdentity,
    pub pool_generation: Option<ExecutionPoolGeneration>,
}

impl ApprovalGrant {
    pub fn approval_id(&self) -> &ApprovalId {
        &self.approval_id
    }

    pub fn consume(&self, check: &GrantCheck<'_>) -> Result<(), ApprovalError> {
        let matches_request = self.fingerprint == check.fingerprint
            && self.identity == *check.identity
            && self.identity.pool_generation == check.pool_generation;
        if !matches_request {
            return Err(ApprovalError::MismatchedGrant);
        }
        let already_used = self.used.swap(true, std::sync::atomic::Ordering::SeqCst);
        if already_used {
            return Err(ApprovalError::AlreadyUsed);
        }
        Ok(())
    }
}

#[derive(Debug)]
pub enum ApprovalOutcome {
    Approved(ApprovalGrant),
    Rejected,
    Invalidated { reason: String },
    Cancelled,
}

const RESOLUTION_APPROVED: &str = "approved";
const RESOLUTION_REJECTED: &str = "rejected";
const RESOLUTION_INVALIDATED: &str = "invalidated";
const RESOLUTION_CANCELLED: &str = "cancelled";

struct PendingApproval {
    snapshot: ApprovalSnapshot,
    responder: oneshot::Sender<ApprovalOutcome>,
}

#[derive(Clone)]
pub struct ApprovalDesk {
    pending: Arc<Mutex<HashMap<ApprovalId, PendingApproval>>>,
    events: EventPublisher,
}

pub struct ApprovalWait<'a> {
    pub request: ApprovalRequest,
    pub cancellation: &'a CancellationToken,
}

impl ApprovalDesk {
    pub fn new(events: EventPublisher) -> Self {
        Self {
            pending: Arc::new(Mutex::new(HashMap::new())),
            events,
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<ApprovalId, PendingApproval>> {
        self.pending.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn pending(&self) -> Vec<ApprovalSnapshot> {
        let mut snapshots: Vec<ApprovalSnapshot> = self
            .lock()
            .values()
            .map(|pending| pending.snapshot.clone())
            .collect();
        snapshots.sort_by(|left, right| left.approval_id.cmp(&right.approval_id));
        snapshots
    }

    pub async fn request(&self, wait: ApprovalWait<'_>) -> ApprovalOutcome {
        let approval_id = ApprovalId::generate();
        let snapshot = ApprovalSnapshot {
            approval_id: approval_id.clone(),
            fingerprint: wait.request.fingerprint(),
            request: wait.request,
        };
        let (responder, receiver) = oneshot::channel();
        let scope = call_scope(&snapshot.request.identity);
        self.lock().insert(
            approval_id.clone(),
            PendingApproval {
                snapshot: snapshot.clone(),
                responder,
            },
        );
        self.events.publish(
            &scope,
            AssistantEventPayload::ApprovalRequested { approval: snapshot },
        );
        tokio::select! {
            biased;
            () = wait.cancellation.cancelled() => self.cancel(&approval_id),
            outcome = receiver => outcome.unwrap_or(ApprovalOutcome::Cancelled),
        }
    }

    fn cancel(&self, approval_id: &ApprovalId) -> ApprovalOutcome {
        if let Some(pending) = self.lock().remove(approval_id) {
            self.announce(&pending.snapshot, RESOLUTION_CANCELLED);
        }
        ApprovalOutcome::Cancelled
    }

    fn announce(&self, snapshot: &ApprovalSnapshot, resolution: &str) {
        self.events.publish(
            &call_scope(&snapshot.request.identity),
            AssistantEventPayload::ApprovalResolved {
                approval_id: snapshot.approval_id.as_str().to_string(),
                resolution: resolution.to_string(),
            },
        );
    }

    pub fn decide(&self, input: &ApprovalDecisionInput) -> Result<(), ApprovalError> {
        let pending = take_matching_approval(&mut self.lock(), input)?;
        let resolution = decision_resolution(input.decision, &pending.snapshot);
        self.announce(&pending.snapshot, resolution.label);
        if pending.responder.send(resolution.outcome).is_err() {
            tracing::debug!("approval decision arrived after the requester stopped waiting");
        }
        Ok(())
    }

    pub fn invalidate_chat(&self, key: &ChatKey, reason: &str) -> usize {
        self.invalidate_where(
            |identity| identity.session == key.session && identity.chat == key.chat,
            reason,
        )
    }

    pub fn invalidate_session(&self, session: &ConnectedSessionId, reason: &str) -> usize {
        self.invalidate_where(|identity| identity.session == *session, reason)
    }

    pub fn invalidate_where(&self, matches: impl Fn(&CallIdentity) -> bool, reason: &str) -> usize {
        let removed: Vec<PendingApproval> = {
            let mut pending_approvals = self.lock();
            let doomed: Vec<ApprovalId> = pending_approvals
                .iter()
                .filter(|(_, pending)| matches(&pending.snapshot.request.identity))
                .map(|(approval_id, _)| approval_id.clone())
                .collect();
            doomed
                .iter()
                .filter_map(|approval_id| pending_approvals.remove(approval_id))
                .collect()
        };
        let count = removed.len();
        for pending in removed {
            self.resolve_invalidated(pending, reason);
        }
        count
    }

    fn resolve_invalidated(&self, pending: PendingApproval, reason: &str) {
        self.announce(&pending.snapshot, RESOLUTION_INVALIDATED);
        let outcome = ApprovalOutcome::Invalidated {
            reason: reason.to_string(),
        };
        if pending.responder.send(outcome).is_err() {
            tracing::debug!("invalidated approval had no waiting requester");
        }
    }
}

fn take_matching_approval(
    pending_approvals: &mut HashMap<ApprovalId, PendingApproval>,
    input: &ApprovalDecisionInput,
) -> Result<PendingApproval, ApprovalError> {
    let found = pending_approvals
        .get(&input.approval_id)
        .ok_or(ApprovalError::UnknownApproval)?;
    let identity = &found.snapshot.request.identity;
    let belongs_to_chat = identity.session == input.session && identity.chat == input.chat;
    if !belongs_to_chat {
        return Err(ApprovalError::WrongChat);
    }
    if found.snapshot.fingerprint != input.fingerprint {
        return Err(ApprovalError::ChangedRequest);
    }
    pending_approvals
        .remove(&input.approval_id)
        .ok_or(ApprovalError::UnknownApproval)
}

struct DecisionResolution {
    outcome: ApprovalOutcome,
    label: &'static str,
}

fn decision_resolution(
    decision: ApprovalDecision,
    snapshot: &ApprovalSnapshot,
) -> DecisionResolution {
    if decision == ApprovalDecision::Reject {
        return DecisionResolution {
            outcome: ApprovalOutcome::Rejected,
            label: RESOLUTION_REJECTED,
        };
    }
    let grant = ApprovalGrant {
        approval_id: snapshot.approval_id.clone(),
        fingerprint: snapshot.fingerprint.clone(),
        identity: snapshot.request.identity.clone(),
        used: std::sync::atomic::AtomicBool::new(false),
    };
    DecisionResolution {
        outcome: ApprovalOutcome::Approved(grant),
        label: RESOLUTION_APPROVED,
    }
}
