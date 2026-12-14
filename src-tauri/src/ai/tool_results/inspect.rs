mod pages;
mod search;

use std::io;
use std::path::PathBuf;
use std::sync::Arc;

use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use super::storage::{ChatStore, EntryAccess, StoredEntry};
use super::{Completeness, INSPECTION_LIMIT_BYTES, ResultReference, ResultSource};
use crate::ai::provider::ToolDefinition;
use crate::ai::tools::contracts::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, SearchMatching, SearchRequest,
    ToolInvocation, ToolKind, ToolOutcome, ToolPayload, ToolSpec, ToolStatus, ToolText,
    ValidatedInput, ValidationRequest,
};

pub use pages::{
    ByteRange, ByteWindow, LineRange, chunk_count, metadata, read_byte_window, read_bytes,
    read_chunk, read_lines,
};
pub use search::{SearchQuery, search, search_from};

pub const RESULT_METADATA_TOOL: &str = "result_metadata";
pub const RESULT_SEARCH_TOOL: &str = "result_search";
pub const RESULT_READ_LINES_TOOL: &str = "result_read_lines";
pub const RESULT_READ_BYTES_TOOL: &str = "result_read_bytes";
pub const RESULT_READ_CHUNK_TOOL: &str = "result_read_chunk";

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

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ReferenceArguments {
    reference: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct SearchArguments {
    reference: String,
    query: String,
    #[serde(default = "default_matches")]
    max_matches: usize,
    #[serde(default)]
    context_lines: usize,
    #[serde(default)]
    start_byte: usize,
}

fn default_matches() -> usize {
    DEFAULT_MAX_MATCHES
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct LineArguments {
    reference: String,
    start_line: u64,
    end_line: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ByteArguments {
    reference: String,
    start_byte: u64,
    end_byte: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ChunkArguments {
    reference: String,
    chunk: u64,
}

#[derive(Serialize)]
#[serde(untagged)]
enum InspectRequest {
    Metadata(ReferenceArguments),
    Search(SearchArguments),
    Lines(LineArguments),
    Bytes(ByteArguments),
    Chunk(ChunkArguments),
}

impl InspectRequest {
    fn reference(&self) -> Result<ResultReference, String> {
        let token = match self {
            Self::Metadata(arguments) => &arguments.reference,
            Self::Search(arguments) => &arguments.reference,
            Self::Lines(arguments) => &arguments.reference,
            Self::Bytes(arguments) => &arguments.reference,
            Self::Chunk(arguments) => &arguments.reference,
        };
        ResultReference::parse(token)
            .ok_or_else(|| "The reference must be a res_… token from this chat.".to_string())
    }

    fn canonical(&self) -> Result<ValidatedInput, String> {
        let reference = self.reference()?;
        let mut canonical = json!(self);
        canonical["reference"] = json!(reference.as_str());
        let input = ValidatedInput::new(canonical).with_target(reference.as_str());
        let Self::Search(arguments) = self else {
            return Ok(input);
        };
        let scope = format!("{}:{}", reference.as_str(), arguments.start_byte);
        Ok(input.with_search(SearchRequest {
            scope,
            query: arguments.query.clone(),
            matching: SearchMatching::Substring,
        }))
    }

    fn run(&self, target: &InspectTarget<'_>) -> Result<Inspection, InspectError> {
        match self {
            Self::Metadata(_) => pages::metadata_inspection(target),
            Self::Search(arguments) => {
                let query = SearchQuery {
                    query: &arguments.query,
                    max_matches: arguments.max_matches,
                    context_lines: arguments.context_lines,
                };
                search_from(target, &query, arguments.start_byte)
            }
            Self::Lines(arguments) => read_lines(
                target,
                LineRange {
                    start_line: arguments.start_line,
                    end_line: arguments.end_line,
                },
            ),
            Self::Bytes(arguments) => read_bytes(
                target,
                ByteRange {
                    start_byte: arguments.start_byte,
                    end_byte: arguments.end_byte,
                },
            ),
            Self::Chunk(arguments) => read_chunk(target, arguments.chunk),
        }
    }
}

fn decode<Arguments: serde::de::DeserializeOwned>(arguments: &Value) -> Result<Arguments, String> {
    serde_json::from_value(arguments.clone()).map_err(|error| format!("Invalid arguments: {error}"))
}

fn parse_search(arguments: &Value) -> Result<InspectRequest, String> {
    let mut decoded: SearchArguments = decode(arguments)?;
    decoded.query = decoded.query.trim().to_string();
    search::validate_query(&decoded.query)?;
    decoded.max_matches = decoded.max_matches.clamp(1, MAX_MATCHES);
    decoded.context_lines = decoded.context_lines.min(MAX_CONTEXT_LINES);
    Ok(InspectRequest::Search(decoded))
}

type RequestParser = fn(&Value) -> Result<InspectRequest, String>;
const REQUEST_PARSERS: [(&str, RequestParser); 5] = [
    (RESULT_METADATA_TOOL, |input| {
        decode(input).map(InspectRequest::Metadata)
    }),
    (RESULT_SEARCH_TOOL, parse_search),
    (RESULT_READ_LINES_TOOL, |input| {
        decode(input).map(InspectRequest::Lines)
    }),
    (RESULT_READ_BYTES_TOOL, |input| {
        decode(input).map(InspectRequest::Bytes)
    }),
    (RESULT_READ_CHUNK_TOOL, |input| {
        decode(input).map(InspectRequest::Chunk)
    }),
];

fn parse_request(tool: &str, arguments: &Value) -> Result<InspectRequest, String> {
    let parser = REQUEST_PARSERS
        .iter()
        .find(|(name, _)| *name == tool)
        .map(|(_, parser)| *parser)
        .ok_or_else(|| format!("Unknown result tool {tool}"))?;
    parser(arguments)
}

fn reference_property() -> Value {
    json!({ "type": "string", "description": "A res_… reference returned earlier in this chat." })
}

fn object_schema(properties: Value, required: &[&str]) -> Value {
    json!({"type": "object", "properties": properties, "required": required, "additionalProperties": false})
}

pub fn inspection_tool_specs() -> Vec<ToolSpec> {
    let definitions = [
        ToolDefinition {
            name: RESULT_METADATA_TOOL.to_string(),
            description: "Check a stored reference's retained size, completeness, line and chunk totals. Use these bounds for a range read.".to_string(),
            parameters: object_schema(json!({"reference": reference_property()}), &["reference"]),
        },
        ToolDefinition {
            name: RESULT_SEARCH_TOOL.to_string(),
            description: "Find non-overlapping, case-insensitive literal matches in a stored reference. Up to 50 excerpts or 8 KiB. For more, keep the query and reference and set start_byte to the next offset.".to_string(),
            parameters: object_schema(json!({
                "reference": reference_property(),
                "query": {"type":"string", "minLength":1, "maxLength":MAX_QUERY_CHARS, "description":"Exact text in order. Outer spaces are trimmed."},
                "max_matches": {"type":"integer", "minimum":1, "maximum":MAX_MATCHES, "default":DEFAULT_MAX_MATCHES},
                "context_lines": {"type":"integer", "minimum":0, "maximum":MAX_CONTEXT_LINES, "description":"Nearby lines on each side, as space permits."},
                "start_byte": {"type":"integer", "minimum":0, "description":"First eligible match offset, starting at 0."}
            }), &["reference", "query"]),
        },
        ToolDefinition {
            name: RESULT_READ_LINES_TOOL.to_string(),
            description: "Read a stored reference by inclusive line numbers starting at 1. At most 8 KiB. Continue a partial line with result_read_bytes at the returned offsets.".to_string(),
            parameters: object_schema(json!({
                "reference": reference_property(), "start_line": {"type":"integer", "minimum":1}, "end_line": {"type":"integer", "minimum":1}
            }), &["reference", "start_line", "end_line"]),
        },
        ToolDefinition {
            name: RESULT_READ_BYTES_TOOL.to_string(),
            description: "Read whole UTF-8 characters from a stored reference, at most 8 KiB. Use zero-based byte offsets, start inclusive and end exclusive. Continue with the returned start_byte.".to_string(),
            parameters: object_schema(json!({
                "reference": reference_property(), "start_byte": {"type":"integer", "minimum":0}, "end_byte": {"type":"integer", "minimum":1}
            }), &["reference", "start_byte", "end_byte"]),
        },
        ToolDefinition {
            name: RESULT_READ_CHUNK_TOOL.to_string(),
            description: "Read a stored reference by chunk number starting at 0, at most 8 KiB. Finish any partial chunk with result_read_bytes before the next chunk.".to_string(),
            parameters: object_schema(json!({
                "reference": reference_property(), "chunk": {"type":"integer", "minimum":0}
            }), &["reference", "chunk"]),
        },
    ];
    definitions
        .into_iter()
        .map(|definition| ToolSpec {
            definition,
            kind: ToolKind::ResultInspection,
        })
        .collect()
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
