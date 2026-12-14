use serde_json::{Map, Value, json};

const REASONING_ON_EFFORT: &str = "medium";
const REASONING_OFF_EFFORT: &str = "none";
const NO_THINK_DIRECTIVE: &str = "/no_think";
const USER_ROLE: &str = "user";
const REASONING_SUMMARY_MODE: &str = "auto";

const REJECTABLE_REQUEST_STATUSES: [reqwest::StatusCode; 3] = [
    reqwest::StatusCode::BAD_REQUEST,
    reqwest::StatusCode::UNPROCESSABLE_ENTITY,
    reqwest::StatusCode::UNSUPPORTED_MEDIA_TYPE,
];

const MISSING_ENDPOINT_STATUSES: [reqwest::StatusCode; 3] = [
    reqwest::StatusCode::NOT_FOUND,
    reqwest::StatusCode::METHOD_NOT_ALLOWED,
    reqwest::StatusCode::NOT_IMPLEMENTED,
];

const RESPONSES_INCOMPATIBILITY_MARKERS: [&str; 31] = [
    "previous_response_id",
    "max_output_tokens",
    "unknown parameter",
    "invalid type for 'input'",
    "invalid value for 'input'",
    "invalid type for 'role'",
    "invalid value for 'role'",
    "invalid_union",
    "developer",
    "instructions",
    "messages[0].role",
    "not supported",
    "unrecognized",
    "does not exist",
    "no such endpoint",
    "unknown field `input`",
    "unknown field \"input\"",
    "unknown field `stream`",
    "unknown field `max_output_tokens`",
    "unknown field \"max_output_tokens\"",
    "unknown field `reasoning`",
    "unknown field \"reasoning\"",
    "unknown field `summary`",
    "unknown field \"summary\"",
    "unknown field `effort`",
    "unknown field \"effort\"",
    "reasoning.effort",
    "reasoning.summary",
    "invalid value for 'reasoning'",
    "invalid value for 'reasoning.effort'",
    "invalid value for 'reasoning.summary'",
];

const REASONING_EFFORT_REJECTION_MARKERS: [&str; 8] = [
    "reasoning_effort",
    "unknown field `reasoning_effort`",
    "unknown field \"reasoning_effort\"",
    "unknown parameter: reasoning_effort",
    "unknown parameter 'reasoning_effort'",
    "unsupported parameter: reasoning_effort",
    "invalid value for 'reasoning_effort'",
    "reasoning effort",
];

pub fn reasoning_effort_level(enable_reasoning: bool) -> &'static str {
    if enable_reasoning {
        return REASONING_ON_EFFORT;
    }
    REASONING_OFF_EFFORT
}

pub fn responses_reasoning_config(enable_reasoning: bool) -> Value {
    let effort = reasoning_effort_level(enable_reasoning);
    if !enable_reasoning {
        return json!({ "effort": effort });
    }
    json!({ "effort": effort, "summary": REASONING_SUMMARY_MODE })
}

pub fn apply_chat_reasoning_fields(body: &mut Map<String, Value>, enable_reasoning: bool) {
    if enable_reasoning {
        body.insert(
            "reasoning_effort".to_string(),
            Value::String(REASONING_ON_EFFORT.to_string()),
        );
        return;
    }
    apply_reasoning_off_compatibility(body);
}

pub fn apply_reasoning_off_compatibility(body: &mut Map<String, Value>) {
    body.insert(
        "reasoning_effort".to_string(),
        Value::String(REASONING_OFF_EFFORT.to_string()),
    );
    body.insert("enable_thinking".to_string(), Value::Bool(false));
    body.insert(
        "chat_template_kwargs".to_string(),
        json!({ "enable_thinking": false }),
    );
    apply_no_think_to_json_messages(body);
}

pub fn append_no_think_directive(content: &str) -> String {
    let already_directed = content
        .split_whitespace()
        .any(|token| token == NO_THINK_DIRECTIVE);
    if already_directed {
        return content.to_string();
    }
    format!("{content}\n\n{NO_THINK_DIRECTIVE}")
}

pub fn apply_no_think_to_json_messages(body: &mut Map<String, Value>) {
    let Some(messages) = body.get_mut("messages").and_then(Value::as_array_mut) else {
        return;
    };
    let Some(message) = messages
        .iter_mut()
        .rev()
        .find(|message| is_user_message(message))
    else {
        return;
    };
    let Some(object) = message.as_object_mut() else {
        return;
    };
    let Some(content) = object.get("content").and_then(Value::as_str) else {
        return;
    };
    let updated = append_no_think_directive(content);
    object.insert("content".to_string(), Value::String(updated));
}

pub fn should_fallback_from_responses_status(status: reqwest::StatusCode, body: &str) -> bool {
    if MISSING_ENDPOINT_STATUSES.contains(&status) {
        return true;
    }
    if !REJECTABLE_REQUEST_STATUSES.contains(&status) {
        return false;
    }
    body_mentions_any(body, &RESPONSES_INCOMPATIBILITY_MARKERS)
}

pub fn should_retry_chat_without_reasoning(status: reqwest::StatusCode, body: &str) -> bool {
    if !REJECTABLE_REQUEST_STATUSES.contains(&status) {
        return false;
    }
    body_mentions_any(body, &REASONING_EFFORT_REJECTION_MARKERS)
}

fn body_mentions_any(body: &str, markers: &[&str]) -> bool {
    let normalized_body = body.to_ascii_lowercase();
    markers
        .iter()
        .any(|marker| normalized_body.contains(marker))
}

fn is_user_message(message: &Value) -> bool {
    message.get("role").and_then(Value::as_str) == Some(USER_ROLE)
}
