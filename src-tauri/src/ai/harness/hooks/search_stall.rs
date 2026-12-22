use std::collections::HashSet;

use super::{BatchResult, HarnessHook, Observation, PostRoundDecision};

pub const STALL_WARN_AFTER: usize = 2;
pub const STALL_ANSWER_AFTER: usize = 4;
pub const INVALID_ROUNDS_BEFORE_ANSWER: usize = 6;

#[derive(Default)]
pub struct SearchStallHook {
    seen_evidence: HashSet<String>,
    rounds_without_progress: usize,
    invalid_rounds: usize,
}

impl HarnessHook for SearchStallHook {
    fn reason_code(&self) -> &'static str {
        "search_stall"
    }

    fn after_round(&mut self, batch: &mut [BatchResult]) -> PostRoundDecision {
        if only_invalid_requests(batch) {
            return self.count_invalid_round();
        }
        let mut found_new_evidence = batch.is_empty();
        for result in batch.iter() {
            found_new_evidence |= self.observe(&result.observation);
        }
        if found_new_evidence {
            self.rounds_without_progress = 0;
            self.invalid_rounds = 0;
            return PostRoundDecision::Continue;
        }
        self.rounds_without_progress += 1;
        self.next_step()
    }

    fn on_evidence_replaced(&mut self) {
        *self = Self::default();
    }
}

fn only_invalid_requests(batch: &[BatchResult]) -> bool {
    let mut observations = batch.iter().map(|result| &result.observation);
    !batch.is_empty() && observations.all(|observation| *observation == Observation::InvalidRequest)
}

impl SearchStallHook {
    fn count_invalid_round(&mut self) -> PostRoundDecision {
        self.invalid_rounds += 1;
        if self.invalid_rounds >= INVALID_ROUNDS_BEFORE_ANSWER {
            return PostRoundDecision::Answer;
        }
        PostRoundDecision::Continue
    }

    fn next_step(&self) -> PostRoundDecision {
        if self.rounds_without_progress >= STALL_ANSWER_AFTER {
            return PostRoundDecision::Answer;
        }
        if self.rounds_without_progress == STALL_WARN_AFTER {
            return PostRoundDecision::Stalled {
                notices: Vec::new(),
            };
        }
        PostRoundDecision::Continue
    }

    fn observe(&mut self, observation: &Observation) -> bool {
        let mut added = false;
        for key in observation.evidence() {
            added |= self.seen_evidence.insert(key.clone());
        }
        added
    }
}
