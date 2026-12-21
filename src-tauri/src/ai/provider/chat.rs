use std::collections::BTreeMap;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::reasoning::ReasoningLadder;
use super::{
    ConversationItem, DeltaCallback, HttpFailure, HttpRound, NativeToolCall, ProviderError,
    RoundDelta, RoundOutput, SseEvent, SseLineReader, ToolCallDraft, classify_http_failure,
    finalize_tool_calls, is_context_exceeded_body, json_parse_error, next_stream_bytes,
    read_error_body, send_json,
};
use crate::ai::url::normalise_to_chat_completions_url;

const DONE_MARKER: &str = "[DONE]";
const FUNCTION_CALL_TYPE: &str = "function";
const STREAM_OPTIONS_FIELD: &str = "stream_options";

pub(super) async fn stream_round(
    round: &HttpRound<'_>,
    on_delta: DeltaCallback<'_>,
) -> Result<RoundOutput, ProviderError> {
    let url = normalise_to_chat_completions_url(&round.settings.endpoint);
    let response = send_with_field_fallbacks(round, &url).await?;
    let mut stream = ChatStream::new(round.settings.thinking.is_on());
    let mut byte_stream = response.bytes_stream();
    while let Some(bytes) = next_stream_bytes(&mut byte_stream, round.cancellation).await? {
        let events = stream.reader.push(&bytes)?;
        if stream.absorb_events(events, on_delta)? == StreamProgress::Done {
            return stream.finish();
        }
    }
    let residual = stream.reader.finish()?;
    stream.absorb_events(residual, on_delta)?;
    stream.finish_at_end_of_stream()
}

struct RequestFields {
    reasoning: Map<String, Value>,
    sends_usage: bool,
}

fn chat_body(round: &HttpRound<'_>, fields: RequestFields) -> Map<String, Value> {
    let mut body = Map::new();
    body.insert("model".to_string(), json!(round.settings.model));
    body.insert(
        "messages".to_string(),
        Value::Array(
            round
                .request
                .conversation
                .iter()
                .map(chat_message)
                .collect(),
        ),
    );
    body.insert("stream".to_string(), Value::Bool(true));
    if fields.sends_usage {
        body.insert(
            STREAM_OPTIONS_FIELD.to_string(),
            json!({ "include_usage": true }),
        );
    }
    body.insert("temperature".to_string(), json!(round.settings.temperature));
    body.insert(
        "max_tokens".to_string(),
        json!(round.request.max_output_tokens),
    );
    if !round.request.tools.is_empty() {
        let tools = round
            .request
            .tools
            .iter()
            .map(|tool| tool.chat_json())
            .collect();
        body.insert("tools".to_string(), Value::Array(tools));
        body.insert(
            "tool_choice".to_string(),
            json!(round.request.tool_choice.wire_value()),
        );
    }
    body.extend(fields.reasoning);
    body
}

pub fn chat_message(item: &ConversationItem) -> Value {
    match item {
        ConversationItem::System { text } => json!({ "role": "system", "content": text }),
        ConversationItem::User { text } => json!({ "role": "user", "content": text }),
        ConversationItem::Assistant { text, tool_calls } => assistant_message(text, tool_calls),
        ConversationItem::ToolResult { call_id, content } => {
            json!({ "role": "tool", "tool_call_id": call_id, "content": content })
        }
    }
}

fn assistant_message(text: &Option<String>, tool_calls: &[NativeToolCall]) -> Value {
    let mut message = Map::new();
    message.insert("role".to_string(), json!("assistant"));
    message.insert("content".to_string(), json!(text));
    if !tool_calls.is_empty() {
        let calls = tool_calls.iter().map(chat_tool_call).collect();
        message.insert("tool_calls".to_string(), Value::Array(calls));
    }
    Value::Object(message)
}

fn chat_tool_call(call: &NativeToolCall) -> Value {
    json!({
        "id": call.id,
        "type": FUNCTION_CALL_TYPE,
        "function": { "name": call.name, "arguments": call.arguments_text() },
    })
}

#[derive(Clone, Copy)]
struct FieldSelection {
    reasoning_tier: usize,
    sends_usage: bool,
}

enum Fallback {
    DropUsage,
    StepDownReasoning,
    GiveUp,
}

struct RejectedRequest<'a> {
    status: reqwest::StatusCode,
    error_body: &'a str,
    selection: FieldSelection,
}

fn next_fallback(ladder: &ReasoningLadder, rejected: &RejectedRequest<'_>) -> Fallback {
    let is_bad_request = rejected.status == reqwest::StatusCode::BAD_REQUEST;
    let is_retryable = is_bad_request && !is_context_exceeded_body(rejected.error_body);
    if !is_retryable {
        return Fallback::GiveUp;
    }
    if rejected.selection.sends_usage {
        return Fallback::DropUsage;
    }
    if ladder.has_tier_below(rejected.selection.reasoning_tier) {
        return Fallback::StepDownReasoning;
    }
    Fallback::GiveUp
}

fn without_usage(round: &HttpRound<'_>, selection: FieldSelection) -> FieldSelection {
    tracing::warn!(
        endpoint = %round.settings.endpoint,
        model = %round.settings.model,
        "chat completions endpoint returned 400; retrying without stream usage"
    );
    round.fallbacks.usage.stop_sending();
    FieldSelection {
        reasoning_tier: selection.reasoning_tier,
        sends_usage: false,
    }
}

fn with_lower_reasoning_tier(
    round: &HttpRound<'_>,
    ladder: &ReasoningLadder,
    selection: FieldSelection,
) -> FieldSelection {
    let next_tier = ladder.step_down_from(round.settings.thinking, selection.reasoning_tier);
    tracing::warn!(
        endpoint = %round.settings.endpoint,
        model = %round.settings.model,
        previous_tier = selection.reasoning_tier,
        next_tier,
        "chat completions endpoint returned 400; stepping down reasoning tier"
    );
    FieldSelection {
        reasoning_tier: next_tier,
        sends_usage: selection.sends_usage,
    }
}

async fn send_with_field_fallbacks(
    round: &HttpRound<'_>,
    url: &str,
) -> Result<reqwest::Response, ProviderError> {
    let thinking = round.settings.thinking;
    let ladder = round.fallbacks.reasoning.for_thinking(thinking);
    let mut selection = FieldSelection {
        reasoning_tier: ladder.current_tier(),
        sends_usage: round.fallbacks.usage.is_sent(),
    };
    loop {
        let fields = RequestFields {
            reasoning: ladder.fields(thinking, selection.reasoning_tier),
            sends_usage: selection.sends_usage,
        };
        let body = Value::Object(chat_body(round, fields));
        let response = send_json(round, url, &body).await?;
        let status = response.status();
        if status.is_success() {
            return Ok(response);
        }
        let error_body = read_error_body(response).await;
        let rejected = RejectedRequest {
            status,
            error_body: &error_body,
            selection,
        };
        selection = match next_fallback(ladder, &rejected) {
            Fallback::DropUsage => without_usage(round, selection),
            Fallback::StepDownReasoning => with_lower_reasoning_tier(round, ladder, selection),
            Fallback::GiveUp => return Err(chat_http_error(round, status, &error_body)),
        };
    }
}

fn chat_http_error(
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

#[derive(Clone, Copy, PartialEq, Eq)]
enum StreamProgress {
    Continue,
    Done,
}

struct ChatStream {
    reader: SseLineReader,
    enable_reasoning: bool,
    text: String,
    thinking: String,
    tool_calls: ToolCallSlots,
    finish_reason_seen: bool,
    prompt_tokens: Option<usize>,
}

impl ChatStream {
    fn new(enable_reasoning: bool) -> Self {
        Self {
            reader: SseLineReader::default(),
            enable_reasoning,
            text: String::new(),
            thinking: String::new(),
            tool_calls: ToolCallSlots::default(),
            finish_reason_seen: false,
            prompt_tokens: None,
        }
    }

    fn absorb_events(
        &mut self,
        events: Vec<SseEvent>,
        on_delta: DeltaCallback<'_>,
    ) -> Result<StreamProgress, ProviderError> {
        let mut progress = StreamProgress::Continue;
        let mut pending = events.into_iter();
        while progress == StreamProgress::Continue
            && let Some(event) = pending.next()
        {
            progress = self.absorb_event(&event, on_delta)?;
        }
        Ok(progress)
    }

    fn absorb_event(
        &mut self,
        event: &SseEvent,
        on_delta: DeltaCallback<'_>,
    ) -> Result<StreamProgress, ProviderError> {
        if event.data == DONE_MARKER {
            return Ok(StreamProgress::Done);
        }
        let chunk: ChatChunk = serde_json::from_str(&event.data).map_err(json_parse_error)?;
        self.absorb_chunk(chunk, on_delta);
        Ok(StreamProgress::Continue)
    }

    fn absorb_chunk(&mut self, chunk: ChatChunk, on_delta: DeltaCallback<'_>) {
        if let Some(tokens) = chunk.usage.and_then(|usage| usage.prompt_tokens) {
            self.prompt_tokens = Some(tokens);
        }
        for choice in chunk.choices {
            self.absorb_choice(choice, on_delta);
        }
    }

    fn absorb_choice(&mut self, choice: ChatChoice, on_delta: DeltaCallback<'_>) {
        self.finish_reason_seen |= choice
            .finish_reason
            .is_some_and(|reason| !reason.is_empty());
        let Some(delta) = choice.delta else {
            return;
        };
        self.absorb_delta(delta, on_delta);
    }

    fn absorb_delta(&mut self, delta: ChatDelta, on_delta: DeltaCallback<'_>) {
        let reasoning = delta.reasoning_text();
        if self.enable_reasoning
            && let Some(thinking) = reasoning.as_deref()
        {
            self.thinking.push_str(thinking);
            on_delta(RoundDelta::Thinking(thinking));
        }
        for fragment in delta.tool_calls.unwrap_or_default() {
            self.tool_calls.absorb(fragment);
        }
        let Some(content) = delta.content.filter(|content| !content.is_empty()) else {
            return;
        };
        let duplicates_reasoning = self.enable_reasoning && reasoning.as_deref() == Some(&content);
        if duplicates_reasoning {
            return;
        }
        self.text.push_str(&content);
        on_delta(RoundDelta::Text(&content));
    }

    fn finish_at_end_of_stream(self) -> Result<RoundOutput, ProviderError> {
        if !self.finish_reason_seen {
            return Err(ProviderError::invalid_response(
                "The chat completions stream ended before the model finished",
            ));
        }
        self.finish()
    }

    fn finish(self) -> Result<RoundOutput, ProviderError> {
        let tool_calls = finalize_tool_calls(self.tool_calls.into_drafts())?;
        Ok(RoundOutput {
            text: self.text,
            thinking: visible_thinking(self.thinking),
            tool_calls,
            prompt_tokens: self.prompt_tokens,
        })
    }
}

fn visible_thinking(thinking: String) -> String {
    if thinking.trim().is_empty() {
        return String::new();
    }
    thinking
}

#[derive(Default)]
struct ToolCallSlots {
    slots: BTreeMap<usize, ToolCallDraft>,
}

impl ToolCallSlots {
    fn absorb(&mut self, fragment: ChatToolCallFragment) {
        let slot_index = self.resolve_slot(&fragment);
        let draft = self
            .slots
            .entry(slot_index)
            .or_insert_with(|| ToolCallDraft {
                id: String::new(),
                name: String::new(),
                arguments: String::new(),
            });
        let new_identity = fragment.id.filter(|id| !id.is_empty());
        if let Some(id) = new_identity.filter(|_| draft.id.is_empty()) {
            draft.id = id;
        }
        let Some(function) = fragment.function else {
            return;
        };
        let name_fragment = function.name.filter(|name| !name.is_empty());
        if let Some(name) = name_fragment.filter(|name| draft.name != *name) {
            draft.name.push_str(&name);
        }
        if let Some(arguments) = function.arguments {
            draft
                .arguments
                .push_str(&arguments_fragment_text(arguments));
        }
    }

    fn resolve_slot(&self, fragment: &ChatToolCallFragment) -> usize {
        if let Some(index) = fragment.index {
            return index;
        }
        let identity = fragment.id.as_deref().filter(|id| !id.is_empty());
        let Some(id) = identity else {
            return self.last_slot_index();
        };
        let existing = self.slots.iter().find(|(_, draft)| draft.id == id);
        existing.map_or_else(|| self.next_slot_index(), |(index, _)| *index)
    }

    fn last_slot_index(&self) -> usize {
        self.slots.keys().next_back().copied().unwrap_or_default()
    }

    fn next_slot_index(&self) -> usize {
        self.slots.keys().next_back().map_or(0, |last| last + 1)
    }

    fn into_drafts(self) -> Vec<ToolCallDraft> {
        self.slots.into_values().collect()
    }
}

fn arguments_fragment_text(arguments: Value) -> String {
    match arguments {
        Value::String(text) => text,
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

#[derive(Deserialize)]
struct ChatChunk {
    #[serde(default)]
    choices: Vec<ChatChoice>,
    #[serde(default)]
    usage: Option<ChatUsage>,
}

#[derive(Deserialize)]
struct ChatUsage {
    #[serde(default)]
    prompt_tokens: Option<usize>,
}

#[derive(Deserialize)]
struct ChatChoice {
    #[serde(default)]
    delta: Option<ChatDelta>,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct ChatDelta {
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    reasoning_content: Option<String>,
    #[serde(default)]
    reasoning: Option<String>,
    #[serde(default)]
    thinking: Option<String>,
    #[serde(default)]
    tool_calls: Option<Vec<ChatToolCallFragment>>,
}

impl ChatDelta {
    fn reasoning_text(&self) -> Option<String> {
        [&self.reasoning_content, &self.reasoning, &self.thinking]
            .into_iter()
            .flatten()
            .find(|text| !text.is_empty())
            .cloned()
    }
}

#[derive(Deserialize)]
struct ChatToolCallFragment {
    #[serde(default)]
    index: Option<usize>,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    function: Option<ChatFunctionFragment>,
}

#[derive(Deserialize)]
struct ChatFunctionFragment {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    arguments: Option<Value>,
}
