//! Command-layer history `_impl` functions (`commands/history.rs`).

use crate::common;
use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::DEFAULT_DATABASE;

use crate::common::utc_timestamps::utc_timestamp;
use jiff::fmt::temporal::DateTimePrinter;
use jiff::tz::Offset;
use jiff::{Timestamp, civil};
use sqllumen_lib::commands::history::{
    clear_history_impl, delete_history_entry_impl, list_history_impl,
};
use sqllumen_lib::db::history::{self, NewHistoryEntry};
use sqllumen_lib::timestamps::{days_before, stored_timestamp};

const SAMPLE_PAGE_SIZE: i64 = 10;

fn sample_sql(count: usize) -> Vec<String> {
    let mut statements: Vec<String> = (0..count)
        .map(|index| format!("SELECT {index} FROM t"))
        .collect();
    statements.sort();
    statements
}

fn sorted_sql(page: &history::HistoryPage) -> Vec<String> {
    let mut statements: Vec<String> = page
        .entries
        .iter()
        .map(|entry| entry.sql_text.clone())
        .collect();
    statements.sort();
    statements
}

fn insert_sample_entries(state: &sqllumen_lib::state::AppState, connection_id: &str, count: usize) {
    let conn = state.db.lock().expect("db lock");
    for index in 0..count {
        let index_i64 = i64::try_from(index).expect("history index fits i64");
        let entry = NewHistoryEntry {
            connection_id: connection_id.to_string(),
            database_name: Some(DEFAULT_DATABASE.to_string()),
            sql_text: format!("SELECT {index} FROM t"),
            duration_ms: Some(index_i64 * 10),
            row_count: Some(index_i64),
            affected_rows: Some(0),
            success: true,
            error_message: None,
        };
        history::insert_history(&conn, &entry).expect("insert should work");
    }
}

#[test]
fn test_list_history_empty() {
    let state = common::test_app_state();
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("should list");
    assert!(page.entries.is_empty());
    assert_eq!(page.total, 0);
}

#[test]
fn test_list_history_with_entries() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "p1", 5);
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("should list");
    assert_eq!(sorted_sql(&page), sample_sql(5));
    assert_eq!(page.total, 5);
}

#[test]
fn test_list_history_pagination() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "p1", 15);
    let page1 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("page 1");
    let first_page_sql = sql_texts(&page1);
    assert_eq!(page1.total, 15);

    let page2 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 2,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("page 2");
    assert_eq!(page2.total, 15);

    let everything = list_all_p1_entries(&state, None);
    let all_sql = sql_texts(&everything);
    assert_eq!(sorted_sql(&everything), sample_sql(15));
    let page_size = usize::try_from(SAMPLE_PAGE_SIZE).expect("page size fits usize");
    let (expected_first_page, expected_second_page) = all_sql.split_at(page_size);
    assert_eq!(first_page_sql, expected_first_page);
    assert_eq!(sql_texts(&page2), expected_second_page);
}

#[test]
fn test_list_history_search() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "p1", 10);
    // Insert a distinctive entry
    {
        let conn = state.db.lock().expect("db lock");
        let entry = NewHistoryEntry {
            connection_id: "p1".to_string(),
            database_name: None,
            sql_text: "INSERT INTO special_table VALUES (42)".to_string(),
            duration_ms: Some(5),
            row_count: Some(1),
            affected_rows: Some(1),
            success: true,
            error_message: None,
        };
        history::insert_history(&conn, &entry).expect("insert");
    }

    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: Some("special_table".to_string()),
            since: None,
        },
    )
    .expect("search");
    assert_eq!(
        sql_texts(&page),
        vec!["INSERT INTO special_table VALUES (42)"]
    );
}

#[test]
fn test_list_history_connection_isolation() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "p1", 3);
    insert_sample_entries(&state, "p2", 2);

    let page1 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("p1");
    assert_eq!(page1.total, 3);

    let page2 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p2".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("p2");
    assert_eq!(page2.total, 2);
}

#[test]
fn test_delete_history_entry() {
    let state = common::test_app_state();
    let id = {
        let conn = state.db.lock().expect("db lock");
        let entry = NewHistoryEntry {
            connection_id: "p1".to_string(),
            database_name: None,
            sql_text: "SELECT 1".to_string(),
            duration_ms: Some(10),
            row_count: Some(1),
            affected_rows: Some(0),
            success: true,
            error_message: None,
        };
        history::insert_history(&conn, &entry).expect("insert")
    };

    let deleted = delete_history_entry_impl(&state, id).expect("should delete");
    assert!(deleted);

    // Verify it's gone
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 0);
}

#[test]
fn test_delete_nonexistent_history_entry() {
    let state = common::test_app_state();
    let deleted = delete_history_entry_impl(&state, 99999).expect("should not error");
    assert!(!deleted);
}

#[test]
fn test_clear_history() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "p1", 5);
    insert_sample_entries(&state, "p2", 3);

    let cleared = clear_history_impl(&state, "p1").expect("should clear");
    assert_eq!(cleared, 5);

    // p1 should be empty
    let page1 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("p1");
    assert_eq!(page1.total, 0);

    // p2 should still have 3
    let page2 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p2".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("p2");
    assert_eq!(page2.total, 3);
}

// ── session_id resolution fallback ────────────────────────────────────────

#[test]
fn test_list_history_unknown_session_id_falls_back_to_raw_id() {
    let state = common::test_app_state();
    // Insert entries keyed by "profile-abc" (simulating writes via resolved profile_id)
    insert_sample_entries(&state, "profile-abc", 3);

    // When the registry has no entry for "profile-abc", get_profile_id returns None
    // and unwrap_or_else falls back to the raw id — so we still find the entries.
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "profile-abc".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("should list");
    assert_eq!(page.total, 3);
    assert_eq!(sorted_sql(&page), sample_sql(3));
}

#[test]
fn test_clear_history_unknown_session_id_falls_back_to_raw_id() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "profile-xyz", 4);

    // Registry is empty, so clear_history_impl falls back to raw id
    let cleared = clear_history_impl(&state, "profile-xyz").expect("should clear");
    assert_eq!(cleared, 4);

    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "profile-xyz".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 0);
}

// ── prune_all_history ─────────────────────────────────────────────────────

#[test]
fn test_prune_all_history_empty_db() {
    let state = common::test_app_state();
    let conn = state.db.lock().expect("db lock");
    let pruned = history::prune_all_history(&conn).expect("prune should succeed");
    assert_eq!(pruned, 0);
}

#[test]
fn test_prune_all_history_recent_entries() {
    let state = common::test_app_state();
    // Insert entries for multiple connections
    insert_sample_entries(&state, "conn-a", 3);
    insert_sample_entries(&state, "conn-b", 2);

    let conn = state.db.lock().expect("db lock");
    // All entries are recent, so nothing should be pruned
    let pruned = history::prune_all_history(&conn).expect("prune should succeed");
    assert_eq!(pruned, 0);
}

// ── insert_history_batch edge cases ───────────────────────────────────────

#[test]
fn test_insert_history_batch_empty() {
    let state = common::test_app_state();
    let conn = state.db.lock().expect("db lock");
    // Empty batch should succeed without inserting anything
    history::insert_history_batch(&conn, &[]).expect("empty batch should succeed");

    drop(conn);
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "any".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 0);
}

// ── list_history page zero defaults ───────────────────────────────────────

#[test]
fn test_list_history_page_zero_clamps_to_one() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "p1", 5);
    // Page 0 should be clamped to page 1 internally
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 0,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("page 0 should work");
    assert_eq!(sorted_sql(&page), sample_sql(5));
    assert_eq!(page.page, 1);
}

// ── Error entry fields ───────────────────────────────────────────────────

#[test]
fn test_list_history_error_entry_fields() {
    let state = common::test_app_state();
    {
        let conn = state.db.lock().expect("db lock");
        let entry = history::NewHistoryEntry {
            connection_id: "p1".to_string(),
            database_name: Some(DEFAULT_DATABASE.to_string()),
            sql_text: "DROP TABLE oops".to_string(),
            duration_ms: Some(3),
            row_count: Some(0),
            affected_rows: Some(0),
            success: false,
            error_message: Some("Table does not exist".to_string()),
        };
        history::insert_history(&conn, &entry).expect("insert");
    }

    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(sql_texts(&page), vec!["DROP TABLE oops"]);
    let entry = &page.entries[0];
    assert!(!entry.success);
    assert_eq!(entry.error_message.as_deref(), Some("Table does not exist"));
    assert_eq!(entry.database_name.as_deref(), Some(DEFAULT_DATABASE));
    assert_eq!(entry.duration_ms, Some(3));
}

// ── Search with no matches ───────────────────────────────────────────────

#[test]
fn test_list_history_search_no_matches() {
    let state = common::test_app_state();
    insert_sample_entries(&state, "p1", 5);
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: Some("NONEXISTENT_KEYWORD".to_string()),
            since: None,
        },
    )
    .expect("search");
    assert!(page.entries.is_empty());
    assert_eq!(page.total, 0);
}

// ── Time-range (`since`) filtering ────────────────────────────────────────

/// Insert a history entry with an explicit `timestamp` so time-range filters
/// can be exercised deterministically.
struct TimedEntry<'a> {
    connection_id: &'a str,
    sql_text: &'a str,
    timestamp: &'a str,
}

fn insert_entry_at(state: &sqllumen_lib::state::AppState, entry: TimedEntry<'_>) {
    let TimedEntry {
        connection_id,
        sql_text,
        timestamp,
    } = entry;
    let conn = state.db.lock().expect("db lock");
    conn.execute(
        "INSERT INTO query_history (connection_id, database_name, sql_text, timestamp, success)
         VALUES (?1, NULL, ?2, ?3, 1)",
        rusqlite::params![connection_id, sql_text, timestamp],
    )
    .expect("insert with explicit timestamp");
}

fn insert_p1_entry_at(state: &sqllumen_lib::state::AppState, sql_text: &str, timestamp: &str) {
    insert_entry_at(
        state,
        TimedEntry {
            connection_id: "p1",
            sql_text,
            timestamp,
        },
    );
}

#[test]
fn test_list_history_since_filters_total_and_entries() {
    let state = common::test_app_state();
    // Two recent (within 24h) and three old (well beyond) entries.
    insert_p1_entry_at(&state, "SELECT recent_a", "2025-05-29T10:00:00+00:00");
    insert_p1_entry_at(&state, "SELECT recent_b", "2025-05-29T09:00:00+00:00");
    insert_p1_entry_at(&state, "SELECT old_a", "2025-01-01T00:00:00+00:00");
    insert_p1_entry_at(&state, "SELECT old_b", "2025-01-02T00:00:00+00:00");
    insert_p1_entry_at(&state, "SELECT old_c", "2025-01-03T00:00:00+00:00");

    // Without a cutoff, all five are visible.
    let all = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("all");
    assert_eq!(all.total, 5);
    assert_eq!(
        sql_texts(&all),
        vec![
            "SELECT recent_a",
            "SELECT recent_b",
            "SELECT old_c",
            "SELECT old_b",
            "SELECT old_a",
        ]
    );

    // With a cutoff in mid-May, both `total` and `entries` reflect only the
    // two recent entries — the count is scoped to the time window.
    let recent = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: Some("2025-05-01T00:00:00+00:00".to_string()),
        },
    )
    .expect("recent");
    assert_eq!(recent.total, 2, "total must be scoped to the time window");
    assert_eq!(
        sql_texts(&recent),
        vec!["SELECT recent_a", "SELECT recent_b"]
    );
}

#[test]
fn test_list_history_since_combined_with_search() {
    let state = common::test_app_state();
    insert_p1_entry_at(&state, "SELECT * FROM orders", "2025-05-29T10:00:00+00:00");
    insert_p1_entry_at(&state, "SELECT * FROM users", "2025-05-29T09:00:00+00:00");
    insert_p1_entry_at(&state, "SELECT * FROM orders", "2025-01-01T00:00:00+00:00");

    // search + since must compose: only recent "orders" queries.
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: Some("orders".to_string()),
            since: Some("2025-05-01T00:00:00+00:00".to_string()),
        },
    )
    .expect("search + since");
    assert_eq!(page.total, 1);
    assert_eq!(sql_texts(&page), vec!["SELECT * FROM orders"]);
}

#[test]
fn test_list_history_since_paginates_within_window() {
    let state = common::test_app_state();
    // Five recent entries (descending timestamps) and one old entry.
    for index in 0..5 {
        insert_entry_at(
            &state,
            TimedEntry {
                connection_id: "p1",
                sql_text: &format!("SELECT recent_{index}"),
                timestamp: &format!("2025-05-29T1{index}:00:00+00:00"),
            },
        );
    }
    insert_p1_entry_at(&state, "SELECT old", "2025-01-01T00:00:00+00:00");

    let since = Some("2025-05-01T00:00:00+00:00");
    let page1 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 2,
            search: None,
            since: since.map(str::to_string),
        },
    )
    .expect("page 1");
    assert_eq!(
        page1.total, 5,
        "total counts only entries within the window"
    );
    assert_eq!(
        sql_texts(&page1),
        vec!["SELECT recent_4", "SELECT recent_3"]
    );

    // Page 3 (offset 4) yields the final recent entry; the old one is excluded.
    let page3 = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 3,
            page_size: 2,
            search: None,
            since: since.map(str::to_string),
        },
    )
    .expect("page 3");
    assert_eq!(page3.total, 5);
    assert_eq!(sql_texts(&page3), vec!["SELECT recent_0"]);
}

#[test]
fn test_list_history_returns_error_when_db_lock_is_poisoned() {
    let state = common::test_app_state();
    common::poison_mutex(&state.db);

    let error = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect_err("poisoned db lock should fail");
    assert!(
        error.contains("poison") || error.contains("Poison"),
        "expected poison-lock error, got: {error}"
    );
}

// ── Batch insert and verify fields ───────────────────────────────────────

#[test]
fn test_insert_history_batch_with_mixed_entries() {
    let state = common::test_app_state();
    let entries = vec![
        history::NewHistoryEntry {
            connection_id: "p1".to_string(),
            database_name: Some("db1".to_string()),
            sql_text: "SELECT 1".to_string(),
            duration_ms: Some(5),
            row_count: Some(1),
            affected_rows: Some(0),
            success: true,
            error_message: None,
        },
        history::NewHistoryEntry {
            connection_id: "p1".to_string(),
            database_name: None,
            sql_text: "BAD QUERY".to_string(),
            duration_ms: Some(2),
            row_count: Some(0),
            affected_rows: Some(0),
            success: false,
            error_message: Some("syntax error".to_string()),
        },
    ];

    {
        let conn = state.db.lock().expect("db lock");
        history::insert_history_batch(&conn, &entries).expect("batch insert");
    }

    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 2);
    // Entries are ordered by timestamp DESC; both have the same timestamp, so check presence
    let has_success = page
        .entries
        .iter()
        .any(|entry| entry.success && entry.sql_text == "SELECT 1");
    let has_error = page
        .entries
        .iter()
        .any(|entry| !entry.success && entry.error_message.as_deref() == Some("syntax error"));
    assert!(has_success);
    assert!(has_error);
}

// ── Error-path coverage: trigger map_err closures ────────────────────────

/// Drop the `query_history` table so that subsequent `*_impl` calls hit the
/// `map_err(|e| e.to_string())` closures in `commands/history.rs`.
#[test]
fn test_list_history_impl_error_when_table_missing() {
    let state = common::test_app_state();
    {
        let conn = state.db.lock().expect("db lock");
        conn.execute_batch("DROP TABLE IF EXISTS query_history")
            .expect("drop");
    }
    let result = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: None,
        },
    );
    assert!(
        result.is_err(),
        "should error when query_history table is missing"
    );
    assert!(
        result.unwrap_err().contains("no such table"),
        "error should mention missing table"
    );
}

#[test]
fn test_delete_history_entry_impl_error_when_table_missing() {
    let state = common::test_app_state();
    {
        let conn = state.db.lock().expect("db lock");
        conn.execute_batch("DROP TABLE IF EXISTS query_history")
            .expect("drop");
    }
    let result = delete_history_entry_impl(&state, 1);
    assert!(
        result.is_err(),
        "should error when query_history table is missing"
    );
}

#[test]
fn test_clear_history_impl_error_when_table_missing() {
    let state = common::test_app_state();
    {
        let conn = state.db.lock().expect("db lock");
        conn.execute_batch("DROP TABLE IF EXISTS query_history")
            .expect("drop");
    }
    let result = clear_history_impl(&state, "p1");
    assert!(
        result.is_err(),
        "should error when query_history table is missing"
    );
}

// ── Serde deserialization coverage ───────────────────────────────────────

#[test]
fn test_history_entry_deserialize_from_json() {
    use sqllumen_lib::db::history::HistoryEntry;

    let json = serde_json::json!({
        "id": 42,
        "connectionId": DEFAULT_CONNECTION_ID,
        "databaseName": "mydb",
        "sqlText": "SELECT * FROM users",
        "timestamp": "2025-06-01T12:00:00Z",
        "durationMs": 150,
        "rowCount": 10,
        "affectedRows": 0,
        "success": true,
        "errorMessage": null
    });

    let entry: HistoryEntry =
        serde_json::from_value(json).expect("should deserialize HistoryEntry");
    assert_eq!(entry.id, 42);
    assert_eq!(entry.connection_id, DEFAULT_CONNECTION_ID);
    assert_eq!(entry.database_name.as_deref(), Some("mydb"));
    assert_eq!(entry.sql_text, "SELECT * FROM users");
    assert_eq!(entry.timestamp, "2025-06-01T12:00:00Z");
    assert_eq!(entry.duration_ms, Some(150));
    assert_eq!(entry.row_count, Some(10));
    assert_eq!(entry.affected_rows, Some(0));
    assert!(entry.success);
    assert!(entry.error_message.is_none());
}

#[test]
fn test_history_page_deserialize_from_json() {
    use sqllumen_lib::db::history::HistoryPage;

    let json = serde_json::json!({
        "entries": [
            {
                "id": 1,
                "connectionId": "c1",
                "databaseName": null,
                "sqlText": "SELECT 1",
                "timestamp": "2025-01-01T00:00:00Z",
                "durationMs": 5,
                "rowCount": 1,
                "affectedRows": 0,
                "success": true,
                "errorMessage": null
            }
        ],
        "total": 100,
        "page": 1,
        "pageSize": 25
    });

    let page: HistoryPage = serde_json::from_value(json).expect("should deserialize HistoryPage");
    assert_eq!(page.total, 100);
    assert_eq!(page.page, 1);
    assert_eq!(page.page_size, 25);
    let ids_and_sql: Vec<(i64, &str)> = page
        .entries
        .iter()
        .map(|entry| (entry.id, entry.sql_text.as_str()))
        .collect();
    assert_eq!(ids_and_sql, vec![(1, "SELECT 1")]);
}

const CHRONO_WHOLE_SECOND_PRECISION: u8 = 0;
const CHRONO_NANOSECOND_PRECISION: u8 = 9;

fn chrono_style_timestamp(timestamp: Timestamp, precision: u8) -> String {
    DateTimePrinter::new()
        .precision(Some(precision))
        .timestamp_with_offset_to_string(&timestamp, Offset::UTC)
}

fn list_all_p1_entries(
    state: &sqllumen_lib::state::AppState,
    since: Option<&str>,
) -> history::HistoryPage {
    list_history_impl(
        state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: since.map(str::to_string),
        },
    )
    .expect("list history")
}

fn sql_texts(page: &history::HistoryPage) -> Vec<&str> {
    page.entries
        .iter()
        .map(|entry| entry.sql_text.as_str())
        .collect()
}

#[test]
fn test_history_orders_chrono_and_jiff_rows_by_time() {
    let state = common::test_app_state();
    let at = |nanoseconds: i32| utc_timestamp(civil::date(2025, 5, 29).at(10, 0, 0, nanoseconds));
    insert_p1_entry_at(&state, "old whole second", "2025-05-29T10:00:00+00:00");
    insert_p1_entry_at(&state, "old millis", "2025-05-29T10:00:00.123+00:00");
    insert_p1_entry_at(&state, "old nanos", "2025-05-29T10:00:00.123456789+00:00");
    insert_p1_entry_at(&state, "new early", &stored_timestamp(at(50_000_000)));
    insert_p1_entry_at(&state, "new late", &stored_timestamp(at(123_457_000)));

    let page = list_all_p1_entries(&state, None);

    assert_eq!(
        sql_texts(&page),
        vec![
            "new late",
            "old nanos",
            "old millis",
            "new early",
            "old whole second"
        ]
    );
}

#[test]
fn test_history_since_in_zulu_format_filters_mixed_rows() {
    let state = common::test_app_state();
    let at = |nanoseconds: i32| utc_timestamp(civil::date(2025, 5, 29).at(10, 0, 0, nanoseconds));
    insert_p1_entry_at(&state, "old whole second", "2025-05-29T10:00:00+00:00");
    insert_p1_entry_at(&state, "old millis", "2025-05-29T10:00:00.123+00:00");
    insert_p1_entry_at(&state, "new early", &stored_timestamp(at(50_000_000)));
    insert_p1_entry_at(&state, "new late", &stored_timestamp(at(123_457_000)));

    let page = list_all_p1_entries(&state, Some("2025-05-29T10:00:00.100Z"));

    assert_eq!(page.total, 2);
    assert_eq!(sql_texts(&page), vec!["new late", "old millis"]);
}

#[test]
fn test_history_since_rejects_unparseable_cutoff() {
    let state = common::test_app_state();

    let error = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "p1".to_string(),
            page: 1,
            page_size: SAMPLE_PAGE_SIZE,
            search: None,
            since: Some("yesterday".to_string()),
        },
    )
    .expect_err("an unparseable since cutoff should fail");

    assert!(
        error.contains("invalid history since timestamp"),
        "unexpected error: {error}"
    );
}

#[test]
fn test_prune_history_removes_expired_rows_in_both_formats() {
    let state = common::test_app_state();
    let now = Timestamp::now();
    let expired = days_before(now, 91);
    let retained = days_before(now, 89);
    insert_p1_entry_at(
        &state,
        "old expired whole second",
        &chrono_style_timestamp(expired, CHRONO_WHOLE_SECOND_PRECISION),
    );
    insert_p1_entry_at(
        &state,
        "old expired nanos",
        &chrono_style_timestamp(expired, CHRONO_NANOSECOND_PRECISION),
    );
    insert_p1_entry_at(&state, "new expired", &stored_timestamp(expired));
    insert_p1_entry_at(
        &state,
        "old retained nanos",
        &chrono_style_timestamp(retained, CHRONO_NANOSECOND_PRECISION),
    );
    insert_p1_entry_at(&state, "new retained", &stored_timestamp(retained));

    let pruned = {
        let conn = state.db.lock().expect("db lock");
        history::prune_history_for_connection(&conn, "p1").expect("prune history")
    };

    assert_eq!(pruned, 3);
    let page = list_all_p1_entries(&state, None);
    let mut remaining = sql_texts(&page);
    remaining.sort_unstable();
    assert_eq!(remaining, vec!["new retained", "old retained nanos"]);
}
