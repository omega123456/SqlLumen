use std::time::Duration;

use super::events::TurnOutcome;
use super::session::TurnId;
use super::transcript::ReadSummary;
use crate::ai::tool_results::Completeness;
use crate::ai::tools::contracts::{ToolKind, ToolStatus};

const REMOTE_KIND_LABEL: &str = "remote";
const UNKNOWN_KIND_LABEL: &str = "unknown";

pub struct CallDiagnostics<'a> {
    pub turn: &'a TurnId,
    pub round: usize,
    pub kind: Option<ToolKind>,
    pub status: ToolStatus,
    pub elapsed: Duration,
    pub result_count: Option<usize>,
    pub sizes: ResultSizes,
    pub new_evidence: usize,
    pub reason_code: Option<&'static str>,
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
        tool_kind = kind_label(call.kind),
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
