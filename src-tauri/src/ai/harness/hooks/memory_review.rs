use serde_json::json;

use super::memory_write_cap::MAX_MEMORY_WRITES_PER_TURN;
use super::{
    CandidateCall, HarnessHook, HookPhase, PreToolContext, PreToolDecision, TurnEndContext,
    TurnEndDecision, TurnEndPrompt,
};
use crate::ai::harness::environment::{CURRENT_CONTEXT_TOOL, escape_markup};
use crate::ai::harness::events::{ModelPhase, TurnOutcome};
use crate::ai::harness::transcript::TranscriptTurn;
use crate::ai::tools::contracts::ToolKind;
use crate::ai::tools::memory::{
    DELETE_MEMORY_TOOL, EDIT_MEMORY_TOOL, READ_MEMORY_TOOL, SAVE_MEMORY_TOOL, SEARCH_MEMORIES_TOOL,
};

pub const MEMORY_REVIEW_TOOL: &str = "memory_review";
pub const MEMORY_REVIEW_REASON_CODE: &str = "memory_review";

const NON_MEMORY_DENIAL: &str =
    "Only save_memory, edit_memory or delete_memory are allowed during memory review.";

pub struct MemoryReviewHook;

impl HarnessHook for MemoryReviewHook {
    fn reason_code(&self) -> &'static str {
        MEMORY_REVIEW_REASON_CODE
    }

    fn before_call(
        &self,
        call: &CandidateCall<'_>,
        context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        if context.phase != HookPhase::TurnEnd(MEMORY_REVIEW_REASON_CODE) {
            return PreToolDecision::Allow;
        }
        if call.kind == ToolKind::MemoryWrite {
            return PreToolDecision::Allow;
        }
        PreToolDecision::Deny(NON_MEMORY_DENIAL.to_string())
    }

    fn on_turn_end(&mut self, context: &TurnEndContext<'_>) -> TurnEndDecision {
        if !qualifies_for_memory_review(context) {
            return TurnEndDecision::Finish;
        }
        TurnEndDecision::Continue(TurnEndPrompt {
            tool: MEMORY_REVIEW_TOOL,
            payload: render_memory_review_payload(),
            phase: ModelPhase::ReviewingMemories,
        })
    }
}

fn qualifies_for_memory_review(context: &TurnEndContext<'_>) -> bool {
    let valid_outcome = matches!(
        context.outcome,
        TurnOutcome::Answered | TurnOutcome::EvidenceExhausted
    );
    if !valid_outcome {
        return false;
    }
    if !context.offered_kinds.contains(&ToolKind::MemoryWrite) {
        return false;
    }
    if context.transcript.memory_write_count_in_current_exchange() > 0 {
        return false;
    }
    let is_follow_up =
        context.transcript.earlier_exchange_count() > 0 || context.has_earlier_summary;
    is_follow_up || has_investigation_tool_call(context)
}

fn has_investigation_tool_call(context: &TurnEndContext<'_>) -> bool {
    let Some(exchange) = context.transcript.current_exchange() else {
        return false;
    };
    exchange.turns.iter().any(turn_has_investigation_call)
}

fn turn_has_investigation_call(turn: &TranscriptTurn) -> bool {
    let TranscriptTurn::ToolRound { calls, .. } = turn else {
        return false;
    };
    calls
        .iter()
        .any(|call| !is_memory_or_session_context_tool(&call.tool))
}

fn is_memory_or_session_context_tool(tool: &str) -> bool {
    matches!(
        tool,
        READ_MEMORY_TOOL
            | SEARCH_MEMORIES_TOOL
            | SAVE_MEMORY_TOOL
            | EDIT_MEMORY_TOOL
            | DELETE_MEMORY_TOOL
            | CURRENT_CONTEXT_TOOL
    )
}

fn render_memory_review_payload() -> String {
    let payload = json!({
        "event": "turnEnd",
        "review": "memory",
        "writeLimit": MAX_MEMORY_WRITES_PER_TURN,
    });
    escape_markup(&payload.to_string())
}
