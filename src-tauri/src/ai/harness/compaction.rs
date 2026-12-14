use std::collections::BTreeSet;
use std::sync::LazyLock;

use regex::Regex;
use tokio_util::sync::CancellationToken;

use super::budget::{ContextBudgets, estimate_request_tokens};
use super::events::CompactionMode;
use super::prompt::SUMMARY_HEADINGS;
use super::transcript::{ConversationInput, Transcript};
use crate::ai::provider::{
    ConversationItem, ModelProvider, ProviderErrorKind, ProviderRound, RoundDelta, RoundRequest,
    ToolChoice, ToolDefinition,
};
use crate::ai::tool_results::ResultReference;

static REFERENCE_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"res_[0-9a-fA-F]{32}").expect("reference pattern is valid"));
const REMOVED_REFERENCE: &str = "[unavailable reference]";
const SUMMARY_SYSTEM_PROMPT: &str = include_str!("../../../prompts/compaction-v1.md");

fn render_summary_request(transcript_text: &str, word_limit: usize) -> String {
    let headings = SUMMARY_HEADINGS.join("\n");
    let transcript = serde_json::Value::String(transcript_text.to_owned());
    format!(
        include_str!("../../../prompts/compaction-request-v1.md"),
        word_limit = word_limit,
        headings = headings,
        transcript = transcript,
    )
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CompactionOutcome {
    Ready,
    Cancelled,
    Failed,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CompactionState {
    pub transcript: Transcript,
    pub summary: Option<String>,
}

pub struct CompactionContext<'a> {
    pub provider: &'a dyn ModelProvider,
    pub system_prompt: &'a str,
    pub definitions: &'a [ToolDefinition],
    pub budgets: ContextBudgets,
    pub known_references: &'a BTreeSet<ResultReference>,
    pub cancellation: &'a CancellationToken,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CompactionReport {
    pub outcome: CompactionOutcome,
    pub mode: Option<CompactionMode>,
    pub messages_before: usize,
    pub messages_after: usize,
    pub evidence_replaced: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pressure {
    FitBudget,
    ProviderOverflow,
}

pub async fn compact_to_fit(
    context: &CompactionContext<'_>,
    state: &mut CompactionState,
) -> CompactionReport {
    compact(context, state, Pressure::FitBudget).await
}

pub async fn compact_for_overflow(
    context: &CompactionContext<'_>,
    state: &mut CompactionState,
) -> CompactionReport {
    compact(context, state, Pressure::ProviderOverflow).await
}

pub fn fits_budget(context: &CompactionContext<'_>, state: &CompactionState) -> bool {
    let conversation = state.transcript.to_conversation(&ConversationInput {
        system_prompt: context.system_prompt,
        summary: state.summary.as_deref(),
    });
    estimate_request_tokens(&conversation, context.definitions)
        <= context.budgets.compaction_trigger
}

async fn compact(
    context: &CompactionContext<'_>,
    state: &mut CompactionState,
    pressure: Pressure,
) -> CompactionReport {
    let baseline = Baseline::of(state);
    let needs_shrink = pressure == Pressure::ProviderOverflow || !fits_budget(context, state);
    if !needs_shrink {
        return baseline.report(state, CompactionStep::unchanged(CompactionOutcome::Ready));
    }
    let summarised = summarise_earlier_exchanges(context, state).await;
    if summarised == SummaryAttempt::Cancelled {
        return baseline.report(
            state,
            CompactionStep::unchanged(CompactionOutcome::Cancelled),
        );
    }
    let summary_fits = summarised == SummaryAttempt::Applied && fits_budget(context, state);
    if summary_fits {
        let step = CompactionStep {
            outcome: CompactionOutcome::Ready,
            mode: Some(CompactionMode::Summarised),
        };
        return baseline.report(state, step);
    }
    let step = trimming_step(trim_until_fit(context, state));
    baseline.report(state, step)
}

struct CompactionStep {
    outcome: CompactionOutcome,
    mode: Option<CompactionMode>,
}

impl CompactionStep {
    fn unchanged(outcome: CompactionOutcome) -> Self {
        Self {
            outcome,
            mode: None,
        }
    }
}

fn trimming_step(fits_after_trimming: bool) -> CompactionStep {
    if fits_after_trimming {
        return CompactionStep {
            outcome: CompactionOutcome::Ready,
            mode: Some(CompactionMode::Trimmed),
        };
    }
    CompactionStep {
        outcome: CompactionOutcome::Failed,
        mode: Some(CompactionMode::Failed),
    }
}

struct Baseline {
    messages_before: usize,
    evidence_before: usize,
}

impl Baseline {
    fn of(state: &CompactionState) -> Self {
        Self {
            messages_before: state.transcript.message_count(),
            evidence_before: state.transcript.evidence_size(),
        }
    }

    fn report(&self, state: &CompactionState, step: CompactionStep) -> CompactionReport {
        CompactionReport {
            outcome: step.outcome,
            mode: step.mode,
            messages_before: self.messages_before,
            messages_after: state.transcript.message_count(),
            evidence_replaced: state.transcript.evidence_size() < self.evidence_before,
        }
    }
}

fn trim_until_fit(context: &CompactionContext<'_>, state: &mut CompactionState) -> bool {
    let mut shrank_once = false;
    loop {
        if shrank_once && fits_budget(context, state) {
            return true;
        }
        let shrank = state.transcript.stub_oldest_intact_result()
            || state.transcript.drop_oldest_exchange()
            || state.transcript.drop_oldest_current_turn();
        if !shrank {
            return shrank_once && fits_budget(context, state);
        }
        shrank_once = true;
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SummaryAttempt {
    Applied,
    Skipped,
    Cancelled,
}

async fn summarise_earlier_exchanges(
    context: &CompactionContext<'_>,
    state: &mut CompactionState,
) -> SummaryAttempt {
    let Some(earlier_text) = state
        .transcript
        .render_earlier_exchanges(state.summary.as_deref())
    else {
        return SummaryAttempt::Skipped;
    };
    let request = RoundRequest {
        conversation: vec![
            ConversationItem::System {
                text: SUMMARY_SYSTEM_PROMPT.trim().to_string(),
            },
            ConversationItem::User {
                text: render_summary_request(&earlier_text, context.budgets.summary_word_limit),
            },
        ],
        tools: Vec::new(),
        tool_choice: ToolChoice::Auto,
        max_output_tokens: u32::try_from(context.budgets.summary_max_tokens()).unwrap_or(u32::MAX),
    };
    let input_tokens = estimate_request_tokens(&request.conversation, &request.tools);
    let total_tokens = input_tokens.saturating_add(context.budgets.summary_max_tokens());
    if total_tokens > context.budgets.context_window {
        return SummaryAttempt::Skipped;
    }
    let mut ignore_delta = |_delta: RoundDelta<'_>| {};
    let round = ProviderRound {
        request: &request,
        cancellation: context.cancellation,
        on_delta: &mut ignore_delta,
    };
    let output = match context.provider.stream_round(round).await {
        Ok(output) => output,
        Err(error) if error.kind == ProviderErrorKind::Cancelled => {
            return SummaryAttempt::Cancelled;
        }
        Err(error) => {
            tracing::warn!(kind = ?error.kind, "assistant summary request failed; trimming instead");
            return SummaryAttempt::Skipped;
        }
    };
    if !output.tool_calls.is_empty() {
        return SummaryAttempt::Skipped;
    }
    let limits = SummaryLimits {
        word_limit: context.budgets.summary_word_limit,
        known_references: context.known_references,
    };
    let Some(summary) = validate_summary(&output.text, &limits) else {
        return SummaryAttempt::Skipped;
    };
    state.transcript.drop_earlier_exchanges();
    state.summary = Some(summary);
    SummaryAttempt::Applied
}

pub struct SummaryLimits<'a> {
    pub word_limit: usize,
    pub known_references: &'a BTreeSet<ResultReference>,
}

pub fn validate_summary(raw: &str, limits: &SummaryLimits<'_>) -> Option<String> {
    let cleaned = strip_unknown_references(raw.trim(), limits.known_references);
    let cleaned = cleaned.trim();
    if cleaned.is_empty() || !has_headings_in_order(cleaned) {
        return None;
    }
    if cleaned.split_whitespace().count() > limits.word_limit {
        return None;
    }
    Some(cleaned.to_string())
}

pub fn strip_unknown_references(
    text: &str,
    known_references: &BTreeSet<ResultReference>,
) -> String {
    REFERENCE_PATTERN
        .replace_all(text, |captures: &regex::Captures<'_>| {
            reference_replacement(&captures[0], known_references)
        })
        .into_owned()
}

fn reference_replacement(token: &str, known_references: &BTreeSet<ResultReference>) -> String {
    let known = ResultReference::parse(token)
        .is_some_and(|reference| known_references.contains(&reference));
    if known {
        return token.to_string();
    }
    REMOVED_REFERENCE.to_string()
}

fn has_headings_in_order(summary: &str) -> bool {
    let headings = summary
        .lines()
        .map(str::trim)
        .filter(|line| SUMMARY_HEADINGS.contains(line));
    headings.eq(SUMMARY_HEADINGS)
}
