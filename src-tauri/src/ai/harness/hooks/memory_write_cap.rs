use super::{CandidateCall, HarnessHook, PreToolContext, PreToolDecision};
use crate::ai::tools::contracts::ToolKind;
use crate::ai::tools::memory::{DELETE_MEMORY_TOOL, EDIT_MEMORY_TOOL, SAVE_MEMORY_TOOL};

pub const MAX_MEMORY_WRITES_PER_TURN: usize = 3;

pub struct MemoryWriteCapHook;

pub fn is_memory_write_tool(tool: &str) -> bool {
    matches!(
        tool,
        SAVE_MEMORY_TOOL | EDIT_MEMORY_TOOL | DELETE_MEMORY_TOOL
    )
}

impl HarnessHook for MemoryWriteCapHook {
    fn reason_code(&self) -> &'static str {
        "memory_write_cap"
    }

    fn before_call(
        &self,
        call: &CandidateCall<'_>,
        context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        if call.kind != ToolKind::MemoryWrite {
            return PreToolDecision::Allow;
        }
        let prior_in_exchange = context.transcript.memory_write_count_in_current_exchange();
        let earlier_in_round = context
            .earlier_in_round
            .iter()
            .filter(|earlier| is_memory_write_tool(&earlier.tool))
            .count();
        if prior_in_exchange + earlier_in_round < MAX_MEMORY_WRITES_PER_TURN {
            return PreToolDecision::Allow;
        }
        PreToolDecision::Deny(format!(
            "At most {MAX_MEMORY_WRITES_PER_TURN} memory changes are allowed per turn. Answer the user now."
        ))
    }
}
