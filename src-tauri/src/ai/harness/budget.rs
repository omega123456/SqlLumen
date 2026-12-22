use crate::ai::provider::{ConversationItem, Thinking, ToolDefinition};
use crate::ai::tool_results::INSPECTION_LIMIT_BYTES;

pub const DEFAULT_ROUND_LIMIT: usize = 25;
pub const MIN_ROUND_LIMIT: usize = 5;
pub const MAX_ROUND_LIMIT: usize = 100;
pub const DEFAULT_MAX_CALLS_PER_ROUND: usize = 5;
pub const DEFAULT_CONTEXT_WINDOW_TOKENS: usize = 32_768;
pub const MIN_CONTEXT_WINDOW_TOKENS: usize = 4_096;
pub const MAX_ANSWER_RESERVE_TOKENS: usize = 16_384;
pub const ANSWER_RESERVE_WINDOW_DIVISOR: usize = 8;
pub const THINKING_RESERVE_WINDOW_DIVISOR: usize = 4;
pub const SUMMARY_WINDOW_DIVISOR: usize = 12;
pub const MIN_SUMMARY_WORDS: usize = 120;
pub const WORDS_PER_TOKEN_NUMERATOR: usize = 3;
pub const WORDS_PER_TOKEN_DENOMINATOR: usize = 4;
pub const TOKENS_PER_CHARACTER_NUMERATOR: usize = 2;
pub const TOKENS_PER_CHARACTER_DENOMINATOR: usize = 7;
pub const BYTES_PER_TOKEN: usize = 3;
pub const RESULT_HEADROOM_NUMERATOR: usize = 4;
pub const RESULT_HEADROOM_DENOMINATOR: usize = 5;
pub const PER_MESSAGE_OVERHEAD_TOKENS: usize = 4;
pub const MIN_CALIBRATION_PERCENT: usize = 50;
pub const MAX_CALIBRATION_PERCENT: usize = 200;
const UNCHANGED_PERCENT: usize = 100;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HarnessLimits {
    pub round_limit: usize,
    pub max_calls_per_round: usize,
}

impl Default for HarnessLimits {
    fn default() -> Self {
        Self {
            round_limit: DEFAULT_ROUND_LIMIT,
            max_calls_per_round: DEFAULT_MAX_CALLS_PER_ROUND,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ContextBudgets {
    pub context_window: usize,
    pub reply_reserve: usize,
    pub compaction_trigger: usize,
    pub summary_word_limit: usize,
    pub fixed_overhead: usize,
    pub per_tool_result_bytes: usize,
}

pub struct BudgetInput<'a> {
    pub context_window: usize,
    pub thinking: Thinking,
    pub system_prompt: &'a str,
    pub definitions: &'a [ToolDefinition],
}

impl ContextBudgets {
    pub fn derive(input: &BudgetInput<'_>) -> Self {
        let context_window = input.context_window.max(MIN_CONTEXT_WINDOW_TOKENS);
        let reply_reserve = reply_reserve_tokens(context_window, input.thinking);
        let fixed_overhead =
            estimate_tokens(input.system_prompt) + estimate_definitions_tokens(input.definitions);
        let compaction_trigger = context_window.saturating_sub(reply_reserve);
        let available = compaction_trigger.saturating_sub(fixed_overhead);
        let per_call_tokens = available / DEFAULT_MAX_CALLS_PER_ROUND * RESULT_HEADROOM_NUMERATOR
            / RESULT_HEADROOM_DENOMINATOR;
        Self {
            context_window,
            reply_reserve,
            compaction_trigger,
            summary_word_limit: summary_word_budget(context_window),
            fixed_overhead,
            per_tool_result_bytes: (per_call_tokens * BYTES_PER_TOKEN).min(INSPECTION_LIMIT_BYTES),
        }
    }

    pub fn summary_max_tokens(&self) -> usize {
        self.summary_word_limit * WORDS_PER_TOKEN_DENOMINATOR / WORDS_PER_TOKEN_NUMERATOR
    }

    pub fn summary_output_cap(&self, input_tokens: usize) -> Option<usize> {
        let smallest_cap = self.summary_max_tokens();
        let largest_cap = self.reply_reserve.max(smallest_cap);
        [largest_cap, smallest_cap]
            .into_iter()
            .find(|cap| input_tokens.saturating_add(*cap) <= self.context_window)
    }
}

pub fn effective_thinking(context_window: usize, requested: Thinking) -> Thinking {
    if !requested.is_on() {
        return Thinking::OFF;
    }
    let thinking_ceiling = context_window / THINKING_RESERVE_WINDOW_DIVISOR;
    Thinking {
        level: requested.level,
        budget_tokens: requested.budget_tokens.min(thinking_ceiling),
    }
}

pub fn answer_reserve_tokens(context_window: usize) -> usize {
    (context_window / ANSWER_RESERVE_WINDOW_DIVISOR).min(MAX_ANSWER_RESERVE_TOKENS)
}

pub fn reply_reserve_tokens(context_window: usize, requested: Thinking) -> usize {
    let thinking = effective_thinking(context_window, requested);
    answer_reserve_tokens(context_window) + thinking.budget_tokens
}

pub fn summary_word_budget(context_window: usize) -> usize {
    let words = context_window / SUMMARY_WINDOW_DIVISOR * WORDS_PER_TOKEN_NUMERATOR
        / WORDS_PER_TOKEN_DENOMINATOR;
    words.max(MIN_SUMMARY_WORDS)
}

pub fn estimate_tokens(text: &str) -> usize {
    let characters = text.chars().count();
    (characters * TOKENS_PER_CHARACTER_NUMERATOR).div_ceil(TOKENS_PER_CHARACTER_DENOMINATOR)
}

pub fn estimate_definitions_tokens(definitions: &[ToolDefinition]) -> usize {
    definitions
        .iter()
        .map(|definition| estimate_tokens(&definition.chat_json().to_string()))
        .sum()
}

pub fn estimate_conversation_tokens(conversation: &[ConversationItem]) -> usize {
    conversation.iter().map(estimate_item_tokens).sum()
}

fn estimate_item_tokens(item: &ConversationItem) -> usize {
    let content_tokens = match item {
        ConversationItem::System { text } | ConversationItem::User { text } => {
            estimate_tokens(text)
        }
        ConversationItem::Assistant { text, tool_calls } => {
            let text_tokens = text.as_deref().map_or(0, estimate_tokens);
            let call_tokens: usize = tool_calls
                .iter()
                .map(|call| estimate_tokens(&call.name) + estimate_tokens(&call.arguments_text()))
                .sum();
            text_tokens + call_tokens
        }
        ConversationItem::ToolResult { content, .. } => estimate_tokens(content),
    };
    content_tokens + PER_MESSAGE_OVERHEAD_TOKENS
}

pub fn estimate_request_tokens(
    conversation: &[ConversationItem],
    definitions: &[ToolDefinition],
) -> usize {
    estimate_conversation_tokens(conversation) + estimate_definitions_tokens(definitions)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TokenCalibration {
    pub reported: usize,
    pub estimated: usize,
}

impl TokenCalibration {
    fn percent(&self) -> usize {
        if self.estimated == 0 {
            return UNCHANGED_PERCENT;
        }
        let measured = self.reported.saturating_mul(UNCHANGED_PERCENT) / self.estimated;
        measured.clamp(MIN_CALIBRATION_PERCENT, MAX_CALIBRATION_PERCENT)
    }

    pub fn apply(&self, estimate: usize) -> usize {
        estimate
            .saturating_mul(self.percent())
            .div_ceil(UNCHANGED_PERCENT)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TokenEstimator {
    pub calibration: Option<TokenCalibration>,
}

impl TokenEstimator {
    pub fn request_tokens(
        &self,
        conversation: &[ConversationItem],
        definitions: &[ToolDefinition],
    ) -> usize {
        self.calibrate(estimate_request_tokens(conversation, definitions))
    }

    pub fn calibrate(&self, estimate: usize) -> usize {
        self.calibration
            .map_or(estimate, |calibration| calibration.apply(estimate))
    }
}
