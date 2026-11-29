//! Integration tests for query executor helper functions and file I/O.
//! These tests do not require a real MySQL connection — they test the
//! SQL parsing, comment stripping, read-only enforcement, and file I/O logic.

use sqllumen_lib::mysql::query_executor::{
    evict_results_impl, find_with_main_keyword, get_first_keyword, has_top_level_limit,
    inject_limit_into_select, is_read_only_allowed, is_select_like, needs_auto_limit,
    read_file_impl, strip_non_executable_comments, touch_results_impl, write_file_impl,
};
use sqllumen_lib::mysql::result_view::fetch_result_window_impl;
use sqllumen_lib::state::AppState;

use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::editor_session_fixtures::EDITOR_TAB;
use crate::common::result_cache_expiry::wait_for_ttl_expiry;

// ── Comment stripping ─────────────────────────────────────────────────────────

#[test]
fn strip_block_comment_replaces_with_space() {
    let stripped = strip_non_executable_comments("SELECT /* hi */ 1");
    assert!(!stripped.contains("/* hi */"));
    assert!(stripped.contains("SELECT"));
    assert!(stripped.contains("1"));
}

#[test]
fn strip_preserves_executable_comment() {
    let sql = "/*!50001 SELECT 1 */";
    let stripped = strip_non_executable_comments(sql);
    assert!(stripped.contains("/*!50001 SELECT 1 */"));
}

#[test]
fn strip_preserves_optimizer_hint() {
    let sql = "SELECT /*+ NO_INDEX_MERGE(t) */ * FROM t";
    let stripped = strip_non_executable_comments(sql);
    assert!(stripped.contains("/*+ NO_INDEX_MERGE(t) */"));
}

#[test]
fn strip_removes_line_comment() {
    let stripped = strip_non_executable_comments("SELECT 1 -- my comment\nFROM t");
    assert!(!stripped.contains("my comment"));
    assert!(stripped.contains("FROM t"));
}

#[test]
fn strip_removes_hash_comment() {
    let stripped = strip_non_executable_comments("SELECT 1 # hash comment\nFROM t");
    assert!(!stripped.contains("hash comment"));
    assert!(stripped.contains("FROM t"));
}

#[test]
fn strip_preserves_string_literals() {
    let sql = "SELECT '-- not a comment' FROM t";
    let stripped = strip_non_executable_comments(sql);
    assert!(stripped.contains("'-- not a comment'"));
}

// ── Keyword extraction ────────────────────────────────────────────────────────

#[test]
fn first_keyword_select() {
    assert_eq!(get_first_keyword("SELECT * FROM t"), "SELECT");
}

#[test]
fn first_keyword_insert() {
    assert_eq!(get_first_keyword("  INSERT INTO t VALUES (1)"), "INSERT");
}

#[test]
fn first_keyword_empty() {
    assert_eq!(get_first_keyword(""), "");
}

// ── SELECT detection ─────────────────────────────────────────────────────────

#[test]
fn is_select_like_returns_true_for_select_variants() {
    assert!(is_select_like("SELECT"));
    assert!(is_select_like("SHOW"));
    assert!(is_select_like("DESCRIBE"));
    assert!(is_select_like("DESC"));
    assert!(is_select_like("EXPLAIN"));
    // CALL is no longer in is_select_like — handled via dedicated execute_call_query path
    assert!(!is_select_like("CALL"));
    // WITH is no longer in is_select_like — handled via find_with_main_keyword
    assert!(!is_select_like("WITH"));
}

#[test]
fn is_select_like_returns_false_for_dml() {
    assert!(!is_select_like("INSERT"));
    assert!(!is_select_like("UPDATE"));
    assert!(!is_select_like("DELETE"));
}

// ── Auto-LIMIT detection ──────────────────────────────────────────────────────

#[test]
fn needs_auto_limit_for_select_without_limit() {
    assert!(needs_auto_limit("SELECT * FROM users"));
    assert!(needs_auto_limit(
        "SELECT id, name FROM orders WHERE status = 'active'"
    ));
}

#[test]
fn no_auto_limit_when_limit_present() {
    assert!(!needs_auto_limit("SELECT * FROM t LIMIT 50"));
    assert!(!needs_auto_limit("SELECT * FROM t LIMIT 10, 20"));
    assert!(!needs_auto_limit("SELECT * FROM t LIMIT 10 OFFSET 5"));
}

#[test]
fn no_auto_limit_for_non_select() {
    assert!(!needs_auto_limit("SHOW TABLES"));
    assert!(!needs_auto_limit("DESCRIBE users"));
    assert!(!needs_auto_limit("INSERT INTO t VALUES (1)"));
    assert!(!needs_auto_limit("UPDATE t SET x=1"));
}

#[test]
fn auto_limit_with_cte_select() {
    assert!(needs_auto_limit("WITH cte AS (SELECT 1) SELECT * FROM cte"));
    assert!(!needs_auto_limit(
        "WITH cte AS (SELECT 1) SELECT * FROM cte LIMIT 10"
    ));
    assert!(!needs_auto_limit(
        "WITH cte AS (SELECT 1) INSERT INTO t SELECT * FROM cte"
    ));
}

#[test]
fn auto_limit_subquery_limit_not_top_level() {
    assert!(needs_auto_limit(
        "SELECT * FROM (SELECT id FROM users LIMIT 10) t"
    ));
}

#[test]
fn auto_limit_string_literal_limit() {
    assert!(needs_auto_limit(
        "SELECT * FROM t WHERE desc = 'LIMIT 1000'"
    ));
}

#[test]
fn has_top_level_limit_basic() {
    assert!(has_top_level_limit("SELECT * FROM t LIMIT 10"));
    assert!(!has_top_level_limit("SELECT * FROM t"));
}

#[test]
fn has_top_level_limit_in_subquery() {
    assert!(!has_top_level_limit(
        "SELECT * FROM (SELECT id FROM users LIMIT 10) t"
    ));
}

#[test]
fn has_top_level_limit_in_string() {
    assert!(!has_top_level_limit(
        "SELECT * FROM t WHERE desc = 'LIMIT 1000'"
    ));
}

#[test]
fn has_top_level_limit_with_subquery_and_outer_limit() {
    assert!(has_top_level_limit(
        "SELECT * FROM (SELECT id FROM users) t LIMIT 10"
    ));
}

#[test]
fn find_with_main_keyword_select() {
    assert_eq!(
        find_with_main_keyword("WITH cte AS (SELECT 1) SELECT * FROM cte"),
        "SELECT"
    );
}

#[test]
fn find_with_main_keyword_insert() {
    assert_eq!(
        find_with_main_keyword("WITH cte AS (SELECT 1) INSERT INTO t SELECT * FROM cte"),
        "INSERT"
    );
}

#[test]
fn find_with_main_keyword_recursive() {
    assert_eq!(
        find_with_main_keyword("WITH RECURSIVE cte AS (SELECT 1) SELECT * FROM cte"),
        "SELECT"
    );
}

#[test]
fn find_with_main_keyword_delete() {
    assert_eq!(
        find_with_main_keyword(
            "WITH cte AS (SELECT 1) DELETE FROM t WHERE id IN (SELECT * FROM cte)"
        ),
        "DELETE"
    );
}

#[test]
fn find_with_main_keyword_not_with() {
    // Input that doesn't start with WITH should return empty
    assert_eq!(find_with_main_keyword("SELECT * FROM t"), "");
}

#[test]
fn read_only_blocks_with_dml() {
    assert!(!is_read_only_allowed(
        "WITH cte AS (SELECT 1) DELETE FROM t"
    ));
    assert!(!is_read_only_allowed(
        "WITH cte AS (SELECT 1) INSERT INTO t SELECT * FROM cte"
    ));
}

#[test]
fn read_only_blocks_set_persist() {
    assert!(!is_read_only_allowed("SET PERSIST max_connections = 100"));
    assert!(!is_read_only_allowed(
        "SET PERSIST_ONLY max_connections = 100"
    ));
    assert!(!is_read_only_allowed("SET PASSWORD = 'newpass'"));
    assert!(!is_read_only_allowed("SET @@GLOBAL.max_connections = 100"));
}

#[test]
fn read_only_allows_set_session_forms() {
    assert!(is_read_only_allowed("SET SESSION wait_timeout = 60"));
    assert!(is_read_only_allowed("SET LOCAL wait_timeout = 60"));
    assert!(is_read_only_allowed("SET @@session.wait_timeout = 60"));
}

#[test]
fn first_keyword_executable_comment() {
    assert_eq!(get_first_keyword("/*!50001 DELETE FROM t */"), "DELETE");
    assert_eq!(get_first_keyword("/*!50708 SELECT * FROM t */"), "SELECT");
}

#[test]
fn first_keyword_executable_comment_no_version() {
    // Executable comment without version number
    assert_eq!(get_first_keyword("/*!SELECT * FROM t */"), "SELECT");
}

// ── LIMIT injection ───────────────────────────────────────────────────────────

#[test]
fn inject_limit_appends_at_end() {
    let result = inject_limit_into_select("SELECT * FROM t", 1000);
    assert_eq!(result, "SELECT * FROM t LIMIT 1000");
}

#[test]
fn inject_limit_strips_trailing_semicolon() {
    let result = inject_limit_into_select("SELECT * FROM t;", 100);
    assert_eq!(result, "SELECT * FROM t LIMIT 100");
}

#[test]
fn inject_limit_before_for_update() {
    let result = inject_limit_into_select("SELECT id FROM t FOR UPDATE", 10);
    let limit_pos = result.find("LIMIT").expect("LIMIT should be present");
    let for_pos = result
        .find("FOR UPDATE")
        .expect("FOR UPDATE should be present");
    assert!(limit_pos < for_pos, "LIMIT should precede FOR UPDATE");
}

#[test]
fn inject_limit_before_for_share() {
    let result = inject_limit_into_select("SELECT id FROM t FOR SHARE", 10);
    assert!(result.contains("LIMIT 10"));
    let limit_pos = result.find("LIMIT").unwrap();
    let for_pos = result.find("FOR SHARE").unwrap();
    assert!(limit_pos < for_pos);
}

#[test]
fn inject_limit_before_lock_in_share_mode() {
    let result = inject_limit_into_select("SELECT id FROM t LOCK IN SHARE MODE", 10);
    assert!(result.contains("LIMIT 10"));
    let limit_pos = result.find("LIMIT").unwrap();
    let lock_pos = result.find("LOCK IN SHARE MODE").unwrap();
    assert!(limit_pos < lock_pos);
}

#[test]
fn inject_limit_skips_into_outfile() {
    let result = inject_limit_into_select("SELECT * FROM t INTO OUTFILE '/tmp/out.csv'", 1000);
    assert!(
        result.contains("INTO OUTFILE"),
        "INTO OUTFILE should be preserved"
    );
    assert!(
        !result.contains("LIMIT"),
        "LIMIT should not be injected for INTO OUTFILE"
    );
}

// ── Read-only enforcement ─────────────────────────────────────────────────────

#[test]
fn read_only_allows_select() {
    assert!(is_read_only_allowed("SELECT * FROM t"));
}

#[test]
fn read_only_allows_show() {
    assert!(is_read_only_allowed("SHOW DATABASES"));
}

#[test]
fn read_only_allows_describe() {
    assert!(is_read_only_allowed("DESCRIBE users"));
    assert!(is_read_only_allowed("DESC users"));
}

#[test]
fn read_only_allows_explain() {
    assert!(is_read_only_allowed("EXPLAIN SELECT * FROM t"));
}

#[test]
fn read_only_allows_with() {
    assert!(is_read_only_allowed(
        "WITH cte AS (SELECT 1) SELECT * FROM cte"
    ));
}

#[test]
fn read_only_allows_use() {
    assert!(is_read_only_allowed("USE mydb"));
}

#[test]
fn read_only_allows_set_session() {
    assert!(is_read_only_allowed("SET session_timeout = 30"));
    assert!(is_read_only_allowed("SET @@session.timeout = 30"));
}

#[test]
fn read_only_blocks_set_global() {
    assert!(!is_read_only_allowed("SET GLOBAL max_connections = 100"));
}

#[test]
fn read_only_blocks_insert() {
    assert!(!is_read_only_allowed("INSERT INTO t (id) VALUES (1)"));
}

#[test]
fn read_only_blocks_update() {
    assert!(!is_read_only_allowed("UPDATE t SET x = 1 WHERE id = 1"));
}

#[test]
fn read_only_blocks_delete() {
    assert!(!is_read_only_allowed("DELETE FROM t WHERE id = 1"));
}

#[test]
fn read_only_blocks_create() {
    assert!(!is_read_only_allowed("CREATE TABLE new_t (id INT)"));
}

#[test]
fn read_only_blocks_drop() {
    assert!(!is_read_only_allowed("DROP TABLE t"));
}

#[test]
fn read_only_blocks_truncate() {
    assert!(!is_read_only_allowed("TRUNCATE TABLE t"));
}

#[test]
fn read_only_with_leading_block_comment() {
    assert!(!is_read_only_allowed("/* comment */ DELETE FROM t"));
    assert!(is_read_only_allowed("/* comment */ SELECT * FROM t"));
}

#[test]
fn read_only_with_leading_line_comment() {
    assert!(!is_read_only_allowed("-- comment\nDELETE FROM t"));
}

#[test]
fn read_only_with_leading_hash_comment() {
    assert!(!is_read_only_allowed("# comment\nDELETE FROM t"));
}

#[test]
fn read_only_allows_empty_statement() {
    assert!(is_read_only_allowed(""));
    assert!(is_read_only_allowed("   "));
}

#[test]
fn read_only_allows_bare_set() {
    // Bare SET with no second word — allowed by default
    assert!(is_read_only_allowed("SET"));
}

#[test]
fn read_only_allows_set_user_variable() {
    assert!(is_read_only_allowed("SET @myvar = 42"));
}

#[test]
fn read_only_blocks_set_persist_only_scoped() {
    assert!(!is_read_only_allowed("SET @@PERSIST.max_connections = 100"));
    assert!(!is_read_only_allowed(
        "SET @@PERSIST_ONLY.max_connections = 100"
    ));
}

#[test]
fn read_only_executable_comment_select() {
    // Executable comment containing SELECT should be allowed
    assert!(is_read_only_allowed("/*!50001 SELECT * FROM t */"));
}

#[test]
fn read_only_executable_comment_delete_blocked() {
    // Executable comment containing DELETE should be blocked
    assert!(!is_read_only_allowed("/*!50001 DELETE FROM t */"));
}

// ── Evict results ─────────────────────────────────────────────────────────────

#[test]
fn evict_results_removes_stored_result() {
    let state = crate::common::test_app_state();

    // Insert a result manually
    state.result_cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(DEFAULT_CONNECTION_ID, EDITOR_TAB),
        vec![crate::common::stored_result(
            "qid-1",
            vec![crate::common::column_meta("id", "INT")],
            vec![vec![serde_json::json!(1)]],
        )],
    );

    // Verify it exists
    assert!(
        state
            .result_cache
            .get(DEFAULT_CONNECTION_ID, EDITOR_TAB)
            .is_available()
    );

    // Evict
    evict_results_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: EDITOR_TAB.to_string(),
        },
    );

    // Verify gone
    assert!(
        !state
            .result_cache
            .get(DEFAULT_CONNECTION_ID, EDITOR_TAB)
            .is_available()
    );
}

#[test]
fn evict_results_no_op_when_not_found() {
    let state = crate::common::test_app_state();
    // Should not panic
    evict_results_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: "conn-missing".to_string(),
            tab_id: "tab-missing".to_string(),
        },
    );
}

#[test]
fn touch_results_reports_available_for_cached_entry() {
    let state = crate::common::test_app_state();

    state.result_cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(DEFAULT_CONNECTION_ID, EDITOR_TAB),
        vec![crate::common::stored_result(
            "qid-1",
            vec![crate::common::column_meta("id", "INT")],
            vec![vec![serde_json::json!(1)]],
        )],
    );

    let status = touch_results_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: EDITOR_TAB.to_string(),
        },
    );

    assert_eq!(status, serde_json::json!({ "status": "available" }));
}

#[test]
fn touch_results_reports_missing_for_unknown_entry() {
    let state = crate::common::test_app_state();

    let status = touch_results_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: "tab-missing".to_string(),
        },
    );

    assert_eq!(status, serde_json::json!({ "status": "missing" }));
}

#[test]
fn touch_results_reports_expired_for_removed_entry() {
    let state = crate::common::test_app_state();

    state.result_cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(DEFAULT_CONNECTION_ID, EDITOR_TAB),
        vec![crate::common::stored_result("qid-1", vec![], vec![])],
    );
    state.result_cache.remove(DEFAULT_CONNECTION_ID, EDITOR_TAB);
    state.result_cache.run_pending_tasks();

    let status = touch_results_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: EDITOR_TAB.to_string(),
        },
    );

    assert_eq!(status, serde_json::json!({ "status": "expired" }));
}

#[test]
fn touch_results_reports_available_after_spill_rewarm() {
    let state = crate::common::test_app_state();
    let tmp = tempfile::tempdir().expect("tempdir");
    let cache =
        sqllumen_lib::mysql::result_cache::ResultCache::new_for_test(1, tmp.path().to_path_buf());

    cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new(DEFAULT_CONNECTION_ID, EDITOR_TAB),
        vec![crate::common::stored_result(
            "qid-1",
            vec![],
            vec![vec![serde_json::json!(1)]],
        )],
    );

    assert!(
        wait_for_ttl_expiry(&cache),
        "the entry should expire into the spill"
    );

    let state = AppState {
        result_cache: std::sync::Arc::new(cache),
        ..state
    };

    let status = touch_results_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: EDITOR_TAB.to_string(),
        },
    );

    assert_eq!(status, serde_json::json!({ "status": "available" }));
}

// ── Fetch result window ───────────────────────────────────────────────────────

#[test]
fn fetch_result_window_happy_path() {
    let state = crate::common::test_app_state();

    let rows: Vec<Vec<serde_json::Value>> = (1i64..=5)
        .map(|index| vec![serde_json::json!(index)])
        .collect();

    state.result_cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("c1", "t1"),
        vec![crate::common::stored_result(
            "q1",
            vec![crate::common::column_meta("n", "INT")],
            rows.clone(),
        )],
    );

    let result = fetch_result_window_impl(
        &state,
        &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 0,
                query_id: "q1".to_string(),
            },
            view_version: 1,
            offset: 0,
            limit: 2000,
        },
    )
    .expect("should succeed");
    let expected_rows: Vec<sqllumen_lib::mysql::query_executor::SharedRow> =
        rows.into_iter().map(Into::into).collect();
    assert_eq!(result.rows, expected_rows);
    assert_eq!(result.base_indices, vec![0, 1, 2, 3, 4]);
    assert_eq!(result.view_row_count, 5);
}

#[test]
fn fetch_result_window_errors_on_expired() {
    let state = crate::common::test_app_state_with_result_ttl(0);

    state.result_cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("c1", "t1"),
        vec![crate::common::stored_result("q1", vec![], vec![])],
    );

    // With zero TTL the entry expires immediately
    let err = fetch_result_window_impl(
        &state,
        &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 0,
                query_id: "q1".to_string(),
            },
            view_version: 1,
            offset: 0,
            limit: 100,
        },
    )
    .expect_err("expired cache should error");
    assert!(err.contains("results_expired"));
}

#[test]
fn fetch_result_window_errors_when_missing() {
    let state = crate::common::test_app_state();
    let err = fetch_result_window_impl(
        &state,
        &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "conn-missing".to_string(),
                tab_id: "tab-missing".to_string(),
                result_index: 0,
                query_id: "q1".to_string(),
            },
            view_version: 1,
            offset: 0,
            limit: 100,
        },
    )
    .expect_err("missing result should error");
    assert!(err.contains("No results found") || err.contains("not found"));
}

#[test]
fn fetch_result_window_errors_on_query_id_mismatch() {
    let state = crate::common::test_app_state();

    state.result_cache.insert(
        sqllumen_lib::mysql::result_cache::CacheKey::new("c1", "t1"),
        vec![crate::common::stored_result("q1", vec![], vec![])],
    );

    let err = fetch_result_window_impl(
        &state,
        &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 0,
                query_id: "wrong-id".to_string(),
            },
            view_version: 1,
            offset: 0,
            limit: 100,
        },
    )
    .expect_err("wrong query_id should error");
    assert!(err.starts_with("Results were refreshed"));
}

// ── File I/O ──────────────────────────────────────────────────────────────────

#[test]
fn read_file_errors_for_missing_file() {
    let err =
        read_file_impl("/nonexistent/path/to/file.sql").expect_err("missing file should error");
    assert!(err.contains("Failed to read"));
}

#[test]
fn read_file_errors_for_non_utf8() {
    let dir = std::env::temp_dir();
    let filename = format!("test_non_utf8_{}.bin", std::process::id());
    let path = dir.join(&filename);
    std::fs::write(&path, [0xFF, 0xFE, 0xFD]).expect("write should succeed");

    let err = read_file_impl(&path.to_string_lossy()).expect_err("non-UTF-8 should error");
    assert!(err.contains("UTF-8"), "expected UTF-8 error, got: {err}");

    let _ = std::fs::remove_file(&path);
}

#[test]
fn write_and_read_roundtrip() {
    let dir = std::env::temp_dir();
    let filename = format!("test_query_int_{}.sql", std::process::id());
    let path = dir.join(&filename);
    let path_str = path.to_string_lossy().to_string();

    let content = "SELECT * FROM users;\nSELECT * FROM orders;";
    write_file_impl(&path_str, content).expect("write should succeed");

    let read_back = read_file_impl(&path_str).expect("read should succeed");
    assert_eq!(read_back, content);

    let _ = std::fs::remove_file(&path);
}

#[test]
fn write_file_creates_parent_directories() {
    let dir = std::env::temp_dir();
    let nested = dir
        .join(format!("test_nested_{}", std::process::id()))
        .join("subdir")
        .join("file.sql");
    let path_str = nested.to_string_lossy().to_string();

    write_file_impl(&path_str, "SELECT 1;").expect("write with mkdir should succeed");
    assert!(nested.exists());

    // Cleanup
    let _ = std::fs::remove_dir_all(dir.join(format!("test_nested_{}", std::process::id())));
}

// ── Coverage-mode tests for execute_query_impl / fetch_schema_metadata_impl ──

#[cfg(coverage)]
mod coverage_stubs {
    use super::*;
    use crate::common::mock_session::{MockSession, register_unreachable_session};
    use sqllumen_lib::mysql::query_executor::{execute_query_impl, fetch_schema_metadata_impl};

    fn register_lazy_pool(state: &AppState, connection_id: &str, read_only: bool) {
        register_unreachable_session(
            state,
            MockSession {
                read_only,
                ..MockSession::new(connection_id)
            },
        );
    }

    // ── execute_query_impl ────────────────────────────────────────────────

    #[tokio::test]
    async fn execute_query_impl_coverage_success() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-cov", false);

        let result = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "conn-cov".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT * FROM t".to_string(),
                row_limit: Some(100),
                view_spec: None,
            },
        )
        .await
        .expect("coverage stub should succeed");

        assert!(!result.query_id.is_empty());
        assert!(result.auto_limit_applied);
        assert_eq!(result.total_rows, 0);
    }

    #[tokio::test]
    async fn execute_query_impl_coverage_missing_connection() {
        let state = crate::common::test_app_state();

        let err = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "missing".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT 1".to_string(),
                row_limit: Some(100),
                view_spec: None,
            },
        )
        .await
        .expect_err("missing connection should error");
        assert!(err.contains("not found"));
    }

    #[tokio::test]
    async fn execute_query_impl_coverage_read_only_blocks_dml() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "ro-conn", true);

        let err = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "ro-conn".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "INSERT INTO t VALUES (1)".to_string(),
                row_limit: Some(100),
                view_spec: None,
            },
        )
        .await
        .expect_err("read-only should block DML");
        assert!(err.contains("read-only"));
    }

    #[tokio::test]
    async fn execute_query_impl_coverage_read_only_allows_select() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "ro-conn", true);

        let result = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "ro-conn".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT 1".to_string(),
                row_limit: Some(100),
                view_spec: None,
            },
        )
        .await
        .expect("read-only should allow SELECT");
        assert!(!result.query_id.is_empty());
    }

    #[tokio::test]
    async fn execute_query_impl_coverage_row_limit_zero() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-cov", false);

        let result = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "conn-cov".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SHOW TABLES".to_string(),
                row_limit: Some(0),
                view_spec: None,
            },
        )
        .await
        .expect("row_limit 0 should fallback to 1000");
        assert!(result.first_window.rows.is_empty());
    }

    #[tokio::test]
    async fn execute_query_impl_coverage_no_auto_limit() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-cov", false);

        // INSERT doesn't get auto-limit
        let result = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "conn-cov".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "INSERT INTO t VALUES (1)".to_string(),
                row_limit: Some(100),
                view_spec: None,
            },
        )
        .await
        .expect("stub should succeed");
        assert!(!result.auto_limit_applied);
    }

    #[tokio::test]
    async fn execute_query_impl_coverage_stores_result() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-cov", false);

        let result = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "conn-cov".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT * FROM t".to_string(),
                row_limit: Some(100),
                view_spec: None,
            },
        )
        .await
        .expect("stub should succeed");

        // Verify result is stored and can be fetched
        let cached = fetch_result_window_impl(
            &state,
            &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
                slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                    connection_id: "conn-cov".to_string(),
                    tab_id: EDITOR_TAB.to_string(),
                    result_index: 0,
                    query_id: result.query_id.to_string(),
                },
                view_version: result.view_version,
                offset: 0,
                limit: 100,
            },
        )
        .expect("window fetch should succeed");
        assert!(cached.rows.is_empty());
    }

    // ── fetch_schema_metadata_impl ────────────────────────────────────────

    #[tokio::test]
    async fn fetch_schema_metadata_impl_coverage_success() {
        let state = crate::common::test_app_state();
        register_lazy_pool(&state, "conn-cov", false);

        let metadata = fetch_schema_metadata_impl(&state, "conn-cov")
            .await
            .expect("coverage stub should succeed");

        assert!(!metadata.databases.is_empty());
        assert!(metadata.tables.contains_key("stub_db"));
        assert!(metadata.columns.contains_key("stub_db.stub_table"));
        assert!(metadata.routines.contains_key("stub_db"));
    }

    #[tokio::test]
    async fn fetch_schema_metadata_impl_coverage_missing_connection() {
        let state = crate::common::test_app_state();

        let err = fetch_schema_metadata_impl(&state, "missing")
            .await
            .expect_err("missing connection should error");
        assert!(err.contains("not found"));
    }
}
