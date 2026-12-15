use serde::Serialize;

use super::budget::{ContextBudgets, TokenCalibration, TokenEstimator};
use super::events::CompactionMode;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CompactionReason {
    Budget,
    ProviderOverflow,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactionRecord {
    pub mode: CompactionMode,
    pub reason: CompactionReason,
    pub messages_before: usize,
    pub messages_after: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextUsage {
    pub input_tokens: usize,
    pub summary_point_tokens: usize,
    pub reply_reserve_tokens: usize,
    pub context_window_tokens: usize,
    pub estimated: bool,
}

pub struct RoundMeasurement<'a> {
    pub budgets: &'a ContextBudgets,
    pub reported_tokens: Option<usize>,
    pub estimated_tokens: usize,
    pub uncalibrated_tokens: usize,
}

impl RoundMeasurement<'_> {
    fn usage(&self) -> ContextUsage {
        ContextUsage {
            input_tokens: self.reported_tokens.unwrap_or(self.estimated_tokens),
            summary_point_tokens: self.budgets.compaction_trigger,
            reply_reserve_tokens: self.budgets.reply_reserve,
            context_window_tokens: self.budgets.context_window,
            estimated: self.reported_tokens.is_none(),
        }
    }

    fn calibration(&self) -> Option<TokenCalibration> {
        self.reported_tokens.map(|reported| TokenCalibration {
            reported,
            estimated: self.uncalibrated_tokens,
        })
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatContext {
    pub usage: Option<ContextUsage>,
    pub compaction: Option<CompactionRecord>,
    #[serde(skip)]
    calibration: Option<TokenCalibration>,
}

impl ChatContext {
    pub fn estimator(&self) -> TokenEstimator {
        TokenEstimator {
            calibration: self.calibration,
        }
    }

    pub fn after_round(&self, measurement: &RoundMeasurement<'_>) -> Self {
        Self {
            usage: Some(measurement.usage()),
            compaction: self
                .compaction
                .filter(|record| record.mode != CompactionMode::Failed),
            calibration: measurement.calibration().or(self.calibration),
        }
    }

    pub fn after_compaction(&self, record: CompactionRecord) -> Self {
        Self {
            usage: self.usage,
            compaction: Some(record),
            calibration: self.calibration,
        }
    }
}
