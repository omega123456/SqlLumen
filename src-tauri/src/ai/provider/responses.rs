use std::collections::BTreeMap;

use serde_json::{Map, Value, json};

use super::reasoning::{responses_reasoning_config, should_fallback_from_responses_status};
use super::{
    ConversationItem, DeltaCallback, HttpFailure, HttpRound, ProviderError, ProviderErrorKind,
    RoundDelta, RoundOutput, SseEvent, SseLineReader, ToolCallDraft, classify_http_failure,
    finalize_tool_calls, json_parse_error, next_stream_bytes, read_error_body, send_json,
};
use crate::ai::types::AiTransport;
use crate::ai::url::normalise_to_responses_url;

const FUNCTION_CALL_ITEM: &str = "function_call";
const COMPLETED_EVENT: &str = "response.completed";
const TEXT_DELTA_EVENT: &str = "response.output_text.delta";
const TEXT_DONE_EVENT: &str = "response.output_text.done";
const ITEM_ADDED_EVENT: &str = "response.output_item.added";
const ITEM_DONE_EVENT: &str = "response.output_item.done";
const ARGUMENTS_DELTA_EVENT: &str = "response.function_call_arguments.delta";
const ARGUMENTS_DONE_EVENT: &str = "response.function_call_arguments.done";
const FAILURE_EVENTS: [&str; 3] = ["response.failed", "response.incomplete", "error"];
const REASONING_DELTA_EVENTS: [&str; 2] = [
    "response.reasoning_summary_text.delta",
    "response.reasoning_text.delta",
];
const OUTPUT_TEXT_PART: &str = "output_text";
const RESPONSE_ID_PREFIX: &str = "resp_";

pub(super) enum ResponsesFailure {
    FallBackBeforeOutput(ProviderError),
    Final(ProviderError),
}

pub(super) async fn stream_round(
    round: &HttpRound<'_>,
    on_delta: DeltaCallback<'_>,
) -> Result<RoundOutput, ResponsesFailure> {
    let url = normalise_to_responses_url(&round.settings.endpoint);
    let response = send_responses_request(round, &url).await?;
    let mut stream = ResponsesStream::new(round.settings.enable_reasoning);
    let mut byte_stream = response.bytes_stream();
    loop {
        let next = next_stream_bytes(&mut byte_stream, round.cancellation).await;
        let Some(bytes) = stream.checked(next)? else {
            break;
        };
        let pushed = stream.reader.push(&bytes);
        let events = stream.checked(pushed)?;
        if stream.absorb_events(events, on_delta)? == StreamProgress::Done {
            return stream.finish();
        }
    }
    let finished = stream.reader.finish();
    let residual = stream.checked(finished)?;
    if stream.absorb_events(residual, on_delta)? == StreamProgress::Done {
        return stream.finish();
    }
    Err(stream.failure(ProviderError::invalid_response(
        "Responses stream ended before response.completed",
    )))
}

async fn send_responses_request(
    round: &HttpRound<'_>,
    url: &str,
) -> Result<reqwest::Response, ResponsesFailure> {
    let body = responses_body(round, true);
    let response = send_json(round, url, &Value::Object(body))
        .await
        .map_err(failure_before_output)?;
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let error_body = read_error_body(response).await;
    if !should_fallback_from_responses_status(status, &error_body) {
        return Err(final_http_failure(round, status, &error_body));
    }
    tracing::warn!(
        endpoint = %round.settings.endpoint,
        model = %round.settings.model,
        status = %status,
        "responses endpoint rejected reasoning config; retrying without reasoning"
    );
    let retry_body = responses_body(round, false);
    let retry_response = send_json(round, url, &Value::Object(retry_body))
        .await
        .map_err(failure_before_output)?;
    let retry_status = retry_response.status();
    if retry_status.is_success() {
        return Ok(retry_response);
    }
    let retry_error_body = read_error_body(retry_response).await;
    let incompatible = retry_status.is_server_error()
        || should_fallback_from_responses_status(retry_status, &retry_error_body);
    let error = responses_http_error(round, retry_status, &retry_error_body);
    if incompatible {
        return Err(ResponsesFailure::FallBackBeforeOutput(error));
    }
    Err(ResponsesFailure::Final(error))
}

fn failure_before_output(error: ProviderError) -> ResponsesFailure {
    if error.kind == ProviderErrorKind::Cancelled {
        return ResponsesFailure::Final(error);
    }
    ResponsesFailure::FallBackBeforeOutput(error)
}

fn final_http_failure(
    round: &HttpRound<'_>,
    status: reqwest::StatusCode,
    body: &str,
) -> ResponsesFailure {
    let error = responses_http_error(round, status, body);
    if status.is_server_error() {
        return ResponsesFailure::FallBackBeforeOutput(error);
    }
    ResponsesFailure::Final(error)
}

fn responses_http_error(
    round: &HttpRound<'_>,
    status: reqwest::StatusCode,
    body: &str,
) -> ProviderError {
    classify_http_failure(&HttpFailure {
        status,
        body,
        sent_tools: !round.request.tools.is_empty(),
    })
}

fn responses_body(round: &HttpRound<'_>, include_reasoning: bool) -> Map<String, Value> {
    let mut body = Map::new();
    body.insert("model".to_string(), json!(round.settings.model));
    body.insert(
        "input".to_string(),
        Value::Array(responses_input(&round.request.conversation)),
    );
    body.insert("stream".to_string(), Value::Bool(true));
    body.insert("store".to_string(), Value::Bool(false));
    body.insert("temperature".to_string(), json!(round.settings.temperature));
    body.insert(
        "max_output_tokens".to_string(),
        json!(round.request.max_output_tokens),
    );
    if !round.request.tools.is_empty() {
        let tools = round
            .request
            .tools
            .iter()
            .map(|tool| tool.responses_json())
            .collect();
        body.insert("tools".to_string(), Value::Array(tools));
        body.insert(
            "tool_choice".to_string(),
            json!(round.request.tool_choice.wire_value()),
        );
    }
    if include_reasoning {
        body.insert(
            "reasoning".to_string(),
            responses_reasoning_config(round.settings.enable_reasoning),
        );
    }
    body
}

pub fn responses_input(conversation: &[ConversationItem]) -> Vec<Value> {
    conversation.iter().flat_map(responses_items).collect()
}

fn responses_items(item: &ConversationItem) -> Vec<Value> {
    match item {
        ConversationItem::System { text } => vec![json!({ "role": "system", "content": text })],
        ConversationItem::User { text } => vec![json!({ "role": "user", "content": text })],
        ConversationItem::Assistant { text, tool_calls } => {
            let text_item = text
                .iter()
                .map(|content| json!({ "role": "assistant", "content": content }));
            let call_items = tool_calls.iter().map(|call| {
                json!({
                    "type": FUNCTION_CALL_ITEM,
                    "call_id": call.id,
                    "name": call.name,
                    "arguments": call.arguments_text(),
                })
            });
            text_item.chain(call_items).collect()
        }
        ConversationItem::ToolResult { call_id, content } => vec![json!({
            "type": "function_call_output",
            "call_id": call_id,
            "output": content,
        })],
    }
}

struct ParsedEvent<'a> {
    event_type: &'a str,
    payload: &'a Value,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum StreamProgress {
    Continue,
    Done,
}

struct ResponsesStream {
    reader: SseLineReader,
    enable_reasoning: bool,
    saw_responses_payload: bool,
    text: String,
    streamed_text: bool,
    calls: BTreeMap<String, ToolCallDraft>,
    call_order: Vec<String>,
    prompt_tokens: Option<usize>,
}

impl ResponsesStream {
    fn new(enable_reasoning: bool) -> Self {
        Self {
            reader: SseLineReader::default(),
            enable_reasoning,
            saw_responses_payload: false,
            text: String::new(),
            streamed_text: false,
            calls: BTreeMap::new(),
            call_order: Vec::new(),
            prompt_tokens: None,
        }
    }

    fn checked<Output>(
        &self,
        result: Result<Output, ProviderError>,
    ) -> Result<Output, ResponsesFailure> {
        result.map_err(|error| self.failure(error))
    }

    fn failure(&self, error: ProviderError) -> ResponsesFailure {
        let can_fall_back =
            !self.saw_responses_payload && error.kind != ProviderErrorKind::Cancelled;
        if can_fall_back {
            return ResponsesFailure::FallBackBeforeOutput(error);
        }
        ResponsesFailure::Final(error)
    }

    fn absorb_events(
        &mut self,
        events: Vec<SseEvent>,
        on_delta: DeltaCallback<'_>,
    ) -> Result<StreamProgress, ResponsesFailure> {
        let mut progress = StreamProgress::Continue;
        let mut pending = events.into_iter();
        while progress == StreamProgress::Continue
            && let Some(event) = pending.next()
        {
            progress = self.absorb_event(event, on_delta)?;
        }
        Ok(progress)
    }

    fn absorb_event(
        &mut self,
        event: SseEvent,
        on_delta: DeltaCallback<'_>,
    ) -> Result<StreamProgress, ResponsesFailure> {
        let parsed_payload = serde_json::from_str::<Value>(&event.data).map_err(json_parse_error);
        let payload = self.checked(parsed_payload)?;
        let event_type = event
            .event
            .or_else(|| {
                payload
                    .get("type")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_default();
        let parsed = ParsedEvent {
            event_type: &event_type,
            payload: &payload,
        };
        self.absorb_payload(&parsed, on_delta)
    }

    fn absorb_payload(
        &mut self,
        event: &ParsedEvent<'_>,
        on_delta: DeltaCallback<'_>,
    ) -> Result<StreamProgress, ResponsesFailure> {
        let event_type = event.event_type;
        let payload = event.payload;
        self.reject_foreign_payload(payload)?;
        if FAILURE_EVENTS.contains(&event_type) {
            let message = responses_error_message(payload)
                .unwrap_or_else(|| "The Responses API reported a failure".to_string());
            return Err(ResponsesFailure::Final(ProviderError::invalid_response(
                message,
            )));
        }
        self.saw_responses_payload |= is_responses_payload(event_type, payload);
        self.absorb_known_event(event, on_delta);
        if event_type == COMPLETED_EVENT {
            self.absorb_completion(payload);
            return Ok(StreamProgress::Done);
        }
        Ok(StreamProgress::Continue)
    }

    fn reject_foreign_payload(&self, payload: &Value) -> Result<(), ResponsesFailure> {
        let is_chat_payload = payload
            .get("choices")
            .and_then(Value::as_array)
            .is_some_and(|choices| !choices.is_empty());
        if !is_chat_payload {
            return Ok(());
        }
        Err(self.failure(ProviderError::invalid_response(
            "Responses endpoint returned chat-completions-style stream payload",
        )))
    }

    fn absorb_known_event(&mut self, event: &ParsedEvent<'_>, on_delta: DeltaCallback<'_>) {
        let event_type = event.event_type;
        let payload = event.payload;
        if event_type == TEXT_DELTA_EVENT {
            self.push_text(&text_field(payload, "delta"), on_delta);
            return;
        }
        if event_type == TEXT_DONE_EVENT && !self.streamed_text {
            self.push_text(&text_field(payload, "text"), on_delta);
            return;
        }
        let is_reasoning = REASONING_DELTA_EVENTS.contains(&event_type);
        if is_reasoning && self.enable_reasoning {
            on_delta(RoundDelta::Thinking(&text_field(payload, "delta")));
            return;
        }
        self.absorb_tool_call_event(event_type, payload);
    }

    fn absorb_tool_call_event(&mut self, event_type: &str, payload: &Value) {
        let is_item_event = event_type == ITEM_ADDED_EVENT || event_type == ITEM_DONE_EVENT;
        if is_item_event {
            self.record_function_call_item(payload.get("item"), event_type == ITEM_DONE_EVENT);
            return;
        }
        let item_id = text_field(payload, "item_id");
        let Some(draft) = self.calls.get_mut(&item_id) else {
            return;
        };
        if event_type == ARGUMENTS_DELTA_EVENT {
            draft.arguments.push_str(&text_field(payload, "delta"));
        }
        if event_type == ARGUMENTS_DONE_EVENT {
            draft.arguments = text_field(payload, "arguments");
        }
    }

    fn record_function_call_item(&mut self, item: Option<&Value>, authoritative: bool) {
        let Some(item) = item.filter(|item| is_function_call_item(item)) else {
            return;
        };
        let item_id = item_identity(item);
        if !self.calls.contains_key(&item_id) {
            self.call_order.push(item_id.clone());
        }
        let draft = self.calls.entry(item_id).or_insert_with(|| ToolCallDraft {
            id: String::new(),
            name: String::new(),
            arguments: String::new(),
        });
        draft.id = text_field(item, "call_id");
        draft.name = text_field(item, "name");
        let full_arguments = text_field(item, "arguments");
        if authoritative || draft.arguments.is_empty() {
            draft.arguments = full_arguments;
        }
    }

    fn absorb_completion(&mut self, payload: &Value) {
        let usage = payload
            .get("response")
            .and_then(|response| response.get("usage"));
        self.prompt_tokens = usage
            .and_then(|usage| usage.get("input_tokens"))
            .and_then(Value::as_u64)
            .and_then(|tokens| usize::try_from(tokens).ok());
        let output = payload
            .get("response")
            .and_then(|response| response.get("output"));
        let items = output
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        for item in &items {
            self.record_function_call_item(Some(item), true);
        }
        if self.text.is_empty() {
            self.text = output_message_text(&items);
        }
    }

    fn push_text(&mut self, text: &str, on_delta: DeltaCallback<'_>) {
        if text.is_empty() {
            return;
        }
        self.streamed_text = true;
        self.text.push_str(text);
        on_delta(RoundDelta::Text(text));
    }

    fn finish(mut self) -> Result<RoundOutput, ResponsesFailure> {
        let drafts = self
            .call_order
            .iter()
            .filter_map(|item_id| self.calls.remove(item_id))
            .collect();
        let tool_calls = finalize_tool_calls(drafts).map_err(ResponsesFailure::Final)?;
        Ok(RoundOutput {
            text: self.text,
            tool_calls,
            prompt_tokens: self.prompt_tokens,
            transport: AiTransport::Responses,
        })
    }
}

fn is_responses_payload(event_type: &str, payload: &Value) -> bool {
    let has_response_identity = payload.get("response").is_some()
        || payload.get("response_id").is_some()
        || payload
            .get("id")
            .and_then(Value::as_str)
            .is_some_and(|id| id.starts_with(RESPONSE_ID_PREFIX));
    event_type.starts_with("response.") || has_response_identity
}

fn is_function_call_item(item: &Value) -> bool {
    item.get("type").and_then(Value::as_str) == Some(FUNCTION_CALL_ITEM)
}

fn item_identity(item: &Value) -> String {
    let item_id = text_field(item, "id");
    if !item_id.is_empty() {
        return item_id;
    }
    text_field(item, "call_id")
}

fn text_field(value: &Value, field: &str) -> String {
    value
        .get(field)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn output_message_text(items: &[Value]) -> String {
    items
        .iter()
        .filter(|item| !is_function_call_item(item))
        .flat_map(|item| {
            item.get("content")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default()
        })
        .filter(|part| part.get("type").and_then(Value::as_str) == Some(OUTPUT_TEXT_PART))
        .map(|part| text_field(&part, "text"))
        .collect()
}

fn responses_error_message(payload: &Value) -> Option<String> {
    let nested = payload
        .get("response")
        .and_then(|response| response.get("error"))
        .or_else(|| payload.get("error"));
    let from_error = nested.and_then(|error| {
        error
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| error.as_str())
    });
    from_error
        .or_else(|| payload.get("message").and_then(Value::as_str))
        .map(str::to_string)
}
