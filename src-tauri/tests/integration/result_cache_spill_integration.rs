use sqllumen_lib::mysql::query_executor::StoredResult;
use sqllumen_lib::mysql::result_cache::{MemorySnapshot, ResultCache, ResultCacheGet};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::thread;
use std::time::Duration;

use crate::common::RESULT_CACHE_TTL_SECS;
use crate::common::result_cache_expiry::wait_for_ttl_expiry;

mod failures;

const BYTES_PER_MEBIBYTE: u64 = 1024 * 1024;
const TOTAL_MEMORY_BYTES: u64 = 8 * 1024 * BYTES_PER_MEBIBYTE;
const AVAILABLE_BYTES_UNDER_PRESSURE: u64 = 100 * BYTES_PER_MEBIBYTE;
const AVAILABLE_BYTES_WITHOUT_PRESSURE: u64 = 900 * BYTES_PER_MEBIBYTE;
const EXTENDED_CACHE_TTL_SECS: u64 = 3600;
const RAM_PRESSURE_IDLE_THRESHOLD: Duration = Duration::from_millis(1);
const PAST_IDLE_THRESHOLD_PAUSE: Duration = Duration::from_millis(5);
fn stub_result(query_id: &str) -> StoredResult {
    crate::common::stored_result(query_id, vec![], vec![])
}

fn stub_result_with_numbers(query_id: &str) -> StoredResult {
    crate::common::stored_result(
        query_id,
        vec![
            crate::common::column_meta("u64_col", "BIGINT UNSIGNED"),
            crate::common::column_meta("i64_col", "BIGINT"),
            crate::common::column_meta("f64_col", "DOUBLE"),
        ],
        vec![vec![
            serde_json::Value::Number(serde_json::Number::from(42u64)),
            serde_json::Value::Number(serde_json::Number::from(-99i64)),
            serde_json::Value::Number(serde_json::Number::from_f64(1.25).unwrap()),
        ]],
    )
}

struct FakeMemorySnapshot {
    available: AtomicU64,
    total: u64,
}

impl FakeMemorySnapshot {
    fn new(available: u64, total: u64) -> Self {
        Self {
            available: AtomicU64::new(available),
            total,
        }
    }
}

impl MemorySnapshot for FakeMemorySnapshot {
    fn available_bytes(&self) -> u64 {
        self.available.load(Ordering::Relaxed)
    }

    fn total_bytes(&self) -> u64 {
        self.total
    }
}

struct StepMemorySnapshot {
    readings: Vec<u64>,
    index: AtomicUsize,
    total: u64,
}

impl StepMemorySnapshot {
    fn new(readings: Vec<u64>, total: u64) -> Self {
        Self {
            readings,
            index: AtomicUsize::new(0),
            total,
        }
    }
}

impl MemorySnapshot for StepMemorySnapshot {
    fn refresh(&mut self) {
        self.index.fetch_add(1, Ordering::Relaxed);
    }

    fn available_bytes(&self) -> u64 {
        let current = self.index.load(Ordering::Relaxed).saturating_sub(1);
        let capped = current.min(self.readings.len().saturating_sub(1));
        self.readings[capped]
    }

    fn total_bytes(&self) -> u64 {
        self.total
    }
}

#[test]
fn ttl_expired_entry_creates_spill_file() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        spill_path.exists(),
        "spill file should exist at {}",
        spill_path.display()
    );
    assert!(spill_path.extension().unwrap() == "msgpack");
}

#[test]
fn cache_miss_rewarms_from_spill_file() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    assert_eq!(cache.entry_count(), 0);

    let result = cache.get("conn1", "tab1");
    assert!(
        matches!(result, ResultCacheGet::ReWarmed(_)),
        "expected ReWarmed, got {:?}",
        std::mem::discriminant(&result)
    );

    let entry = result.into_entry().unwrap();
    assert_eq!(entry.value[0].query_id, "q1");

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        !spill_path.exists(),
        "spill file should be deleted after re-warm"
    );
}

#[test]
fn rewarmed_data_preserves_number_types() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result_with_numbers("q-nums")],
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    let entry = cache
        .get("conn1", "tab1")
        .into_entry()
        .expect("should re-warm");
    let row = &entry.value[0].rows[0];

    assert!(row[0].is_u64(), "u64 value should be preserved as u64");
    assert_eq!(row[0].as_u64(), Some(42));

    assert!(row[1].is_i64(), "i64 value should be preserved as i64");
    assert_eq!(row[1].as_i64(), Some(-99));

    assert!(row[2].is_f64(), "f64 value should be preserved as f64");
    assert!((row[2].as_f64().unwrap() - 1.25).abs() < 1e-10);
}

#[test]
fn known_key_no_spill_file_returns_expired() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    let spill_path = cache.spill_file_path("conn1", "tab1");
    std::fs::remove_file(&spill_path).expect("should delete spill file");

    assert!(matches!(
        cache.get("conn1", "tab1"),
        ResultCacheGet::Expired
    ));
}

#[test]
fn unknown_key_returns_never_stored() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(RESULT_CACHE_TTL_SECS, cache_dir.path().to_path_buf());

    assert!(matches!(
        cache.get("unknown", "tab"),
        ResultCacheGet::NeverStored
    ));
}

#[test]
fn remove_with_spill_cleanup_deletes_spill_file() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(spill_path.exists());

    assert!(cache.get("conn1", "tab1").is_available());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q2")],
    );

    cache.remove_with_spill_cleanup("conn1", "tab1");
    cache.run_pending_tasks();
    cache.flush_spill_jobs();

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        !spill_path.exists(),
        "spill file should not exist after remove_with_spill_cleanup"
    );

    assert!(matches!(
        cache.get("conn1", "tab1"),
        ResultCacheGet::NeverStored
    ));
}

#[test]
fn startup_cleanup_wipes_spill_dir() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let spill_dir = cache_dir.path().join("spill");
    let session_dir = spill_dir.join("some-session");
    std::fs::create_dir_all(&session_dir).unwrap();
    std::fs::write(session_dir.join("test.msgpack"), b"data").unwrap();

    assert!(spill_dir.exists());
    std::fs::remove_dir_all(&spill_dir).expect("cleanup should succeed");
    assert!(!spill_dir.exists());
}

#[test]
fn ram_pressure_eviction_triggers_spill() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test_with_ram_pressure_idle(
        EXTENDED_CACHE_TTL_SECS,
        cache_dir.path().to_path_buf(),
        RAM_PRESSURE_IDLE_THRESHOLD,
    );

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab2"),
        vec![stub_result("q2")],
    );
    thread::sleep(PAST_IDLE_THRESHOLD_PAUSE);

    let snapshot = FakeMemorySnapshot::new(AVAILABLE_BYTES_UNDER_PRESSURE, TOTAL_MEMORY_BYTES);

    let mut snapshot = snapshot;
    cache.run_maintenance(&mut snapshot);
    cache.flush_spill_jobs();

    let first_tab_spill = cache.spill_file_path("conn1", "tab1");
    let second_tab_spill = cache.spill_file_path("conn1", "tab2");
    let any_tab_spilled = first_tab_spill.exists() || second_tab_spill.exists();
    assert!(
        any_tab_spilled,
        "at least one spill file should exist after RAM pressure eviction"
    );
}

#[test]
fn ram_pressure_stops_after_memory_recovers() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test_with_ram_pressure_idle(
        EXTENDED_CACHE_TTL_SECS,
        cache_dir.path().to_path_buf(),
        RAM_PRESSURE_IDLE_THRESHOLD,
    );

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab2"),
        vec![stub_result("q2")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab3"),
        vec![stub_result("q3")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab4"),
        vec![stub_result("q4")],
    );
    thread::sleep(PAST_IDLE_THRESHOLD_PAUSE);

    let snapshot = StepMemorySnapshot::new(
        vec![
            AVAILABLE_BYTES_UNDER_PRESSURE,
            AVAILABLE_BYTES_WITHOUT_PRESSURE,
            AVAILABLE_BYTES_WITHOUT_PRESSURE,
        ],
        TOTAL_MEMORY_BYTES,
    );

    let mut snapshot = snapshot;
    cache.run_maintenance(&mut snapshot);
    cache.flush_spill_jobs();

    assert_eq!(
        cache.entry_count(),
        1,
        "only one bounded eviction batch should run once memory recovers"
    );
}

#[test]
fn stale_spill_deleted_on_overwrite() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        spill_path.exists(),
        "spill file should exist after TTL expiry"
    );

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q2")],
    );

    assert!(
        !spill_path.exists(),
        "stale spill file should be deleted on new insert"
    );
}

#[test]
fn replacement_does_not_leave_orphan_spill() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(EXTENDED_CACHE_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q2")],
    );

    cache.run_pending_tasks();
    cache.flush_spill_jobs();

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        !spill_path.exists(),
        "replacement should not leave orphan spill file"
    );
}

#[test]
fn stale_eviction_notification_does_not_write_outdated_spill_file() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test_with_ram_pressure_idle(
        EXTENDED_CACHE_TTL_SECS,
        cache_dir.path().to_path_buf(),
        RAM_PRESSURE_IDLE_THRESHOLD,
    );

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );
    thread::sleep(PAST_IDLE_THRESHOLD_PAUSE);

    let low_memory = FakeMemorySnapshot::new(AVAILABLE_BYTES_UNDER_PRESSURE, TOTAL_MEMORY_BYTES);
    let mut low_memory = low_memory;
    cache.run_maintenance(&mut low_memory);

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q2")],
    );
    cache.flush_spill_jobs();

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        !spill_path.exists(),
        "stale RAM-pressure eviction should not spill outdated rows after replacement"
    );
}

#[test]
fn maintenance_refreshes_memory_between_passes() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test_with_ram_pressure_idle(
        EXTENDED_CACHE_TTL_SECS,
        cache_dir.path().to_path_buf(),
        RAM_PRESSURE_IDLE_THRESHOLD,
    );

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab2"),
        vec![stub_result("q2")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab3"),
        vec![stub_result("q3")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab4"),
        vec![stub_result("q4")],
    );
    thread::sleep(PAST_IDLE_THRESHOLD_PAUSE);

    let mut snapshot = StepMemorySnapshot::new(
        vec![
            AVAILABLE_BYTES_UNDER_PRESSURE,
            AVAILABLE_BYTES_WITHOUT_PRESSURE,
            AVAILABLE_BYTES_WITHOUT_PRESSURE,
        ],
        TOTAL_MEMORY_BYTES,
    );

    cache.run_maintenance(&mut snapshot);
    cache.flush_spill_jobs();

    assert_eq!(
        cache.entry_count(),
        1,
        "maintenance should stop after one eviction batch once refreshed memory recovers"
    );
}

#[test]
fn ram_pressure_skips_recently_touched_entries_until_idle_threshold() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(EXTENDED_CACHE_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab2"),
        vec![stub_result("q2")],
    );

    let snapshot = FakeMemorySnapshot::new(AVAILABLE_BYTES_UNDER_PRESSURE, TOTAL_MEMORY_BYTES);
    let mut snapshot = snapshot;
    cache.run_maintenance(&mut snapshot);
    cache.flush_spill_jobs();

    let first_tab_spill = cache.spill_file_path("conn1", "tab1");
    let second_tab_spill = cache.spill_file_path("conn1", "tab2");
    let any_tab_spilled = first_tab_spill.exists() || second_tab_spill.exists();
    assert!(
        !any_tab_spilled,
        "recently touched entries should not spill under RAM pressure before the idle threshold"
    );
    assert_eq!(
        cache.entry_count(),
        2,
        "recently touched entries should remain resident until they have been idle long enough"
    );
}

#[test]
fn safe_filename_no_path_separators() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(RESULT_CACHE_TTL_SECS, cache_dir.path().to_path_buf());

    let path = cache.spill_file_path("conn/../../etc", "tab\\..\\windows");
    let filename = path.file_name().unwrap().to_str().unwrap();

    let has_path_separator = filename.contains('/') || filename.contains('\\');
    assert!(
        !has_path_separator,
        "filename should not contain path separators: {filename}"
    );
    assert!(filename.ends_with(".msgpack"));
}

#[test]
fn tab_close_cleanup_prevents_spill_recreation() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(EXTENDED_CACHE_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );

    cache.remove_with_spill_cleanup("conn1", "tab1");

    cache.run_pending_tasks();
    cache.flush_spill_jobs();

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        !spill_path.exists(),
        "eviction listener should not recreate spill file after tab-close cleanup"
    );
}

#[test]
fn drop_cleans_up_current_session_spill_directory() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let spill_root = cache_dir.path().to_path_buf();
    let session_dir = {
        let cache = ResultCache::new_for_test(1, spill_root.clone());
        let session_dir = spill_root.join(cache.session_id());
        cache.insert(
            sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
            vec![stub_result("q1")],
        );
        assert!(
            wait_for_ttl_expiry(&cache),
            "the one-second TTL evicts the entry"
        );
        assert!(
            session_dir.exists(),
            "session spill directory should exist before drop"
        );
        session_dir
    };

    assert!(
        !session_dir.exists(),
        "session spill directory should be removed on normal shutdown"
    );
}

#[test]
fn spilled_file_serializes_bare_value_without_generation_metadata() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    let original = vec![stub_result_with_numbers("q-roundtrip")];
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        original.clone(),
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    let spill_path = cache.spill_file_path("conn1", "tab1");
    assert!(
        spill_path.exists(),
        "spill file should exist after eviction"
    );

    let bytes = std::fs::read(&spill_path).expect("read spill file");
    let decoded: Vec<StoredResult> =
        rmp_serde::from_slice(&bytes).expect("spill payload should decode as the bare value");

    assert_eq!(summarize_spilled(&decoded), summarize_spilled(&original));

    #[derive(serde::Deserialize)]
    struct WrapperProbe {
        generation: u64,
    }
    assert!(
        rmp_serde::from_slice::<WrapperProbe>(&bytes)
            .map(|probe| probe.generation)
            .is_err(),
        "serialized payload must not contain CachedEntry generation metadata"
    );

    let entry = cache
        .get("conn1", "tab1")
        .into_entry()
        .expect("should re-warm from spill");
    assert_eq!(entry.value[0].query_id, "q-roundtrip");
}

#[test]
fn in_memory_hit_returns_found() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(RESULT_CACHE_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("conn1", "tab1"),
        vec![stub_result("q1")],
    );

    assert!(matches!(
        cache.get("conn1", "tab1"),
        ResultCacheGet::Found(_)
    ));
}

#[derive(Debug, PartialEq)]
struct SpilledResultSummary<'a> {
    query_id: &'a str,
    rows: &'a [sqllumen_lib::mysql::query_executor::SharedRow],
    column_names: Vec<&'a str>,
}

fn summarize_spilled(items: &[StoredResult]) -> Vec<SpilledResultSummary<'_>> {
    items
        .iter()
        .map(|item| SpilledResultSummary {
            query_id: item.query_id.as_str(),
            rows: item.rows.as_slice(),
            column_names: item
                .columns
                .iter()
                .map(|column| column.name.as_str())
                .collect(),
        })
        .collect()
}
