use serde::Serialize;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;

use super::{
    ConversationItem, ModelProvider, ProviderErrorKind, ProviderRound, RoundDelta, RoundOutput,
    RoundRequest, RoundThinking, ToolChoice, ToolDefinition,
};

pub const CAPABILITY_PROBE_TOOL: &str = "sqllumen_capability_probe";
const PROBE_TOKEN: &str = "ready";
const PROBE_MAX_OUTPUT_TOKENS: u32 = 4_096;
const PROBE_SYSTEM_PROMPT: &str = include_str!("../../../prompts/capability-probe-v1.md");
const PROBE_USER_PROMPT: &str = "Run the capability check now.";
const TEXT_ONLY_REASON: &str = "The model answered in text instead of returning a native tool call. SqlLumen requires a model with native tool calling.";
const OUTPUT_LIMIT_REASON: &str =
    "The model reached its output limit before it finished the capability check.";
const WRONG_CALL_REASON: &str =
    "The model returned a native tool call that did not match the capability check.";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum NativeToolSupport {
    Supported,
    Unsupported { reason: String },
    Inconclusive { reason: String },
    Cancelled,
}

impl NativeToolSupport {
    pub fn setup_error(&self) -> Option<String> {
        match self {
            Self::Supported | Self::Cancelled => None,
            Self::Unsupported { reason } => Some(format!(
                "The selected model cannot be used by the assistant: {reason}"
            )),
            Self::Inconclusive { reason } => Some(format!(
                "SqlLumen could not confirm that the selected model supports native tool calling: {reason}"
            )),
        }
    }
}

pub fn capability_probe_definition() -> ToolDefinition {
    ToolDefinition {
        name: CAPABILITY_PROBE_TOOL.to_string(),
        description:
            "Check native calls once with token set to \"ready\". This test has no side effects."
                .into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "token": { "type": "string", "enum": [PROBE_TOKEN] }
            },
            "required": ["token"],
            "additionalProperties": false
        }),
    }
}

pub fn capability_probe_request() -> RoundRequest {
    RoundRequest {
        conversation: vec![
            ConversationItem::System {
                text: PROBE_SYSTEM_PROMPT.trim().to_string(),
            },
            ConversationItem::User {
                text: PROBE_USER_PROMPT.to_string(),
            },
        ],
        tools: vec![capability_probe_definition()],
        tool_choice: ToolChoice::Auto,
        thinking: RoundThinking::Off,
        max_output_tokens: PROBE_MAX_OUTPUT_TOKENS,
    }
}

pub async fn probe_native_tool_support(
    provider: &dyn ModelProvider,
    cancellation: &CancellationToken,
) -> NativeToolSupport {
    let request = capability_probe_request();
    let mut ignore_delta = |_delta: RoundDelta<'_>| {};
    let round = ProviderRound {
        request: &request,
        cancellation,
        on_delta: &mut ignore_delta,
    };
    match provider.stream_round(round).await {
        Ok(output) => support_from_output(&output),
        Err(error) => support_from_error_kind(error.kind, error.detail),
    }
}

fn support_from_output(output: &RoundOutput) -> NativeToolSupport {
    if output.reached_output_limit {
        return NativeToolSupport::Inconclusive {
            reason: OUTPUT_LIMIT_REASON.to_string(),
        };
    }
    if output.tool_calls.is_empty() {
        return NativeToolSupport::Unsupported {
            reason: TEXT_ONLY_REASON.to_string(),
        };
    }
    let expected_arguments: Value = json!({ "token": PROBE_TOKEN });
    let answered_probe = matches!(output.tool_calls.as_slice(), [call]
        if call.name == CAPABILITY_PROBE_TOOL && call.arguments == expected_arguments);
    if answered_probe {
        return NativeToolSupport::Supported;
    }
    NativeToolSupport::Unsupported {
        reason: WRONG_CALL_REASON.to_string(),
    }
}

fn support_from_error_kind(kind: ProviderErrorKind, detail: String) -> NativeToolSupport {
    match kind {
        ProviderErrorKind::Cancelled => NativeToolSupport::Cancelled,
        ProviderErrorKind::ToolsUnsupported | ProviderErrorKind::MalformedToolCall => {
            NativeToolSupport::Unsupported { reason: detail }
        }
        _ => NativeToolSupport::Inconclusive { reason: detail },
    }
}
