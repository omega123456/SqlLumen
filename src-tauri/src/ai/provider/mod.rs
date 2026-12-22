pub mod capabilities;
mod chat;
mod fallbacks;
pub mod reasoning;
pub mod thinking;

use std::sync::Arc;
use std::time::Duration;

use futures::StreamExt;
use futures::future::BoxFuture;
use serde::Serialize;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;

use self::fallbacks::RequestFallbacks;
pub use self::thinking::{ReasoningLevel, Thinking};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(330);
const ERROR_BODY_PREVIEW_CHARS: usize = 512;
const ERROR_BODY_READ_LIMIT_BYTES: usize = 64 * 1024;
pub const MAX_TOOL_ARGUMENT_BYTES: usize = 64 * 1024;
const MAX_TOOL_NAME_CHARS: usize = 64;

const CONTEXT_EXCEEDED_MARKERS: [&str; 7] = [
    "context length",
    "context_length_exceeded",
    "maximum context",
    "context window",
    "n_ctx",
    "too many tokens",
    "exceeds the context",
];
const TOOLS_UNSUPPORTED_MARKERS: [&str; 4] =
    ["tool", "function call", "function_call", "functions"];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolDefinition {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

impl ToolDefinition {
    pub fn chat_json(&self) -> Value {
        json!({
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": self.parameters,
            }
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeToolCall {
    pub id: String,
    pub name: String,
    pub arguments: Value,
}

impl NativeToolCall {
    pub fn arguments_text(&self) -> String {
        self.arguments.to_string()
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ConversationItem {
    System {
        text: String,
    },
    User {
        text: String,
    },
    Assistant {
        text: Option<String>,
        tool_calls: Vec<NativeToolCall>,
    },
    ToolResult {
        call_id: String,
        content: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoundDelta<'a> {
    Text(&'a str),
    Thinking(&'a str),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ToolChoice {
    Auto,
    None,
}

impl ToolChoice {
    pub fn wire_value(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::None => "none",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoundThinking {
    AsConfigured,
    Off,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RoundRequest {
    pub conversation: Vec<ConversationItem>,
    pub tools: Vec<ToolDefinition>,
    pub tool_choice: ToolChoice,
    pub thinking: RoundThinking,
    pub max_output_tokens: u32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RoundOutput {
    pub text: String,
    pub thinking: String,
    pub tool_calls: Vec<NativeToolCall>,
    pub prompt_tokens: Option<usize>,
    pub reached_output_limit: bool,
}

pub type DeltaCallback<'a> = &'a mut (dyn FnMut(RoundDelta<'_>) + Send);

pub struct ProviderRound<'a> {
    pub request: &'a RoundRequest,
    pub cancellation: &'a CancellationToken,
    pub on_delta: DeltaCallback<'a>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ProviderErrorKind {
    Unreachable,
    Authentication,
    RateLimited,
    Server,
    InvalidResponse,
    MalformedToolCall,
    ToolsUnsupported,
    ContextExceeded,
    Cancelled,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProviderError {
    pub kind: ProviderErrorKind,
    pub detail: String,
}

impl ProviderError {
    pub fn new(kind: ProviderErrorKind, detail: impl Into<String>) -> Self {
        Self {
            kind,
            detail: detail.into(),
        }
    }

    pub fn cancelled() -> Self {
        Self::new(ProviderErrorKind::Cancelled, "The request was cancelled")
    }

    pub fn malformed_tool_call(detail: impl Into<String>) -> Self {
        Self::new(ProviderErrorKind::MalformedToolCall, detail)
    }

    pub fn invalid_response(detail: impl Into<String>) -> Self {
        Self::new(ProviderErrorKind::InvalidResponse, detail)
    }
}

pub trait ModelProvider: Send + Sync {
    fn stream_round<'a>(
        &'a self,
        round: ProviderRound<'a>,
    ) -> BoxFuture<'a, Result<RoundOutput, ProviderError>>;
}

#[derive(Clone, Debug, PartialEq)]
pub struct ModelSettings {
    pub endpoint: String,
    pub model: String,
    pub thinking: Thinking,
    pub reasoning_budget_override: Option<usize>,
    pub temperature: f64,
    pub context_window_tokens: usize,
}

impl ModelSettings {
    pub fn capability_key(&self) -> String {
        format!("{}\n{}", self.endpoint.trim(), self.model.trim())
    }

    pub fn with_reasoning_override(&self, override_level: Option<ReasoningLevel>) -> Self {
        let Some(level) = override_level else {
            return self.clone();
        };
        let mut updated = self.clone();
        updated.thinking = Thinking::from_level(level, self.reasoning_budget_override);
        updated
    }
}

pub trait ModelProviderFactory: Send + Sync {
    fn create(&self, settings: &ModelSettings) -> Arc<dyn ModelProvider>;
}

#[derive(Clone)]
pub struct HttpModelProviderFactory {
    client: reqwest::Client,
}

impl HttpModelProviderFactory {
    pub fn new() -> Result<Self, String> {
        let client = crate::http_client_builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .build()
            .map_err(|error| format!("Failed to create HTTP client: {error}"))?;
        Ok(Self { client })
    }
}

impl ModelProviderFactory for HttpModelProviderFactory {
    fn create(&self, settings: &ModelSettings) -> Arc<dyn ModelProvider> {
        Arc::new(HttpModelProvider {
            client: self.client.clone(),
            settings: settings.clone(),
            fallbacks: RequestFallbacks::default(),
        })
    }
}

pub struct HttpModelProvider {
    client: reqwest::Client,
    settings: ModelSettings,
    fallbacks: RequestFallbacks,
}

struct HttpRound<'a> {
    pub client: &'a reqwest::Client,
    pub settings: &'a ModelSettings,
    pub fallbacks: &'a RequestFallbacks,
    pub request: &'a RoundRequest,
    pub cancellation: &'a CancellationToken,
}

impl HttpRound<'_> {
    fn thinking(&self) -> Thinking {
        match self.request.thinking {
            RoundThinking::AsConfigured => self.settings.thinking,
            RoundThinking::Off => Thinking::OFF,
        }
    }

    fn sent_tools(&self) -> bool {
        !self.request.tools.is_empty()
    }
}

impl ModelProvider for HttpModelProvider {
    fn stream_round<'a>(
        &'a self,
        round: ProviderRound<'a>,
    ) -> BoxFuture<'a, Result<RoundOutput, ProviderError>> {
        Box::pin(async move {
            let http_round = HttpRound {
                client: &self.client,
                settings: &self.settings,
                fallbacks: &self.fallbacks,
                request: round.request,
                cancellation: round.cancellation,
            };
            stream_with_preferred_transport(http_round, round.on_delta).await
        })
    }
}

async fn stream_with_preferred_transport(
    round: HttpRound<'_>,
    on_delta: DeltaCallback<'_>,
) -> Result<RoundOutput, ProviderError> {
    chat::stream_round(&round, on_delta).await
}

async fn send_json(
    round: &HttpRound<'_>,
    url: &str,
    body: &Value,
) -> Result<reqwest::Response, ProviderError> {
    let sending = round.client.post(url).json(body).send();
    tokio::select! {
        biased;
        () = round.cancellation.cancelled() => Err(ProviderError::cancelled()),
        result = sending => result.map_err(|error| {
            ProviderError::new(ProviderErrorKind::Unreachable, format!("HTTP request failed: {error}"))
        }),
    }
}

pub(crate) fn json_parse_error(error: serde_json::Error) -> ProviderError {
    ProviderError::invalid_response(format!("Failed to parse SSE JSON: {error}"))
}

pub(crate) async fn read_error_body(response: reqwest::Response) -> String {
    let mut body_bytes: Vec<u8> = Vec::new();
    let mut byte_stream = response.bytes_stream();
    while let Some(Ok(chunk)) = byte_stream.next().await {
        let remaining = ERROR_BODY_READ_LIMIT_BYTES.saturating_sub(body_bytes.len());
        let kept = chunk.len().min(remaining);
        body_bytes.extend_from_slice(&chunk[..kept]);
        if body_bytes.len() >= ERROR_BODY_READ_LIMIT_BYTES {
            break;
        }
    }
    String::from_utf8_lossy(&body_bytes)
        .chars()
        .take(ERROR_BODY_PREVIEW_CHARS)
        .collect()
}

pub struct HttpFailure<'a> {
    pub status: reqwest::StatusCode,
    pub body: &'a str,
    pub sent_tools: bool,
}

pub fn classify_http_failure(failure: &HttpFailure<'_>) -> ProviderError {
    let detail = format!("HTTP {}: {}", failure.status, failure.body);
    let kind = http_failure_kind(failure);
    ProviderError::new(kind, detail)
}

pub(crate) fn is_context_exceeded_body(body: &str) -> bool {
    let lowered = body.to_ascii_lowercase();
    CONTEXT_EXCEEDED_MARKERS
        .iter()
        .any(|marker| lowered.contains(marker))
}

fn http_failure_kind(failure: &HttpFailure<'_>) -> ProviderErrorKind {
    let status = failure.status;
    let is_authentication_failure =
        status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN;
    if is_authentication_failure {
        return ProviderErrorKind::Authentication;
    }
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return ProviderErrorKind::RateLimited;
    }
    if status.is_server_error() {
        return ProviderErrorKind::Server;
    }
    marked_failure_kind(failure.body, failure.sent_tools)
        .unwrap_or(ProviderErrorKind::InvalidResponse)
}

fn marked_failure_kind(body: &str, sent_tools: bool) -> Option<ProviderErrorKind> {
    if is_context_exceeded_body(body) {
        return Some(ProviderErrorKind::ContextExceeded);
    }
    let lowered = body.to_ascii_lowercase();
    let mentions_tools = TOOLS_UNSUPPORTED_MARKERS
        .iter()
        .any(|marker| lowered.contains(marker));
    (sent_tools && mentions_tools).then_some(ProviderErrorKind::ToolsUnsupported)
}

pub(crate) fn classify_stream_error(error: &Value, sent_tools: bool) -> ProviderError {
    let kind =
        marked_failure_kind(&error.to_string(), sent_tools).unwrap_or(ProviderErrorKind::Server);
    let message: String = stream_error_message(error)
        .chars()
        .take(ERROR_BODY_PREVIEW_CHARS)
        .collect();
    ProviderError::new(kind, format!("The provider reported an error: {message}"))
}

fn stream_error_message(error: &Value) -> String {
    let message = error.as_str().or_else(|| error["message"].as_str());
    message.map_or_else(|| error.to_string(), str::to_string)
}

pub struct ToolCallDraft {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

pub fn finalize_tool_calls(
    drafts: Vec<ToolCallDraft>,
) -> Result<Vec<NativeToolCall>, ProviderError> {
    let mut calls: Vec<NativeToolCall> = Vec::with_capacity(drafts.len());
    for draft in drafts {
        let call = validate_tool_call(draft)?;
        let repeats_identity = calls.iter().any(|earlier| earlier.id == call.id);
        if repeats_identity {
            return Err(ProviderError::malformed_tool_call(format!(
                "The model returned two tool calls with the identity {}",
                call.id
            )));
        }
        calls.push(call);
    }
    Ok(calls)
}

fn validate_tool_call(draft: ToolCallDraft) -> Result<NativeToolCall, ProviderError> {
    let id = draft.id.trim().to_string();
    if id.is_empty() {
        return Err(ProviderError::malformed_tool_call(
            "The model returned a tool call without an identity",
        ));
    }
    let name = draft.name.trim().to_string();
    if !is_valid_tool_name(&name) {
        return Err(ProviderError::malformed_tool_call(
            "The model returned a tool call without a valid tool name",
        ));
    }
    let arguments = parse_tool_arguments(&draft.arguments)?;
    Ok(NativeToolCall {
        id,
        name,
        arguments,
    })
}

pub fn is_valid_tool_name(name: &str) -> bool {
    let has_valid_length = !name.is_empty() && name.chars().count() <= MAX_TOOL_NAME_CHARS;
    has_valid_length
        && name.chars().all(|character| {
            character.is_ascii_alphanumeric() || character == '_' || character == '-'
        })
}

fn parse_tool_arguments(arguments: &str) -> Result<Value, ProviderError> {
    if arguments.len() > MAX_TOOL_ARGUMENT_BYTES {
        return Err(ProviderError::malformed_tool_call(
            "The model returned tool arguments that are too large",
        ));
    }
    let trimmed = arguments.trim();
    if trimmed.is_empty() {
        return Ok(json!({}));
    }
    let parsed: Value = serde_json::from_str(trimmed).map_err(|_| {
        ProviderError::malformed_tool_call(
            "The model returned incomplete or invalid tool arguments",
        )
    })?;
    if !parsed.is_object() {
        return Err(ProviderError::malformed_tool_call(
            "The model returned tool arguments that are not a JSON object",
        ));
    }
    Ok(parsed)
}

const MAX_SSE_LINE_BYTES: usize = 4 * 1024 * 1024;
const MAX_STREAM_BYTES: usize = 32 * 1024 * 1024;
const SSE_DATA_PREFIX: &str = "data:";
const SSE_COMMENT_PREFIX: char = ':';
const LINE_FEED: u8 = b'\n';

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SseEvent {
    pub data: String,
}

#[derive(Default)]
pub struct SseLineReader {
    pending: Vec<u8>,
    total_bytes: usize,
}

impl SseLineReader {
    pub fn push(&mut self, bytes: &[u8]) -> Result<Vec<SseEvent>, ProviderError> {
        self.total_bytes += bytes.len();
        if self.total_bytes > MAX_STREAM_BYTES {
            return Err(ProviderError::invalid_response(
                "The model response exceeded the streaming size limit",
            ));
        }
        self.pending.extend_from_slice(bytes);
        let mut events = Vec::new();
        while let Some(line_end) = self.pending.iter().position(|byte| *byte == LINE_FEED) {
            let line: Vec<u8> = self.pending.drain(..=line_end).collect();
            events.extend(self.parse_line(&line[..line_end])?);
        }
        if self.pending.len() > MAX_SSE_LINE_BYTES {
            return Err(ProviderError::invalid_response(
                "The model response contained an oversized stream line",
            ));
        }
        Ok(events)
    }

    pub fn finish(&mut self) -> Result<Vec<SseEvent>, ProviderError> {
        let residual = std::mem::take(&mut self.pending);
        let parsed = self.parse_line(&residual)?;
        Ok(parsed.into_iter().collect())
    }

    fn parse_line(&mut self, line_bytes: &[u8]) -> Result<Option<SseEvent>, ProviderError> {
        let line = std::str::from_utf8(line_bytes).map_err(|_| {
            ProviderError::invalid_response("The model response was not valid UTF-8")
        })?;
        let trimmed = line.trim();
        let is_ignorable = trimmed.is_empty() || trimmed.starts_with(SSE_COMMENT_PREFIX);
        if is_ignorable {
            return Ok(None);
        }
        let Some(data) = trimmed.strip_prefix(SSE_DATA_PREFIX) else {
            return Ok(None);
        };
        Ok(Some(SseEvent {
            data: data.trim().to_string(),
        }))
    }
}

pub(crate) async fn next_stream_bytes<ByteStream, Chunk>(
    byte_stream: &mut ByteStream,
    cancellation: &CancellationToken,
) -> Result<Option<Chunk>, ProviderError>
where
    ByteStream: futures::Stream<Item = reqwest::Result<Chunk>> + Unpin,
{
    let next_item = tokio::select! {
        biased;
        () = cancellation.cancelled() => return Err(ProviderError::cancelled()),
        item = byte_stream.next() => item,
    };
    let Some(item) = next_item else {
        return Ok(None);
    };
    item.map(Some).map_err(|error| {
        ProviderError::new(
            ProviderErrorKind::Unreachable,
            format!("Stream read error: {error}"),
        )
    })
}
