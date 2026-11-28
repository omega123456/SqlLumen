//! Condition polling for tests that wait on background work.

use std::time::{Duration, Instant};

pub const POLL_INTERVAL: Duration = Duration::from_millis(5);
pub const BACKGROUND_WORK_DEADLINE: Duration = Duration::from_secs(1);

pub async fn wait_until(deadline: Duration, mut condition: impl FnMut() -> bool) -> bool {
    let give_up_at = Instant::now() + deadline;
    while !condition() {
        if Instant::now() >= give_up_at {
            return false;
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }
    true
}

pub fn wait_until_blocking(deadline: Duration, mut condition: impl FnMut() -> bool) -> bool {
    let give_up_at = Instant::now() + deadline;
    while !condition() {
        if Instant::now() >= give_up_at {
            return false;
        }
        std::thread::sleep(POLL_INTERVAL);
    }
    true
}
