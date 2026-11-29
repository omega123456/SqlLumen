//! Condition polling for tests that wait on background work.

use std::future::Future;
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

pub async fn wait_until_async<F>(deadline: Duration, mut condition: impl FnMut() -> F) -> bool
where
    F: Future<Output = bool>,
{
    let give_up_at = Instant::now() + deadline;
    while !condition().await {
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

pub async fn poll_until_settled<T>(
    deadline: Duration,
    mut take_snapshot: impl FnMut() -> T,
    is_settled: impl Fn(&T) -> bool,
) -> T {
    let give_up_at = Instant::now() + deadline;
    loop {
        let snapshot = take_snapshot();
        let is_out_of_time = Instant::now() >= give_up_at;
        let should_stop = is_out_of_time || is_settled(&snapshot);
        if should_stop {
            return snapshot;
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }
}
