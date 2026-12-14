mod capabilities;
mod chat;
mod reasoning;
mod responses;
mod streaming;

use std::sync::LazyLock;

use serde_json::{Value, json};
use sqllumen_lib::ai::provider::{
    ConversationItem, HttpModelProviderFactory, ModelProviderFactory, ModelSettings, ProviderError,
    ProviderRound, RoundDelta, RoundOutput, RoundRequest, ToolChoice, ToolDefinition,
};
use tokio_util::sync::CancellationToken;
use wiremock::MockServer;

use crate::common::ai_fixtures::TEST_MODEL;

pub static PROVIDER_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/provider.json"))
        .expect("provider fixture is valid JSON")
});

const TEST_TEMPERATURE: f64 = 0.0;
const TEST_MAX_OUTPUT_TOKENS: u32 = 512;
const TEST_CONTEXT_WINDOW: usize = 32_768;
const SYSTEM_TEXT: &str = "You are helpful.";
const QUESTION_TEXT: &str = "Where is shipment status stored?";

pub fn fixture(key: &str) -> Value {
    PROVIDER_FIXTURE[key].clone()
}

pub struct Transport {
    pub prefer_responses_api: bool,
    pub enable_reasoning: bool,
}

pub const CHAT_TRANSPORT: Transport = Transport {
    prefer_responses_api: false,
    enable_reasoning: false,
};

pub const RESPONSES_TRANSPORT: Transport = Transport {
    prefer_responses_api: true,
    enable_reasoning: true,
};

pub fn http_settings(server: &MockServer, transport: Transport) -> ModelSettings {
    ModelSettings {
        endpoint: server.uri(),
        model: TEST_MODEL.to_string(),
        prefer_responses_api: transport.prefer_responses_api,
        enable_reasoning: transport.enable_reasoning,
        temperature: TEST_TEMPERATURE,
        max_output_tokens: TEST_MAX_OUTPUT_TOKENS,
        context_window_tokens: TEST_CONTEXT_WINDOW,
    }
}

pub fn search_tool() -> ToolDefinition {
    ToolDefinition {
        name: "schema_search".to_string(),
        description: "Search schema".to_string(),
        parameters: json!({ "type": "object", "properties": { "query": { "type": "string" } } }),
    }
}

pub fn question_request() -> RoundRequest {
    RoundRequest {
        conversation: vec![
            ConversationItem::System {
                text: SYSTEM_TEXT.to_string(),
            },
            ConversationItem::User {
                text: QUESTION_TEXT.to_string(),
            },
        ],
        tools: vec![search_tool()],
        tool_choice: ToolChoice::Auto,
        max_output_tokens: TEST_MAX_OUTPUT_TOKENS,
    }
}

pub struct RoundRun {
    pub result: Result<RoundOutput, ProviderError>,
    pub text_deltas: Vec<String>,
    pub thinking_deltas: Vec<String>,
}

pub struct RoundCall<'a> {
    pub settings: ModelSettings,
    pub request: &'a RoundRequest,
    pub cancellation: CancellationToken,
}

pub async fn run_round(call: RoundCall<'_>) -> RoundRun {
    let provider = HttpModelProviderFactory::new()
        .expect("factory builds")
        .create(&call.settings);
    let mut text_deltas = Vec::new();
    let mut thinking_deltas = Vec::new();
    let mut record_delta = |delta: RoundDelta<'_>| match delta {
        RoundDelta::Text(text) => text_deltas.push(text.to_string()),
        RoundDelta::Thinking(text) => thinking_deltas.push(text.to_string()),
    };
    let result = provider
        .stream_round(ProviderRound {
            request: call.request,
            cancellation: &call.cancellation,
            on_delta: &mut record_delta,
        })
        .await;
    RoundRun {
        result,
        text_deltas,
        thinking_deltas,
    }
}

pub async fn run_question(settings: ModelSettings) -> RoundRun {
    let request = question_request();
    run_round(RoundCall {
        settings,
        request: &request,
        cancellation: CancellationToken::new(),
    })
    .await
}

pub fn chat_sse(chunks: &Value) -> String {
    let lines: Vec<String> = chunks
        .as_array()
        .expect("chunks are an array")
        .iter()
        .map(|chunk| format!("data: {chunk}\n\n"))
        .collect();
    format!("{}data: [DONE]\n\n", lines.concat())
}

pub fn chat_sse_without_done(chunks: &Value) -> String {
    chunks
        .as_array()
        .expect("chunks are an array")
        .iter()
        .map(|chunk| format!("data: {chunk}\n\n"))
        .collect()
}

pub fn responses_sse(events: &Value) -> String {
    events
        .as_array()
        .expect("events are an array")
        .iter()
        .map(|event| {
            format!(
                "event: {}\ndata: {}\n\n",
                event["event"].as_str().unwrap_or_default(),
                event["data"]
            )
        })
        .collect()
}

pub fn output_json(output: &RoundOutput) -> Value {
    json!({
        "text": output.text,
        "toolCalls": output.tool_calls,
        "promptTokens": output.prompt_tokens,
    })
}

pub fn error_kind(error: &ProviderError) -> Value {
    serde_json::to_value(error.kind).expect("kind serializes")
}

pub async fn request_bodies(server: &MockServer) -> Vec<Value> {
    server
        .received_requests()
        .await
        .unwrap_or_default()
        .iter()
        .map(|request| serde_json::from_slice(&request.body).expect("request body is JSON"))
        .collect()
}

pub async fn request_paths(server: &MockServer) -> Vec<String> {
    server
        .received_requests()
        .await
        .unwrap_or_default()
        .iter()
        .map(|request| request.url.path().to_string())
        .collect()
}
