mod call_cap;
pub mod database_safety;
mod memory_review;
mod memory_write_cap;
mod query_size;
mod repeat_call;
mod search_stall;
mod search_syntax;
mod tool_error_retry;
mod zero_result_narrowing;
mod zero_result_streak;

use serde_json::Value;

use super::budget::HarnessLimits;
use super::events::{ModelPhase, TurnOutcome};
use super::transcript::{ToolResultRecord, Transcript};
use crate::ai::tools::contracts::{
    SearchRequest, ToolKind, ToolOutcome, ToolStatus, ValidatedInput,
};

pub use call_cap::CallCapHook;
pub use database_safety::{DatabaseSafetyHook, SafetyRequest};
pub use memory_review::{MEMORY_REVIEW_REASON_CODE, MEMORY_REVIEW_TOOL, MemoryReviewHook};
pub use memory_write_cap::{MAX_MEMORY_WRITES_PER_TURN, MemoryWriteCapHook, is_memory_write_tool};
pub use query_size::{MAX_SEARCH_QUERY_CHARS, MAX_SEARCH_TERMS, QuerySizeHook};
pub use repeat_call::RepeatCallHook;
pub use search_stall::{
    INVALID_ROUNDS_BEFORE_ANSWER, STALL_ANSWER_AFTER, STALL_WARN_AFTER, SearchStallHook,
};
pub use search_syntax::SearchSyntaxHook;
pub use tool_error_retry::{FAILURES_BEFORE_NOTICE, ToolErrorRetryHook};
pub use zero_result_narrowing::ZeroResultNarrowingHook;
pub use zero_result_streak::{ZERO_RESULT_STREAK_LIMIT, ZeroResultStreakHook};

const NOTICE_SEPARATOR: &str = "\n\n";

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Observation {
    Search {
        request: SearchRequest,
        result_count: usize,
        evidence: Vec<String>,
    },
    Evidence {
        evidence: Vec<String>,
    },
    Refused,
    InvalidRequest,
    Failure,
}

pub struct ObservedCall<'a> {
    pub tool: &'a str,
    pub kind: Option<ToolKind>,
    pub input: Option<&'a ValidatedInput>,
    pub outcome: &'a ToolOutcome,
}

impl Observation {
    pub fn from_call(call: &ObservedCall<'_>) -> Self {
        match call.outcome.status {
            ToolStatus::Completed => completed_observation(call),
            ToolStatus::Denied
            | ToolStatus::Rejected
            | ToolStatus::Cancelled
            | ToolStatus::Invalidated => Self::Refused,
            ToolStatus::Failed if call.input.is_none() => Self::InvalidRequest,
            ToolStatus::Failed | ToolStatus::TimedOut | ToolStatus::Unavailable => Self::Failure,
        }
    }

    pub fn evidence(&self) -> &[String] {
        match self {
            Self::Search { evidence, .. } | Self::Evidence { evidence } => evidence,
            Self::Refused | Self::InvalidRequest | Self::Failure => &[],
        }
    }
}

fn completed_observation(call: &ObservedCall<'_>) -> Observation {
    let evidence = evidence_keys(call);
    let search = call.input.and_then(|validated| validated.search.clone());
    let Some(request) = search else {
        return Observation::Evidence { evidence };
    };
    let Some(result_count) = call.outcome.result_count else {
        return Observation::Evidence { evidence };
    };
    let found_nothing = result_count == 0;
    Observation::Search {
        request,
        result_count,
        evidence: evidence_unless_nothing_found(found_nothing, evidence),
    }
}

fn evidence_unless_nothing_found(found_nothing: bool, evidence: Vec<String>) -> Vec<String> {
    if found_nothing {
        return Vec::new();
    }
    evidence
}

fn evidence_keys(call: &ObservedCall<'_>) -> Vec<String> {
    if !call.outcome.evidence.is_empty() {
        return call.outcome.evidence.clone();
    }
    if call.kind == Some(ToolKind::DatabaseRead) {
        return Vec::new();
    }
    let canonical_key = call
        .input
        .map(|validated| validated.canonical_key.as_str())
        .unwrap_or_default();
    vec![format!("{}:{canonical_key}", call.tool)]
}

pub struct BatchResult {
    pub record: ToolResultRecord,
    pub observation: Observation,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PreToolDecision {
    Allow,
    Deny(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PostRoundDecision {
    Continue,
    Notice(String),
    Stalled { notices: Vec<String> },
    Answer,
}

pub struct CandidateCall<'a> {
    pub tool: &'a str,
    pub kind: ToolKind,
    pub arguments: &'a Value,
    pub input: &'a ValidatedInput,
    pub position: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AcceptedCall {
    pub tool: String,
    pub canonical_key: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HookPhase {
    Investigating,
    TurnEnd(&'static str),
}

pub struct PreToolContext<'a> {
    pub transcript: &'a Transcript,
    pub earlier_in_round: &'a [AcceptedCall],
    pub limits: &'a HarnessLimits,
    pub phase: HookPhase,
}

pub struct TurnEndContext<'a> {
    pub transcript: &'a Transcript,
    pub outcome: TurnOutcome,
    pub has_earlier_summary: bool,
    pub offered_kinds: &'a [ToolKind],
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TurnEndPrompt {
    pub tool: &'static str,
    pub payload: String,
    pub phase: ModelPhase,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TurnEndDecision {
    Finish,
    Continue(TurnEndPrompt),
}

pub const SAFETY_REASON_CODE: &str = "database_safety";

pub struct Screening {
    pub decision: PreToolDecision,
    pub reason_code: Option<&'static str>,
}

pub trait HarnessHook: Send + Sync {
    fn reason_code(&self) -> &'static str;

    fn before_call(
        &self,
        _call: &CandidateCall<'_>,
        _context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        PreToolDecision::Allow
    }

    fn after_round(&mut self, _batch: &mut [BatchResult]) -> PostRoundDecision {
        PostRoundDecision::Continue
    }

    fn on_evidence_replaced(&mut self) {}

    fn on_turn_end(&mut self, _context: &TurnEndContext<'_>) -> TurnEndDecision {
        TurnEndDecision::Finish
    }
}

pub struct HookSet {
    safety: DatabaseSafetyHook,
    optional: Vec<Box<dyn HarnessHook>>,
}

impl HookSet {
    pub fn new(optional: Vec<Box<dyn HarnessHook>>) -> Self {
        Self {
            safety: DatabaseSafetyHook,
            optional,
        }
    }

    pub fn standard() -> Self {
        Self::new(vec![
            Box::new(CallCapHook),
            Box::new(MemoryWriteCapHook),
            Box::new(MemoryReviewHook),
            Box::new(RepeatCallHook),
            Box::new(SearchSyntaxHook),
            Box::new(QuerySizeHook),
            Box::new(ZeroResultNarrowingHook::default()),
            Box::new(ZeroResultStreakHook::default()),
            Box::new(ToolErrorRetryHook::default()),
            Box::new(SearchStallHook::default()),
        ])
    }

    pub fn screen(&self, request: &SafetyRequest<'_>) -> PreToolDecision {
        self.safety.screen(request)
    }

    pub fn before_call(
        &self,
        call: &CandidateCall<'_>,
        context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        self.screen_call(call, context).decision
    }

    pub fn screen_call(&self, call: &CandidateCall<'_>, context: &PreToolContext<'_>) -> Screening {
        let safety_request = SafetyRequest {
            tool: call.tool,
            kind: Some(call.kind),
            arguments: call.arguments,
        };
        let safety = self.safety.screen(&safety_request);
        if safety != PreToolDecision::Allow {
            return Screening {
                decision: safety,
                reason_code: Some(SAFETY_REASON_CODE),
            };
        }
        let denial = self.optional.iter().find_map(|hook| {
            let decision = hook.before_call(call, context);
            let denied = decision != PreToolDecision::Allow;
            denied.then(|| Screening {
                decision,
                reason_code: Some(hook.reason_code()),
            })
        });
        denial.unwrap_or(Screening {
            decision: PreToolDecision::Allow,
            reason_code: None,
        })
    }

    pub fn after_round(&mut self, batch: &mut [BatchResult]) -> PostRoundDecision {
        let decisions: Vec<PostRoundDecision> = self
            .optional
            .iter_mut()
            .map(|hook| hook.after_round(batch))
            .collect();
        combine_post_round(decisions)
    }

    pub fn on_evidence_replaced(&mut self) {
        for hook in &mut self.optional {
            hook.on_evidence_replaced();
        }
    }

    /// First hook that asks to continue wins; called at most once per turn.
    pub fn on_turn_end(
        &mut self,
        context: &TurnEndContext<'_>,
    ) -> Option<(&'static str, TurnEndPrompt)> {
        self.optional
            .iter_mut()
            .find_map(|hook| turn_end_choice(hook.as_mut(), context))
    }
}

fn turn_end_choice(
    hook: &mut dyn HarnessHook,
    context: &TurnEndContext<'_>,
) -> Option<(&'static str, TurnEndPrompt)> {
    match hook.on_turn_end(context) {
        TurnEndDecision::Continue(prompt) => Some((hook.reason_code(), prompt)),
        TurnEndDecision::Finish => None,
    }
}

fn combine_post_round(decisions: Vec<PostRoundDecision>) -> PostRoundDecision {
    if decisions.contains(&PostRoundDecision::Answer) {
        return PostRoundDecision::Answer;
    }
    let stalled = decisions
        .iter()
        .any(|decision| matches!(decision, PostRoundDecision::Stalled { .. }));
    let notices: Vec<String> = decisions.into_iter().flat_map(decision_notices).collect();
    if stalled {
        return PostRoundDecision::Stalled { notices };
    }
    if notices.is_empty() {
        return PostRoundDecision::Continue;
    }
    PostRoundDecision::Notice(notices.join(NOTICE_SEPARATOR))
}

fn decision_notices(decision: PostRoundDecision) -> Vec<String> {
    match decision {
        PostRoundDecision::Notice(text) => vec![text],
        PostRoundDecision::Stalled { notices } => notices,
        PostRoundDecision::Continue | PostRoundDecision::Answer => Vec::new(),
    }
}

pub fn join_notices(notices: &[String]) -> String {
    notices.join(NOTICE_SEPARATOR)
}

pub(crate) fn search_terms(query: &str) -> Vec<String> {
    query
        .split_whitespace()
        .map(|term| term.to_lowercase())
        .collect()
}
