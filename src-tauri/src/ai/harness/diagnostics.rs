use std::time::Duration;

use super::events::TurnOutcome;
use super::session::TurnId;
use serde_json::{Value, json};

use super::transcript::ReadSummary;
use crate::ai::provider::{NativeToolCall, RoundOutput};
use crate::ai::tool_results::Completeness;
use crate::ai::tool_results::preview::shortened_json;
use crate::ai::tools::contracts::{ToolKind, ToolStatus};

const REMOTE_KIND_LABEL: &str = "remote";
const UNKNOWN_KIND_LABEL: &str = "unknown";
const LOGGED_ARGUMENTS_BYTES: usize = 512;

pub struct CallDiagnostics<'a> {
    pub turn: &'a TurnId,
    pub round: usize,
    pub call: LoggedCall<'a>,
    pub kind: Option<ToolKind>,
    pub status: ToolStatus,
    pub elapsed: Duration,
    pub result_count: Option<usize>,
    pub sizes: ResultSizes,
    pub new_evidence: usize,
    pub reason_code: Option<&'static str>,
}

pub struct LoggedCall<'a> {
    pub tool: &'a str,
    pub arguments: &'a Value,
}

pub struct ResultSizes {
    pub displayed_bytes: usize,
    pub completeness: Completeness,
}

pub struct TurnDiagnostics<'a> {
    pub turn: &'a TurnId,
    pub outcome: TurnOutcome,
    pub final_round: usize,
    pub reads: Option<ReadSummary>,
}

pub fn log_call(call: &CallDiagnostics<'_>) {
    tracing::info!(
        turn = call.turn.as_str(),
        round = call.round,
        tool = call.call.tool,
        tool_kind = kind_label(call.kind),
        arguments = shortened_json(call.call.arguments, LOGGED_ARGUMENTS_BYTES),
        status = ?call.status,
        elapsed_ms = call.elapsed.as_millis(),
        result_count = ?call.result_count,
        displayed_bytes = call.sizes.displayed_bytes,
        completeness = ?call.sizes.completeness,
        new_evidence = call.new_evidence,
        hook_reason = ?call.reason_code,
        "assistant tool call finished"
    );
}

pub fn log_turn(turn: &TurnDiagnostics<'_>) {
    let reads = turn.reads.unwrap_or_default();
    tracing::info!(
        turn = turn.turn.as_str(),
        outcome = ?turn.outcome,
        final_round = turn.final_round,
        successful_reads = reads.successful,
        limited_reads = reads.limited,
        unsuccessful_reads = reads.unsuccessful,
        "assistant turn finished"
    );
}

pub fn log_turn_end(turn: &TurnId, hook: &str, decision: &str) {
    tracing::info!(
        turn = turn.as_str(),
        hook,
        decision,
        "assistant turn-end hook"
    );
}

pub fn log_question(turn: &TurnId, question: &str) {
    tracing::debug!(turn = turn.as_str(), question, "assistant question");
}

pub fn log_model_output(turn: &TurnId, round: usize, output: &RoundOutput) {
    tracing::debug!(
        turn = turn.as_str(),
        round,
        text = output.text.as_str(),
        thinking = output.thinking.as_str(),
        tool_calls = tool_calls_json(&output.tool_calls),
        prompt_tokens = ?output.prompt_tokens,
        reached_output_limit = output.reached_output_limit,
        "assistant model output"
    );
}

pub fn log_answer(turn: &TurnId, answer: &str) {
    tracing::debug!(turn = turn.as_str(), answer, "assistant answer");
}

pub fn log_summary_output(text: &str) {
    tracing::debug!(text, "assistant summary output");
}

fn tool_calls_json(calls: &[NativeToolCall]) -> String {
    let logged: Vec<Value> = calls.iter().map(tool_call_json).collect();
    Value::Array(logged).to_string()
}

fn tool_call_json(call: &NativeToolCall) -> Value {
    json!({
        "id": call.id,
        "name": call.name,
        "arguments": call.arguments,
    })
}

fn kind_label(kind: Option<ToolKind>) -> &'static str {
    let Some(known) = kind else {
        return UNKNOWN_KIND_LABEL;
    };
    match known {
        ToolKind::ResultInspection => "result_inspection",
        ToolKind::SchemaSearch => "schema_search",
        ToolKind::SchemaMetadata => "schema_metadata",
        ToolKind::MemorySearch => "memory_search",
        ToolKind::MemoryRead => "memory_read",
        ToolKind::MemoryWrite => "memory_write",
        ToolKind::DatabaseRead => "database_read",
        ToolKind::SessionContext => "session_context",
        ToolKind::Skill => "skill",
        ToolKind::RemoteDiscovery | ToolKind::Remote => REMOTE_KIND_LABEL,
    }
}
