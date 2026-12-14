use super::{CandidateCall, HarnessHook, PreToolContext, PreToolDecision};

pub struct RepeatCallHook;

impl HarnessHook for RepeatCallHook {
    fn reason_code(&self) -> &'static str {
        "repeat_call"
    }

    fn before_call(
        &self,
        call: &CandidateCall<'_>,
        context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        let key = call.input.canonical_key.as_str();
        if context.transcript.has_final_refusal(call.tool, key) {
            return PreToolDecision::Deny(format!(
                "The same {} request was already rejected, denied or cancelled. It will not be repeated; continue without it or explain the limitation.",
                call.tool
            ));
        }
        let repeats_this_round = context
            .earlier_in_round
            .iter()
            .any(|earlier| earlier.tool == call.tool && earlier.canonical_key == key);
        if repeats_this_round {
            return PreToolDecision::Deny(format!(
                "You already called {} with this input in this round. Use that call's result.",
                call.tool
            ));
        }
        if context.transcript.has_intact_call(call.tool, key) {
            return PreToolDecision::Deny(format!(
                "You already called {} with this input. Its result is earlier in the conversation.",
                call.tool
            ));
        }
        PreToolDecision::Allow
    }
}
