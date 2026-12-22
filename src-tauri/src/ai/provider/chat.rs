use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::reasoning::ReasoningLadder;
use super::{
    ConversationItem, DeltaCallback, HttpFailure, HttpRound, NativeToolCall, ProviderError,
    RoundDelta, RoundOutput, SseEvent, SseLineReader, ToolCallDraft, classify_http_failure,
    classify_stream_error, finalize_tool_calls, is_context_exceeded_body, json_parse_error,
    next_stream_bytes, read_error_body, send_json,
};
use crate::ai::url::normalise_to_chat_completions_url;

const DONE_MARKER: &str = "[DONE]";
const OUTPUT_LIMIT_FINISH_REASON: &str = "length";
const FUNCTION_CALL_TYPE: &str = "function";
const STREAM_OPTIONS_FIELD: &str = "stream_options";

pub(super) async fn stream_round(
    round: &HttpRound<'_>,
    on_delta: DeltaCallback<'_>,
) -> Result<RoundOutput, ProviderError> {
    let url = normalise_to_chat_completions_url(&round.settings.endpoint);
    let response = send_with_field_fallbacks(round, &url).await?;
    let mut stream = ChatStream::new(round);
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
    if round.sent_tools() {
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
    let next_tier = ladder.step_down_from(round.thinking(), selection.reasoning_tier);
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
    let thinking = round.thinking();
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
        sent_tools: round.sent_tools(),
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
    sent_tools: bool,
    text: String,
    thinking: String,
    tool_calls: ToolCallSlots,
    finish_reason_seen: bool,
    reached_output_limit: bool,
    prompt_tokens: Option<usize>,
}

impl ChatStream {
    fn new(round: &HttpRound<'_>) -> Self {
        Self {
            reader: SseLineReader::default(),
            enable_reasoning: round.thinking().is_on(),
            sent_tools: round.sent_tools(),
            text: String::new(),
            thinking: String::new(),
            tool_calls: ToolCallSlots::default(),
            finish_reason_seen: false,
            reached_output_limit: false,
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
        if let Some(error) = &chunk.error {
            return Err(classify_stream_error(error, self.sent_tools));
        }
        self.absorb_chunk(chunk, on_delta);
        Ok(StreamProgress::Continue)
    }

    fn absorb_chunk(&mut self, chunk: ChatChunk, on_delta: DeltaCallback<'_>) {
        if let Some(tokens) = chunk.usage.and_then(|usage| usage.prompt_tokens) {
            self.prompt_tokens = Some(tokens);
        }
        for choice in chunk.choices.unwrap_or_default() {
            self.absorb_choice(choice, on_delta);
        }
    }

    fn absorb_choice(&mut self, choice: ChatChoice, on_delta: DeltaCallback<'_>) {
        let finish_reason = choice.finish_reason.unwrap_or_default();
        self.finish_reason_seen |= !finish_reason.is_empty();
        self.reached_output_limit |= finish_reason == OUTPUT_LIMIT_FINISH_REASON;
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

    fn finished_tool_calls(&mut self) -> Result<Vec<NativeToolCall>, ProviderError> {
        if self.reached_output_limit {
            return Ok(Vec::new());
        }
        finalize_tool_calls(std::mem::take(&mut self.tool_calls).into_drafts())
    }

    fn finish(mut self) -> Result<RoundOutput, ProviderError> {
        let tool_calls = self.finished_tool_calls()?;
        Ok(RoundOutput {
            text: self.text,
            thinking: visible_thinking(self.thinking),
            tool_calls,
            prompt_tokens: self.prompt_tokens,
            reached_output_limit: self.reached_output_limit,
        })
    }
}

fn visible_thinking(thinking: String) -> String {
    if thinking.trim().is_empty() {
        return String::new();
    }
    thinking
}

struct ToolCallSlot {
    index: usize,
    draft: ToolCallDraft,
}

#[derive(Default)]
struct ToolCallSlots {
    in_order_of_appearance: Vec<ToolCallSlot>,
}

impl ToolCallSlots {
    fn absorb(&mut self, fragment: ChatToolCallFragment) {
        let identity = fragment.id.unwrap_or_default();
        let draft = self.draft_for(fragment.index, &identity);
        if draft.id.is_empty() {
            draft.id = identity;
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

    fn draft_for(&mut self, index: Option<usize>, identity: &str) -> &mut ToolCallDraft {
        let position = self
            .position_of(index, identity)
            .unwrap_or_else(|| self.open_slot(index));
        &mut self.in_order_of_appearance[position].draft
    }

    fn position_of(&self, index: Option<usize>, identity: &str) -> Option<usize> {
        let shares_index = |slot: &ToolCallSlot| index.is_none_or(|wanted| slot.index == wanted);
        if identity.is_empty() {
            return self.in_order_of_appearance.iter().rposition(shares_index);
        }
        let same_call = self
            .in_order_of_appearance
            .iter()
            .rposition(|slot| shares_index(slot) && slot.draft.id == identity);
        same_call.or_else(|| self.unidentified_position(index?))
    }

    fn unidentified_position(&self, index: usize) -> Option<usize> {
        self.in_order_of_appearance
            .iter()
            .rposition(|slot| slot.index == index && slot.draft.id.is_empty())
    }

    fn open_slot(&mut self, index: Option<usize>) -> usize {
        let slot = ToolCallSlot {
            index: index.unwrap_or_else(|| self.next_index()),
            draft: ToolCallDraft {
                id: String::new(),
                name: String::new(),
                arguments: String::new(),
            },
        };
        self.in_order_of_appearance.push(slot);
        self.in_order_of_appearance.len() - 1
    }

    fn next_index(&self) -> usize {
        self.in_order_of_appearance
            .iter()
            .map(|slot| slot.index + 1)
            .max()
            .unwrap_or_default()
    }

    fn into_drafts(self) -> Vec<ToolCallDraft> {
        self.in_order_of_appearance
            .into_iter()
            .map(|slot| slot.draft)
            .collect()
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
    error: Option<Value>,
    #[serde(default)]
    choices: Option<Vec<ChatChoice>>,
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
