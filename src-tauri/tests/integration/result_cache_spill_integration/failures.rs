use std::fs;
use std::path::{Path, PathBuf};

use sqllumen_lib::mysql::result_cache::CacheKey;

use super::{
    AVAILABLE_BYTES_UNDER_PRESSURE, Duration, EXTENDED_CACHE_TTL_SECS, FakeMemorySnapshot,
    ResultCache, ResultCacheGet, TOTAL_MEMORY_BYTES, stub_result, stub_result_with_numbers,
    summarize_spilled,
};
use crate::common::DEFAULT_CONNECTION_ID;

const BLOCKED_TAB: &str = "blocked";
const HEALTHY_TAB: &str = "healthy";
const BLOCKED_QUERY: &str = "blocked-query";
const HEALTHY_QUERY: &str = "healthy-query";

fn new_cache(spill_root: &Path) -> ResultCache {
    ResultCache::new_for_test_with_ram_pressure_idle(
        EXTENDED_CACHE_TTL_SECS,
        spill_root.to_path_buf(),
        Duration::ZERO,
    )
}

fn evict_and_flush(cache: &ResultCache) {
    let mut pressure = FakeMemorySnapshot::new(AVAILABLE_BYTES_UNDER_PRESSURE, TOTAL_MEMORY_BYTES);
    cache.run_maintenance(&mut pressure);
    cache.flush_spill_jobs();
}

fn directory_paths(path: &Path) -> Vec<PathBuf> {
    fs::read_dir(path)
        .expect("read spill directory")
        .map(|entry| entry.expect("read spill entry").path())
        .collect()
}

#[test]
fn a_file_at_the_session_directory_leaves_the_evicted_result_expired() {
    let temp = tempfile::tempdir().expect("create temporary spill root");
    let cache = new_cache(temp.path());
    let session_path = temp.path().join(cache.session_id());
    fs::File::create(&session_path).expect("block session directory creation");

    cache.insert(
        CacheKey::new(DEFAULT_CONNECTION_ID, BLOCKED_TAB),
        vec![stub_result(BLOCKED_QUERY)],
    );
    evict_and_flush(&cache);

    assert!(cache.get(DEFAULT_CONNECTION_ID, BLOCKED_TAB).is_expired());
    assert!(
        session_path.is_file(),
        "the blocking file must remain in place"
    );
    assert_eq!(directory_paths(temp.path()), [session_path]);
}

#[test]
fn a_failed_spill_file_write_does_not_prevent_the_next_spill() {
    let temp = tempfile::tempdir().expect("create temporary spill root");
    let cache = new_cache(temp.path());
    let session_dir = temp.path().join(cache.session_id());
    let blocked_spill = cache.spill_file_path(DEFAULT_CONNECTION_ID, BLOCKED_TAB);
    fs::create_dir_all(&blocked_spill).expect("block the spill file with a directory");

    let original = vec![stub_result_with_numbers(HEALTHY_QUERY)];
    cache.insert(
        CacheKey::new(DEFAULT_CONNECTION_ID, BLOCKED_TAB),
        vec![stub_result(BLOCKED_QUERY)],
    );
    cache.insert(
        CacheKey::new(DEFAULT_CONNECTION_ID, HEALTHY_TAB),
        original.clone(),
    );
    evict_and_flush(&cache);

    assert!(cache.get(DEFAULT_CONNECTION_ID, BLOCKED_TAB).is_expired());
    let ResultCacheGet::ReWarmed(restored) = cache.get(DEFAULT_CONNECTION_ID, HEALTHY_TAB) else {
        panic!("the next result must be restored from spill");
    };
    assert_eq!(
        summarize_spilled(&restored.value),
        summarize_spilled(&original)
    );
    assert!(directory_paths(&blocked_spill).is_empty());
    assert_eq!(directory_paths(&session_dir), [blocked_spill]);
}
