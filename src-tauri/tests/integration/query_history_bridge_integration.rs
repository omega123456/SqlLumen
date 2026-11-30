use crate::common;
use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::DEFAULT_DATABASE;
use crate::common::mock_session::{MockSession, register_unreachable_session};

use sqllumen_lib::commands::history::list_history_impl;
use sqllumen_lib::commands::query_history_bridge::invalidate_metadata_cache_for_executed_sql;
use sqllumen_lib::db::history::{self, NewHistoryEntry};
use sqllumen_lib::state::AppState;

const HISTORY_PAGE_SIZE: i64 = 50;

fn seed_connection(state: &AppState, connection_id: &str) {
    let conn = state.db.lock().expect("db lock");
    conn.execute(
        "INSERT OR IGNORE INTO connections (id, name, created_at, updated_at) \
         VALUES (?1, ?1, '0', '0')",
        [connection_id],
    )
    .expect("seed connection row");
}

fn register_lazy_pool(state: &AppState, session_id: &str, profile_id: &str) {
    register_unreachable_session(
        state,
        MockSession {
            profile_id,
            default_database: Some("test_db"),
            ..MockSession::new(session_id)
        },
    );
}

#[test]
fn test_history_new_schema_fields() {
    let state = common::test_app_state();
    seed_connection(&state, DEFAULT_CONNECTION_ID);
    let conn = state.db.lock().expect("db lock");

    let entry = NewHistoryEntry {
        connection_id: DEFAULT_CONNECTION_ID.to_string(),
        database_name: Some(DEFAULT_DATABASE.to_string()),
        sql_text: "SELECT 42".to_string(),
        duration_ms: Some(15),
        row_count: Some(1),
        affected_rows: Some(0),
        success: true,
        error_message: None,
    };
    let id = history::insert_history(&conn, &entry).expect("insert");
    assert!(id > 0);

    drop(conn);

    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            page: 1,
            page_size: HISTORY_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 1);
    assert_eq!(page.entries[0].sql_text, "SELECT 42");
    assert_eq!(page.entries[0].duration_ms, Some(15));
    assert!(page.entries[0].success);
    assert_eq!(page.entries[0].affected_rows, Some(0));
}

#[test]
fn test_history_error_entry() {
    let state = common::test_app_state();
    seed_connection(&state, "conn-err");
    let conn = state.db.lock().expect("db lock");

    let entry = NewHistoryEntry {
        connection_id: "conn-err".to_string(),
        database_name: Some(DEFAULT_DATABASE.to_string()),
        sql_text: "SELECT * FROM nonexistent".to_string(),
        duration_ms: Some(5),
        row_count: Some(0),
        affected_rows: Some(0),
        success: false,
        error_message: Some("Table not found".to_string()),
    };
    history::insert_history(&conn, &entry).expect("insert");

    drop(conn);

    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "conn-err".to_string(),
            page: 1,
            page_size: HISTORY_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 1);
    assert!(!page.entries[0].success);
    assert_eq!(
        page.entries[0].error_message.as_deref(),
        Some("Table not found")
    );
}

#[test]
fn test_history_batch_insert() {
    let state = common::test_app_state();
    seed_connection(&state, "conn-batch");
    let conn = state.db.lock().expect("db lock");

    let entries: Vec<NewHistoryEntry> = (0..5)
        .map(|index| NewHistoryEntry {
            connection_id: "conn-batch".to_string(),
            database_name: Some(DEFAULT_DATABASE.to_string()),
            sql_text: format!("SELECT {index}"),
            duration_ms: Some(index * 10),
            row_count: Some(index),
            affected_rows: Some(0),
            success: true,
            error_message: None,
        })
        .collect();

    history::insert_history_batch(&conn, &entries).expect("batch insert");

    drop(conn);

    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "conn-batch".to_string(),
            page: 1,
            page_size: HISTORY_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 5);
}

#[test]
fn test_history_pruning_keeps_recent_entries() {
    let state = common::test_app_state();
    seed_connection(&state, "conn-prune");
    let conn = state.db.lock().expect("db lock");

    for index in 0..3 {
        let entry = NewHistoryEntry {
            connection_id: "conn-prune".to_string(),
            database_name: None,
            sql_text: format!("SELECT {index}"),
            duration_ms: Some(index * 10),
            row_count: Some(0),
            affected_rows: Some(0),
            success: true,
            error_message: None,
        };
        history::insert_history(&conn, &entry).expect("insert");
    }

    let pruned = history::prune_history_for_connection(&conn, "conn-prune").expect("prune");
    assert_eq!(pruned, 0);

    drop(conn);
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "conn-prune".to_string(),
            page: 1,
            page_size: HISTORY_PAGE_SIZE,
            search: None,
            since: None,
        },
    )
    .expect("list");
    assert_eq!(page.total, 3);
}

#[tokio::test]
async fn invalidate_metadata_cache_for_executed_sql_uses_default_database_for_unqualified_ddl() {
    let state = common::test_app_state();
    register_lazy_pool(&state, "sess-ddl", "profile-ddl");
    state.metadata_cache.insert(
        sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new("sess-ddl", "test_db", "users"),
        sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
            primary_key: None,
            columns: Vec::new(),
        },
    );
    state.metadata_cache.insert(
        sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new("sess-ddl", "other_db", "users"),
        sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
            primary_key: None,
            columns: Vec::new(),
        },
    );

    invalidate_metadata_cache_for_executed_sql(
        &state,
        "sess-ddl",
        "ALTER TABLE users ADD COLUMN email VARCHAR(255)",
    );

    assert!(
        state
            .metadata_cache
            .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-ddl", "test_db", "users"
            ))
            .is_none()
    );
    assert!(
        state
            .metadata_cache
            .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-ddl", "other_db", "users"
            ))
            .is_some()
    );
}

#[tokio::test]
async fn invalidate_metadata_cache_for_executed_sql_evicts_all_rename_targets() {
    let state = common::test_app_state();
    register_lazy_pool(&state, "sess-rename", "profile-rename");
    state.metadata_cache.insert(
        sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
            "sess-rename",
            "test_db",
            "orders",
        ),
        sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
            primary_key: None,
            columns: Vec::new(),
        },
    );
    state.metadata_cache.insert(
        sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
            "sess-rename",
            "test_db",
            "orders_archive",
        ),
        sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
            primary_key: None,
            columns: Vec::new(),
        },
    );

    invalidate_metadata_cache_for_executed_sql(
        &state,
        "sess-rename",
        "RENAME TABLE test_db.orders TO test_db.orders_archive",
    );

    assert!(
        state
            .metadata_cache
            .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-rename",
                "test_db",
                "orders"
            ))
            .is_none()
    );
    assert!(
        state
            .metadata_cache
            .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-rename",
                "test_db",
                "orders_archive"
            ))
            .is_none()
    );
}

#[cfg(coverage)]
mod coverage_bridge_tests {
    use super::{HISTORY_PAGE_SIZE, common, register_lazy_pool};
    use crate::common::DEFAULT_PROFILE_ID;
    use crate::common::editor_session_fixtures::EDITOR_TAB;
    use crate::common::history_polling::wait_for_logged_history;
    use sqllumen_lib::commands::history::list_history_impl;
    use sqllumen_lib::commands::query_history_bridge::{
        execute_call_query_bridge, execute_multi_query_bridge, execute_query_bridge,
    };

    const QUERY_ROW_LIMIT: usize = 100;

    #[tokio::test]
    async fn test_execute_query_bridge_success_logs_history() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "sess-1", DEFAULT_PROFILE_ID);

        let result = execute_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "sess-1".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT * FROM users".to_string(),
                row_limit: Some(QUERY_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect("bridge should succeed");

        assert!(!result.query_id.is_empty());

        assert!(
            wait_for_logged_history(&state.db).await,
            "history entry logged"
        );

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: DEFAULT_PROFILE_ID.to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page.total, 1);
        assert!(page.entries[0].success);
        assert_eq!(page.entries[0].sql_text, "SELECT * FROM users");
        assert_eq!(page.entries[0].database_name.as_deref(), Some("test_db"));
    }

    #[tokio::test]
    async fn test_execute_query_bridge_error_without_saved_connection_skips_history() {
        let state = common::test_app_state();

        let error = execute_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "missing-sess".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT 1".to_string(),
                row_limit: Some(QUERY_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect_err("should fail for missing connection");

        assert!(error.contains("not found"));

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "missing-sess".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page.total, 0);
    }

    #[tokio::test]
    async fn test_execute_multi_query_bridge_success_logs_batch() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "sess-2", "profile-2");

        let statements = vec![
            "SELECT 1".to_string(),
            "SELECT 2".to_string(),
            "INSERT INTO t VALUES (1)".to_string(),
        ];

        let result = execute_multi_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "sess-2".to_string(),
                tab_id: "tab-2".to_string(),
                statements,
                row_limit: Some(QUERY_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("bridge should succeed");

        assert!(!result.results.is_empty());

        assert!(
            wait_for_logged_history(&state.db).await,
            "history entry logged"
        );

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "profile-2".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert!(
            page.total >= 1,
            "at least one history entry should be logged"
        );
    }

    #[tokio::test]
    async fn test_execute_query_bridge_evicts_targeted_metadata_on_ddl_with_default_database() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "sess-ddl", "profile-ddl");
        state.metadata_cache.insert(
            sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-ddl", "test_db", "users",
            ),
            sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
                primary_key: None,
                columns: Vec::new(),
            },
        );
        state.metadata_cache.insert(
            sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-ddl", "other_db", "users",
            ),
            sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
                primary_key: None,
                columns: Vec::new(),
            },
        );

        execute_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "sess-ddl".to_string(),
                tab_id: "tab-ddl".to_string(),
                sql: "ALTER TABLE users ADD COLUMN email VARCHAR(255)".to_string(),
                row_limit: Some(QUERY_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect("bridge should succeed");

        assert!(
            state
                .metadata_cache
                .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                    "sess-ddl", "test_db", "users"
                ))
                .is_none()
        );
        assert!(
            state
                .metadata_cache
                .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                    "sess-ddl", "other_db", "users"
                ))
                .is_some()
        );
    }

    #[tokio::test]
    async fn test_execute_multi_query_bridge_evicts_metadata_for_successful_ddl_statements() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "sess-multi-ddl", "profile-multi-ddl");
        state.metadata_cache.insert(
            sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-multi-ddl",
                "test_db",
                "users",
            ),
            sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
                primary_key: None,
                columns: Vec::new(),
            },
        );
        state.metadata_cache.insert(
            sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                "sess-multi-ddl",
                "test_db",
                "orders",
            ),
            sqllumen_lib::mysql::metadata_cache::TableKeyMetadata {
                primary_key: None,
                columns: Vec::new(),
            },
        );

        execute_multi_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "sess-multi-ddl".to_string(),
                tab_id: "tab-multi-ddl".to_string(),
                statements: vec![
                    "SELECT 1".to_string(),
                    "DROP TABLE test_db.users".to_string(),
                    "RENAME TABLE test_db.orders TO test_db.orders_archive".to_string(),
                ],
                row_limit: Some(QUERY_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("bridge should succeed");

        assert!(
            state
                .metadata_cache
                .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                    "sess-multi-ddl",
                    "test_db",
                    "users"
                ))
                .is_none()
        );
        assert!(
            state
                .metadata_cache
                .get(&sqllumen_lib::mysql::metadata_cache::MetadataTableKey::new(
                    "sess-multi-ddl",
                    "test_db",
                    "orders"
                ))
                .is_none()
        );
    }

    #[tokio::test]
    async fn test_execute_multi_query_bridge_error_without_saved_connection_skips_history() {
        let state = common::test_app_state();

        let statements = vec!["SELECT 1".to_string()];

        let error = execute_multi_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "missing".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                statements,
                row_limit: Some(QUERY_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect_err("should fail for missing connection");

        assert!(error.contains("not found"));

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "missing".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page.total, 0);
    }

    #[tokio::test]
    async fn test_execute_call_query_bridge_success_logs_history() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "sess-3", "profile-3");

        let result = execute_call_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteCallQueryRequest {
                connection_id: "sess-3".to_string(),
                tab_id: "tab-3".to_string(),
                sql: "CALL my_proc()".to_string(),
                row_limit: Some(QUERY_ROW_LIMIT),
            },
        )
        .await
        .expect("bridge should succeed");

        assert!(!result.results.is_empty());

        assert!(
            wait_for_logged_history(&state.db).await,
            "history entry logged"
        );

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "profile-3".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page.total, 1);
        assert!(page.entries[0].success);
        assert_eq!(page.entries[0].sql_text, "CALL my_proc()");
    }

    #[tokio::test]
    async fn test_execute_call_query_bridge_error_without_saved_connection_skips_history() {
        let state = common::test_app_state();

        let error = execute_call_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteCallQueryRequest {
                connection_id: "missing".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "CALL bad()".to_string(),
                row_limit: Some(QUERY_ROW_LIMIT),
            },
        )
        .await
        .expect_err("should fail for missing connection");

        assert!(error.contains("not found"));

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "missing".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page.total, 0);
    }

    #[tokio::test]
    async fn test_bridge_logs_under_resolved_profile_id() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "session-abc", "profile-xyz");

        let _result = execute_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "session-abc".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT 42".to_string(),
                row_limit: Some(QUERY_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect("bridge should succeed");

        assert!(
            wait_for_logged_history(&state.db).await,
            "history entry logged"
        );

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "profile-xyz".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page.total, 1);

        let page_sess = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "session-abc".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page_sess.total, 1);
        assert_eq!(page_sess.entries[0].sql_text, "SELECT 42");
    }

    #[tokio::test]
    async fn test_bridge_skips_history_when_no_profile_resolves() {
        let state = common::test_app_state();

        let _err = execute_query_bridge(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "session-unknown".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT 42".to_string(),
                row_limit: Some(QUERY_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect_err("should fail for missing connection");

        let page = list_history_impl(
            &state,
            &sqllumen_lib::commands::history::ListHistoryRequest {
                connection_id: "session-unknown".to_string(),
                page: 1,
                page_size: HISTORY_PAGE_SIZE,
                search: None,
                since: None,
            },
        )
        .expect("list");
        assert_eq!(page.total, 0);
    }
}
