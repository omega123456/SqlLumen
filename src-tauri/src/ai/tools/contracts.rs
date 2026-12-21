use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio_util::sync::CancellationToken;

use crate::ai::harness::access::{
    AccessWatch, ApprovalDesk, EffectivePermissions, PermissionSnapshot,
};
use crate::ai::harness::events::{RowCount, ToolEventPublisher};
use crate::ai::harness::session::{CallIdentity, ChatId, ChatKey, ConnectedSessionId};
use crate::ai::provider::ToolDefinition;
use crate::ai::tool_results::{ChatResults, Completeness, RecordedResult};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ProviderOrigin {
    BuiltIn,
    Remote,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ToolKind {
    ResultInspection,
    SchemaSearch,
    SchemaMetadata,
    MemorySearch,
    MemoryRead,
    MemoryWrite,
    DatabaseRead,
    SessionContext,
    Skill,
    RemoteDiscovery,
    Remote,
}

impl ToolKind {
    pub fn is_search(self) -> bool {
        matches!(
            self,
            Self::SchemaSearch | Self::MemorySearch | Self::RemoteDiscovery
        )
    }

    pub fn requires_select_permission(self) -> bool {
        self == Self::DatabaseRead
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolSpec {
    pub definition: ToolDefinition,
    pub kind: ToolKind,
}

pub struct AvailabilityScope<'a> {
    pub session: &'a ConnectedSessionId,
    pub chat: &'a ChatId,
    pub permissions: &'a EffectivePermissions,
}

pub struct ValidationRequest<'a> {
    pub tool: &'a str,
    pub arguments: &'a Value,
    pub scope: &'a AvailabilityScope<'a>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SearchMatching {
    Substring,
    AllTerms,
    Pattern,
    Concept,
}

impl SearchMatching {
    pub fn is_literal(self) -> bool {
        matches!(self, Self::Substring | Self::AllTerms)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchRequest {
    pub scope: String,
    pub query: String,
    pub matching: SearchMatching,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ValidatedInput {
    pub canonical: Value,
    pub canonical_key: String,
    pub target: Option<String>,
    pub label: Option<String>,
    pub search: Option<SearchRequest>,
}

impl ValidatedInput {
    pub fn new(canonical: Value) -> Self {
        let canonical_key = canonical_key(&canonical);
        Self {
            canonical,
            canonical_key,
            target: None,
            label: None,
            search: None,
        }
    }

    pub fn with_label(self, label: impl Into<String>) -> Self {
        Self {
            label: Some(label.into()),
            ..self
        }
    }

    pub fn with_target(self, target: impl Into<String>) -> Self {
        Self {
            target: Some(target.into()),
            ..self
        }
    }

    pub fn with_search(self, search: SearchRequest) -> Self {
        Self {
            search: Some(search),
            ..self
        }
    }
}

pub fn canonical_key(value: &Value) -> String {
    sorted_json(value).to_string()
}

fn sorted_json(value: &Value) -> Value {
    match value {
        Value::Object(object) => {
            let sorted: std::collections::BTreeMap<&String, Value> = object
                .iter()
                .map(|(key, nested)| (key, sorted_json(nested)))
                .collect();
            serde_json::to_value(sorted).unwrap_or(Value::Null)
        }
        Value::Array(items) => Value::Array(items.iter().map(sorted_json).collect()),
        other => other.clone(),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemainingBudget {
    pub max_result_bytes: usize,
}

pub struct ToolInvocation {
    pub identity: CallIdentity,
    pub tool: String,
    pub kind: ToolKind,
    pub input: ValidatedInput,
    pub permissions: PermissionSnapshot,
    pub access: AccessWatch,
    pub cancellation: CancellationToken,
    pub budget: RemainingBudget,
    pub events: ToolEventPublisher,
    pub results: ChatResults,
    pub approvals: ApprovalDesk,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ToolStatus {
    Completed,
    Failed,
    Denied,
    Rejected,
    Cancelled,
    TimedOut,
    Invalidated,
    Unavailable,
}

impl ToolStatus {
    pub fn forbids_retry(self) -> bool {
        matches!(self, Self::Denied | Self::Rejected | Self::Cancelled)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolText {
    pub text: String,
    pub completeness: Completeness,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ToolPayload {
    Empty,
    Text(ToolText),
    Recorded(RecordedResult),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolOutcome {
    pub status: ToolStatus,
    pub payload: ToolPayload,
    pub message: Option<String>,
    pub result_count: Option<usize>,
    pub row_count: Option<RowCount>,
    pub evidence: Vec<String>,
}

impl ToolOutcome {
    pub fn completed_text(text: impl Into<String>) -> Self {
        Self::with_payload(
            ToolStatus::Completed,
            ToolPayload::Text(ToolText {
                text: text.into(),
                completeness: Completeness::Complete,
            }),
        )
    }

    pub fn completed(payload: ToolPayload) -> Self {
        Self::with_payload(ToolStatus::Completed, payload)
    }

    pub fn ended(status: ToolStatus, message: impl Into<String>) -> Self {
        Self {
            message: Some(message.into()),
            ..Self::with_payload(status, ToolPayload::Empty)
        }
    }

    fn with_payload(status: ToolStatus, payload: ToolPayload) -> Self {
        Self {
            status,
            payload,
            message: None,
            result_count: None,
            row_count: None,
            evidence: Vec::new(),
        }
    }

    pub fn counted(self, result_count: usize) -> Self {
        Self {
            result_count: Some(result_count),
            ..self
        }
    }

    pub fn with_row_count(self, row_count: RowCount) -> Self {
        Self {
            row_count: Some(row_count),
            ..self
        }
    }

    pub fn evidenced(self, evidence: Vec<String>) -> Self {
        Self { evidence, ..self }
    }
}

pub trait CapabilityProvider: Send + Sync {
    fn origin(&self) -> ProviderOrigin;

    fn tools(&self, scope: &AvailabilityScope<'_>) -> Vec<ToolSpec>;

    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String>;

    fn execute(&self, invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome>;

    fn forget_chat(&self, _key: &ChatKey) {}

    fn forget_session(&self, _session: &ConnectedSessionId) {}
}
