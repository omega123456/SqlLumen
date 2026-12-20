mod grouping;
mod pages;
mod query;
mod requests;
mod search;
mod specs;

use std::io;
use std::path::PathBuf;
use std::sync::Arc;

use futures::future::BoxFuture;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::storage::{ChatStore, EntryAccess, StoredEntry};
use super::{Completeness, INSPECTION_LIMIT_BYTES, ResultFormat, ResultReference, ResultSource};
use crate::ai::tools::contracts::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, ToolInvocation, ToolOutcome,
    ToolPayload, ToolSpec, ToolStatus, ToolText, ValidatedInput, ValidationRequest,
};
use requests::parse_request;

pub use grouping::{MAX_GROUP_KEY_BYTES, MAX_GROUPS};
pub use pages::{
    ByteRange, ByteWindow, LineRange, MAX_RANGES, chunk_count, metadata, read_byte_window,
    read_bytes, read_chunk, read_lines,
};
pub use query::{Condition, ConditionOp, QueryPage, RecordQuery, query_records};
pub use search::{SearchMode, SearchQuery, search, search_from};
pub use specs::inspection_tool_specs;

pub const RESULT_METADATA_TOOL: &str = "result_metadata";
pub const RESULT_SEARCH_TOOL: &str = "result_search";
pub const RESULT_READ_LINES_TOOL: &str = "result_read_lines";
pub const RESULT_READ_BYTES_TOOL: &str = "result_read_bytes";
pub const RESULT_READ_CHUNK_TOOL: &str = "result_read_chunk";
pub const RESULT_QUERY_TOOL: &str = "result_query";

pub const DEFAULT_MAX_MATCHES: usize = 10;
pub const MAX_MATCHES: usize = 50;
pub const MAX_CONTEXT_LINES: usize = 3;
pub const MAX_QUERY_CHARS: usize = 200;
const READ_FAILED_MESSAGE: &str =
    "The stored result could not be read. Report the missing evidence.";

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum InspectError {
    UnknownReference,
    Unavailable,
    BudgetTooSmall,
    InvalidRange(String),
}

impl InspectError {
    fn outcome(&self) -> ToolOutcome {
        let message = match self {
            Self::UnknownReference => "Use a result reference from this chat.",
            Self::Unavailable => {
                return ToolOutcome::ended(
                    ToolStatus::Unavailable,
                    "Stored result unavailable. Report the missing evidence without repeating the original call.",
                );
            }
            Self::BudgetTooSmall => {
                "The inspection budget cannot fit a useful result. Report the limitation."
            }
            Self::InvalidRange(message) => message,
        };
        ToolOutcome::ended(ToolStatus::Failed, message)
    }
}

fn read_error(error: io::Error) -> InspectError {
    if error.kind() == io::ErrorKind::NotFound {
        return InspectError::Unavailable;
    }
    tracing::warn!(error = %error.kind(), "failed to read a stored assistant result");
    InspectError::InvalidRange(READ_FAILED_MESSAGE.to_string())
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultMetadata {
    pub reference: ResultReference,
    pub source: ResultSource,
    pub retained_bytes: u64,
    pub observed_bytes: Option<u64>,
    pub completeness: Completeness,
    pub truncated: bool,
    pub line_count: u64,
    pub format: ResultFormat,
    pub chunk_bytes: usize,
    pub chunk_count: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    pub reference: ResultReference,
    pub text: String,
    pub result_count: usize,
    pub evidence: Vec<String>,
    pub completeness: Completeness,
}

pub struct InspectTarget<'a> {
    pub store: &'a ChatStore,
    pub reference: &'a ResultReference,
    pub max_bytes: usize,
}

struct OpenedEntry {
    entry: StoredEntry,
    path: PathBuf,
}

impl InspectTarget<'_> {
    fn open(&self) -> Result<OpenedEntry, InspectError> {
        match self.store.access(self.reference) {
            EntryAccess::Ready { entry, path } => Ok(OpenedEntry { entry, path }),
            EntryAccess::Unknown => Err(InspectError::UnknownReference),
            EntryAccess::Unavailable => Err(InspectError::Unavailable),
        }
    }

    fn limit(&self) -> usize {
        self.max_bytes.min(INSPECTION_LIMIT_BYTES)
    }

    fn bounded(&self, inspection: Inspection) -> Result<Inspection, InspectError> {
        if inspection.text.len() > self.limit() {
            return Err(InspectError::BudgetTooSmall);
        }
        Ok(inspection)
    }
}

fn evidence_id(start: usize, visible: &str) -> String {
    let digest = hex::encode(Sha256::digest(visible.as_bytes()));
    format!("stored:{start}:{digest}")
}

fn source_note(entry: &StoredEntry) -> &'static str {
    if entry.truncated {
        return "; source truncated";
    }
    match entry.completeness {
        Completeness::Complete => "",
        Completeness::Incomplete => "; source incomplete",
        Completeness::Unknown => "; source completeness unknown",
    }
}

pub struct ResultInspectionProvider;

impl CapabilityProvider for ResultInspectionProvider {
    fn origin(&self) -> ProviderOrigin {
        ProviderOrigin::BuiltIn
    }

    fn tools(&self, _scope: &AvailabilityScope<'_>) -> Vec<ToolSpec> {
        inspection_tool_specs()
    }

    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        parse_request(request.tool, request.arguments)?.canonical()
    }

    fn execute(&self, invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome> {
        Box::pin(execute_inspection(invocation))
    }
}

async fn execute_inspection(invocation: ToolInvocation) -> ToolOutcome {
    let request = match parse_request(&invocation.tool, &invocation.input.canonical) {
        Ok(request) => request,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let reference = match request.reference() {
        Ok(reference) => reference,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let Some(store) = invocation.results.store().map(Arc::clone) else {
        return InspectError::Unavailable.outcome();
    };
    let max_bytes = invocation.budget.max_result_bytes;
    let joined = tokio::task::spawn_blocking(move || {
        request.run(&InspectTarget {
            store: &store,
            reference: &reference,
            max_bytes,
        })
    })
    .await;
    match joined {
        Ok(Ok(inspection)) => ToolOutcome::completed(ToolPayload::Text(ToolText {
            text: inspection.text,
            completeness: inspection.completeness,
        }))
        .counted(inspection.result_count)
        .evidenced(inspection.evidence),
        Ok(Err(error)) => error.outcome(),
        Err(error) => {
            tracing::warn!(error = %error, "result inspection task failed");
            ToolOutcome::ended(ToolStatus::Failed, READ_FAILED_MESSAGE)
        }
    }
}
