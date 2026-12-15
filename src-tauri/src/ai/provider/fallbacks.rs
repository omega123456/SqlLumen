use std::sync::atomic::{AtomicBool, Ordering};

use super::reasoning::ReasoningLadders;

pub(super) struct UsageRequest {
    rejected: AtomicBool,
}

impl Default for UsageRequest {
    fn default() -> Self {
        Self {
            rejected: AtomicBool::new(false),
        }
    }
}

impl UsageRequest {
    pub(super) fn is_sent(&self) -> bool {
        !self.rejected.load(Ordering::SeqCst)
    }

    pub(super) fn stop_sending(&self) {
        self.rejected.store(true, Ordering::SeqCst);
    }
}

#[derive(Default)]
pub(super) struct RequestFallbacks {
    pub reasoning: ReasoningLadders,
    pub usage: UsageRequest,
}
