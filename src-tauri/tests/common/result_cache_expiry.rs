//! Waits for `ResultCache` TTL expiry by polling instead of sleeping a fixed time.

use sqllumen_lib::mysql::result_cache::ResultCache;
use std::time::Duration;

use crate::common::polling::wait_until_blocking;

/// moka's expiry timer wheel ticks about every 1.07 s, so a one-second TTL needs headroom.
const ONE_SECOND_TTL_EXPIRY_DEADLINE: Duration = Duration::from_millis(1900);

pub fn wait_for_ttl_expiry(cache: &ResultCache) -> bool {
    let expired = wait_until_blocking(ONE_SECOND_TTL_EXPIRY_DEADLINE, || {
        cache.run_pending_tasks();
        cache.entry_count() == 0
    });
    cache.flush_spill_jobs();
    expired
}
