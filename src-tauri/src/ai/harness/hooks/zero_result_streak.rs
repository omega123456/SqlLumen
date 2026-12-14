use super::{BatchResult, HarnessHook, Observation, PostRoundDecision};

pub const ZERO_RESULT_STREAK_LIMIT: usize = 3;

#[derive(Default)]
pub struct ZeroResultStreakHook {
    empty_searches_in_a_row: Vec<String>,
}

impl HarnessHook for ZeroResultStreakHook {
    fn reason_code(&self) -> &'static str {
        "zero_result_streak"
    }

    fn after_round(&mut self, batch: &mut [BatchResult]) -> PostRoundDecision {
        for result in batch.iter() {
            self.observe(&result.observation);
        }
        if self.empty_searches_in_a_row.len() < ZERO_RESULT_STREAK_LIMIT {
            return PostRoundDecision::Continue;
        }
        PostRoundDecision::Answer
    }

    fn on_evidence_replaced(&mut self) {
        self.empty_searches_in_a_row.clear();
    }
}

impl ZeroResultStreakHook {
    fn observe(&mut self, observation: &Observation) {
        let Observation::Search {
            request,
            result_count,
            ..
        } = observation
        else {
            return;
        };
        if *result_count > 0 {
            self.empty_searches_in_a_row.clear();
            return;
        }
        let key = format!("{}\n{}", request.scope, request.query.to_lowercase());
        if !self.empty_searches_in_a_row.contains(&key) {
            self.empty_searches_in_a_row.push(key);
        }
    }
}
