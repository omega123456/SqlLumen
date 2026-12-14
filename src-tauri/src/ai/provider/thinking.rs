use serde::{Deserialize, Serialize};

pub const MIN_THINKING_BUDGET_TOKENS: usize = 1_024;
pub const MAX_THINKING_BUDGET_TOKENS: usize = 131_072;
pub const LOW_THINKING_BUDGET_TOKENS: usize = 1_024;
pub const MEDIUM_THINKING_BUDGET_TOKENS: usize = 4_096;
pub const HIGH_THINKING_BUDGET_TOKENS: usize = 8_192;
pub const XHIGH_THINKING_BUDGET_TOKENS: usize = 16_384;
pub const DEFAULT_REASONING_LEVEL: ReasoningLevel = ReasoningLevel::Medium;

const INVALID_BUDGET_MESSAGE: &str =
    "Thinking budget must be a whole number from 1,024 to 131,072.";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReasoningLevel {
    None,
    Low,
    #[default]
    Medium,
    High,
    Xhigh,
}

impl ReasoningLevel {
    pub const ALL: [Self; 5] = [Self::None, Self::Low, Self::Medium, Self::High, Self::Xhigh];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
            Self::Xhigh => "xhigh",
        }
    }

    pub fn from_stored(stored: &str) -> Option<Self> {
        let trimmed = stored.trim();
        Self::ALL
            .into_iter()
            .find(|level| level.as_str() == trimmed)
    }

    pub fn default_budget_tokens(self) -> usize {
        match self {
            Self::None => 0,
            Self::Low => LOW_THINKING_BUDGET_TOKENS,
            Self::Medium => MEDIUM_THINKING_BUDGET_TOKENS,
            Self::High => HIGH_THINKING_BUDGET_TOKENS,
            Self::Xhigh => XHIGH_THINKING_BUDGET_TOKENS,
        }
    }

    pub fn budget_tokens(self, budget_override: Option<usize>) -> usize {
        if !self.is_on() {
            return 0;
        }
        budget_override.unwrap_or(self.default_budget_tokens())
    }

    pub fn is_on(self) -> bool {
        self != Self::None
    }

    pub fn widely_supported(self) -> Self {
        match self {
            Self::Xhigh => Self::High,
            other => other,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Thinking {
    pub level: ReasoningLevel,
    pub budget_tokens: usize,
}

impl Thinking {
    pub const OFF: Self = Self {
        level: ReasoningLevel::None,
        budget_tokens: 0,
    };

    pub fn from_level(level: ReasoningLevel, budget_override: Option<usize>) -> Self {
        Self {
            level,
            budget_tokens: level.budget_tokens(budget_override),
        }
    }

    pub fn is_on(self) -> bool {
        self.level.is_on()
    }

    pub fn widely_supported(self) -> Self {
        Self {
            level: self.level.widely_supported(),
            budget_tokens: self.budget_tokens,
        }
    }
}

pub fn parse_budget_override(raw: &str) -> Result<Option<usize>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let parsed = trimmed
        .parse::<usize>()
        .map_err(|_| INVALID_BUDGET_MESSAGE.to_string())?;
    let in_range = (MIN_THINKING_BUDGET_TOKENS..=MAX_THINKING_BUDGET_TOKENS).contains(&parsed);
    if !in_range {
        return Err(INVALID_BUDGET_MESSAGE.to_string());
    }
    Ok(Some(parsed))
}
