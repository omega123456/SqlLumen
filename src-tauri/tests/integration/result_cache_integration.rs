//! Integration tests for `ResultCache` core operations:
//! insert/get/remove, TTL, LRU tracking, multiple entries.

use sqllumen_lib::mysql::query_executor::StoredResult;
use sqllumen_lib::mysql::result_cache::{
    MemorySnapshot, ResultCache, SlotWrite, SysinfoMemorySnapshot,
};
use std::thread;

use crate::common::result_cache_expiry::wait_for_ttl_expiry;

const DEFAULT_TTL_SECS: u64 = 1800;
const UPDATED_TTL_SECS: u64 = 900;
const MIN_AVAILABLE_MEMORY_DIVISOR: u64 = 100;
const OUT_OF_RANGE_SLOT_INDEX: usize = 5;
const CONCURRENT_ROW_COUNT: usize = 8;
const CONN_PRIMARY: &str = "conn1";
const CONN_SECONDARY: &str = "conn2";
const TAB_FIRST: &str = "tab1";
const TAB_SECOND: &str = "tab2";
const TAB_THIRD: &str = "tab3";

fn stub_result(query_id: &str) -> StoredResult {
    crate::common::stored_result(query_id, vec![], vec![])
}

fn query_ids(results: &[StoredResult]) -> Vec<&str> {
    results
        .iter()
        .map(|result| result.query_id.as_str())
        .collect()
}

#[test]
fn insert_and_get() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );

    let entry = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .expect("should find entry");
    assert_eq!(query_ids(&entry.value), vec!["q1"]);
}

#[test]
fn cache_miss_returns_never_stored() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    assert!(!cache.get(CONN_PRIMARY, TAB_FIRST).is_available());
    assert!(matches!(
        cache.get(CONN_PRIMARY, TAB_FIRST),
        sqllumen_lib::mysql::result_cache::ResultCacheGet::NeverStored
    ));
}

#[test]
fn remove_invalidates_entry() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    cache.remove(CONN_PRIMARY, TAB_FIRST);
    cache.run_pending_tasks();

    assert!(!cache.get(CONN_PRIMARY, TAB_FIRST).is_available());
}

#[test]
fn set_ttl_updates_atomic() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    assert_eq!(cache.ttl_seconds(), DEFAULT_TTL_SECS);
    cache.set_ttl(UPDATED_TTL_SECS);
    assert_eq!(cache.ttl_seconds(), UPDATED_TTL_SECS);
}

#[test]
fn short_ttl_evicts_entry() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(1, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    assert!(cache.get(CONN_PRIMARY, TAB_FIRST).is_available());

    assert!(
        wait_for_ttl_expiry(&cache),
        "the one-second TTL evicts the entry"
    );

    let result = cache.get(CONN_PRIMARY, TAB_FIRST);
    assert!(result.is_available());
}

#[test]
fn lru_ordering_reflects_access() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_SECOND),
        vec![stub_result("q2")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_THIRD),
        vec![stub_result("q3")],
    );

    let lru = cache.lru_snapshot();
    assert_eq!(
        lru,
        vec![
            (CONN_PRIMARY.to_string(), TAB_FIRST.to_string()),
            (CONN_PRIMARY.to_string(), TAB_SECOND.to_string()),
            (CONN_PRIMARY.to_string(), TAB_THIRD.to_string()),
        ]
    );

    cache.get(CONN_PRIMARY, TAB_FIRST);
    let lru = cache.lru_snapshot();
    assert_eq!(
        lru,
        vec![
            (CONN_PRIMARY.to_string(), TAB_SECOND.to_string()),
            (CONN_PRIMARY.to_string(), TAB_THIRD.to_string()),
            (CONN_PRIMARY.to_string(), TAB_FIRST.to_string()),
        ]
    );
}

#[test]
fn lru_remove_cleans_up() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_SECOND),
        vec![stub_result("q2")],
    );

    cache.remove(CONN_PRIMARY, TAB_FIRST);

    let lru = cache.lru_snapshot();
    assert_eq!(
        lru,
        vec![(CONN_PRIMARY.to_string(), TAB_SECOND.to_string())]
    );
}

#[test]
fn multiple_entries_tracked_independently() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_SECONDARY, TAB_FIRST),
        vec![stub_result("q2")],
    );

    let first_entry = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .expect("entry 1");
    let second_entry = cache
        .get(CONN_SECONDARY, TAB_FIRST)
        .into_entry()
        .expect("entry 2");
    assert_eq!(query_ids(&first_entry.value), vec!["q1"]);
    assert_eq!(query_ids(&second_entry.value), vec!["q2"]);

    cache.remove(CONN_PRIMARY, TAB_FIRST);
    cache.run_pending_tasks();
    assert!(!cache.get(CONN_PRIMARY, TAB_FIRST).is_available());
    assert!(cache.get(CONN_SECONDARY, TAB_FIRST).is_available());
}

#[test]
fn session_id_is_uuid_v4() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    let id = cache.session_id();
    let parsed = uuid::Uuid::parse_str(id).expect("session id parses as UUID");
    assert_eq!(parsed.get_version(), Some(uuid::Version::Random));
    assert_eq!(id, parsed.hyphenated().to_string());
}

#[test]
fn spill_dir_returns_configured_path() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let expected = cache_dir.path().to_path_buf();
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, expected.clone());

    assert_eq!(cache.spill_dir(), &expected);
}

#[test]
fn insert_replaces_existing_entry() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q2")],
    );

    let entry = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .expect("should find entry");
    assert_eq!(query_ids(&entry.value), vec!["q2"]);
    cache.run_pending_tasks();
    assert_eq!(cache.entry_count(), 1);
}

fn versioned_slot(
    version: u64,
    query_id: &str,
) -> sqllumen_lib::mysql::result_cache::VersionedValue<Vec<StoredResult>> {
    sqllumen_lib::mysql::result_cache::VersionedValue {
        expected_invalidation_version: version,
        value: vec![stub_result(query_id)],
    }
}

#[test]
fn slot_replacement_keeps_the_old_slot_and_refuses_an_overlapped_earlier_replacement() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());
    let key = sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST);
    cache.insert(key, vec![stub_result("old")]);

    let earlier = cache.begin_slot_replacement(CONN_PRIMARY, TAB_FIRST);
    let later = cache.begin_slot_replacement(CONN_PRIMARY, TAB_FIRST);
    assert_ne!(earlier, later);
    let still_cached = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .expect("old slot kept");
    assert_eq!(query_ids(&still_cached.value), vec!["old"]);

    assert!(!cache.insert_if_current(key, versioned_slot(earlier, "earlier")));
    assert!(cache.insert_if_current(key, versioned_slot(later, "later")));
    let replaced = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .expect("replaced slot");
    assert_eq!(query_ids(&replaced.value), vec!["later"]);
}

#[test]
fn sysinfo_snapshot_reports_sane_available_memory() {
    let mut snapshot = SysinfoMemorySnapshot::new();
    snapshot.refresh();

    let total = snapshot.total_bytes();
    let available = snapshot.available_bytes();

    assert!(total > 0, "total memory should be reported");
    assert!(available > 0, "available memory should be reported");
    assert!(
        available <= total,
        "available ({available}) must not exceed total ({total})"
    );
    assert!(
        available > total / MIN_AVAILABLE_MEMORY_DIVISOR,
        "available ({available}) is implausibly small vs total ({total})"
    );
}

#[test]
fn generation_increments_on_insert() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    let first_generation = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .unwrap()
        .generation;

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q2")],
    );
    let second_generation = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .unwrap()
        .generation;

    assert!(second_generation > first_generation);
}

fn stub_result_with_rows(query_id: &str, rows: Vec<Vec<serde_json::Value>>) -> StoredResult {
    StoredResult {
        query_id: query_id.to_string(),
        rows: crate::common::shared_rows(rows),
        ..stub_result(query_id)
    }
}

struct SlotPosition {
    version: u64,
    index: usize,
}

fn swap_rows(
    cache: &ResultCache,
    position: SlotPosition,
    rows: sqllumen_lib::mysql::query_executor::SharedRows,
) -> SlotWrite<()> {
    let SlotPosition { version, index } = position;
    cache
        .modify_slot_in_place_if_current(
            &sqllumen_lib::mysql::result_cache::SlotWriteTarget {
                connection_id: CONN_PRIMARY,
                tab_id: TAB_FIRST,
                expected_invalidation_version: version,
                index,
                expected_query_id: None,
                base_view_version: None,
            },
            |slot| {
                slot.rows = rows;
                Ok(())
            },
        )
        .expect("closure succeeds")
}

#[test]
fn slot_write_matching_version_swaps_rows_in_place() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());
    let sibling_rows = crate::common::shared_rows(vec![vec![serde_json::json!("sib")]]);

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![
            stub_result_with_rows("q1", vec![vec![serde_json::json!(2)]]),
            stub_result_with_rows("q-sibling", vec![vec![serde_json::json!("sib")]]),
        ],
    );

    let version = cache.current_invalidation_version(CONN_PRIMARY, TAB_FIRST);
    let new_rows =
        crate::common::shared_rows(vec![vec![serde_json::json!(1)], vec![serde_json::json!(2)]]);

    let outcome = swap_rows(
        &cache,
        SlotPosition { version, index: 0 },
        std::sync::Arc::clone(&new_rows),
    );
    assert_eq!(outcome, SlotWrite::Applied(()), "matching version applies");

    let entry = cache
        .get(CONN_PRIMARY, TAB_FIRST)
        .into_entry()
        .expect("entry");
    assert_eq!(entry.value[0].rows.as_ref(), new_rows.as_ref());
    assert_eq!(entry.value[1].query_id, "q-sibling");
    assert_eq!(entry.value[1].rows.as_ref(), sibling_rows.as_ref());
    assert_eq!(
        cache.current_invalidation_version(CONN_PRIMARY, TAB_FIRST),
        version
    );
}

#[test]
fn slot_write_on_a_stale_version_is_refused_and_keeps_the_new_result() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result_with_rows(
            "q1",
            vec![vec![serde_json::json!(1)]],
        )],
    );
    let stale_version = cache.current_invalidation_version(CONN_PRIMARY, TAB_FIRST);

    cache.remove_with_spill_cleanup(CONN_PRIMARY, TAB_FIRST);
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result_with_rows(
            "q2",
            vec![vec![serde_json::json!(2)]],
        )],
    );

    let mut called = false;
    let outcome = cache.modify_slot_in_place_if_current(
        &sqllumen_lib::mysql::result_cache::SlotWriteTarget {
            connection_id: CONN_PRIMARY,
            tab_id: TAB_FIRST,
            expected_invalidation_version: stale_version,
            index: 0,
            expected_query_id: None,
            base_view_version: None,
        },
        |_| {
            called = true;
            Ok(())
        },
    );
    assert_eq!(outcome, Ok(SlotWrite::Invalidated));
    assert!(!called, "closure must not run on a stale version");

    let entry = cache.get(CONN_PRIMARY, TAB_FIRST).into_entry().unwrap();
    assert_eq!(query_ids(&entry.value), vec!["q2"]);
    assert_eq!(&*entry.value[0].rows[0], &[serde_json::json!(2)]);
}

#[test]
fn slot_write_closure_error_leaves_cache_unchanged() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result_with_rows(
            "q1",
            vec![vec![serde_json::json!(1)]],
        )],
    );
    let version = cache.current_invalidation_version(CONN_PRIMARY, TAB_FIRST);
    let before = std::sync::Arc::clone(
        &cache
            .get(CONN_PRIMARY, TAB_FIRST)
            .into_entry()
            .unwrap()
            .value[0]
            .rows,
    );

    let target = sqllumen_lib::mysql::result_cache::SlotWriteTarget {
        connection_id: CONN_PRIMARY,
        tab_id: TAB_FIRST,
        expected_invalidation_version: version,
        index: 0,
        expected_query_id: None,
        base_view_version: None,
    };
    let outcome = cache.modify_slot_in_place_if_current(&target, |slot| -> Result<(), String> {
        slot.rows = std::sync::Arc::new(vec![]);
        Err("closure failed".to_string())
    });
    assert_eq!(outcome, Err("closure failed".to_string()));

    let after = cache.get(CONN_PRIMARY, TAB_FIRST).into_entry().unwrap();
    assert!(std::sync::Arc::ptr_eq(&after.value[0].rows, &before));
}

#[test]
fn slot_write_missing_entry_or_slot_is_refused() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = ResultCache::new_for_test(DEFAULT_TTL_SECS, cache_dir.path().to_path_buf());

    assert_eq!(
        swap_rows(
            &cache,
            SlotPosition {
                version: 0,
                index: 0
            },
            std::sync::Arc::new(vec![])
        ),
        SlotWrite::Invalidated,
        "missing entry"
    );

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result("q1")],
    );
    let version = cache.current_invalidation_version(CONN_PRIMARY, TAB_FIRST);
    assert_eq!(
        swap_rows(
            &cache,
            SlotPosition {
                version,
                index: OUT_OF_RANGE_SLOT_INDEX,
            },
            std::sync::Arc::new(vec![])
        ),
        SlotWrite::Invalidated,
        "missing slot"
    );
}

fn edit_row_in_first_slot(cache: &ResultCache, version: u64, row: usize) -> SlotWrite<()> {
    cache
        .modify_slot_in_place_if_current(
            &sqllumen_lib::mysql::result_cache::SlotWriteTarget {
                connection_id: CONN_PRIMARY,
                tab_id: TAB_FIRST,
                expected_invalidation_version: version,
                index: 0,
                expected_query_id: None,
                base_view_version: None,
            },
            |slot| set_row_to_its_number(slot, row),
        )
        .expect("edit closure succeeds")
}

fn set_row_to_its_number(slot: &mut StoredResult, row: usize) -> Result<(), String> {
    let mut next = (*slot.rows).clone();
    next[row] = vec![serde_json::json!(row + 1)].into();
    slot.rows = std::sync::Arc::new(next);
    Ok(())
}

#[test]
fn slot_write_concurrent_edits_do_not_lose_updates() {
    let cache_dir = tempfile::tempdir().expect("tempdir");
    let cache = std::sync::Arc::new(ResultCache::new_for_test(
        DEFAULT_TTL_SECS,
        cache_dir.path().to_path_buf(),
    ));
    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(CONN_PRIMARY, TAB_FIRST),
        vec![stub_result_with_rows(
            "q1",
            (0..CONCURRENT_ROW_COUNT)
                .map(|_| vec![serde_json::json!(0)])
                .collect(),
        )],
    );
    let version = cache.current_invalidation_version(CONN_PRIMARY, TAB_FIRST);

    let handles: Vec<_> = (0..CONCURRENT_ROW_COUNT)
        .map(|row| {
            let cache = std::sync::Arc::clone(&cache);
            thread::spawn(move || edit_row_in_first_slot(&cache, version, row))
        })
        .collect();
    for handle in handles {
        assert_eq!(
            handle.join().expect("thread"),
            SlotWrite::Applied(()),
            "every edit applies"
        );
    }

    let entry = cache.get(CONN_PRIMARY, TAB_FIRST).into_entry().unwrap();
    let expected_rows: Vec<_> = (0..CONCURRENT_ROW_COUNT)
        .map(|row| vec![serde_json::json!(row + 1)].into())
        .collect();
    assert_eq!(*entry.value[0].rows, expected_rows);
}
