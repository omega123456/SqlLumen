use crate::common::multi_result_fixtures::{
    alice_row, bob_row, first_result_rows, query_ids, second_result_rows, shared_row_list,
    two_results,
};
use crate::common::test_app_state;
use sqllumen_lib::commands::export::export_results_impl;
use sqllumen_lib::export::{ExportFormat, ExportOptions};
use sqllumen_lib::mysql::query_executor::{StoredResult, update_result_cell_impl};
use sqllumen_lib::mysql::result_cache::CacheKey;
use sqllumen_lib::mysql::result_view::{
    ResultViewSpec, fetch_result_window_impl, set_result_view_impl,
};
use std::collections::HashMap;

#[cfg(coverage)]
const STATEMENT_ROW_LIMIT: usize = 100;
const RESULT_WINDOW_SIZE: usize = 100;

fn insert_multi_results(
    state: &sqllumen_lib::state::AppState,
    key: CacheKey,
    result_vec: Vec<StoredResult>,
) {
    state.result_cache.insert(key, result_vec);
}

#[test]
fn fetch_result_window_at_index_zero() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let result = fetch_result_window_impl(
        &state,
        &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 0,
                query_id: "q-first".to_string(),
            },
            view_version: 1,
            offset: 0,
            limit: RESULT_WINDOW_SIZE,
        },
    )
    .expect("fetch at index 0 should succeed");
    assert_eq!(result.rows, shared_row_list(first_result_rows()));
}

#[test]
fn fetch_result_window_at_result_index_one() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let result = fetch_result_window_impl(
        &state,
        &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 1,
                query_id: "q-second".to_string(),
            },
            view_version: 1,
            offset: 0,
            limit: RESULT_WINDOW_SIZE,
        },
    )
    .expect("fetch at index 1 should succeed");
    assert_eq!(result.rows, shared_row_list(second_result_rows()));
}

#[test]
fn fetch_result_window_with_out_of_range_index_errors() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let error_message = fetch_result_window_impl(
        &state,
        &sqllumen_lib::mysql::result_view::FetchResultWindowRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 5,
                query_id: "q-first".to_string(),
            },
            view_version: 1,
            offset: 0,
            limit: RESULT_WINDOW_SIZE,
        },
    )
    .expect_err("out-of-range result_index should error");
    assert!(error_message.contains("Result index 5 out of range"));
}

#[test]
fn set_result_view_sorts_only_the_targeted_result() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let spec: ResultViewSpec = serde_json::from_value(serde_json::json!({
        "sort": { "column": "name", "direction": "desc" }
    }))
    .expect("spec");
    let page = set_result_view_impl(
        &state,
        &sqllumen_lib::mysql::result_view::SetResultViewRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 1,
                query_id: "q-second".to_string(),
            },
            base_view_version: 1,
            view_spec: spec.clone(),
        },
    )
    .expect("sort at index 1 should succeed");
    assert_eq!(
        page.first_window.rows,
        shared_row_list(vec![bob_row(), alice_row()])
    );
    assert_eq!(page.first_window.base_indices, vec![1, 0]);

    let entry = state.result_cache.get("c1", "t1").into_entry().unwrap();
    let result_vec = &entry.value;
    assert_eq!(result_vec[1].rows[0][0], serde_json::json!("Alice"));
    assert!(result_vec[0].view.is_none());
    assert_eq!(result_vec[0].rows[0][0], serde_json::json!(10));
    assert_eq!(result_vec[0].rows[2][0], serde_json::json!(30));
}

#[test]
fn set_result_view_with_out_of_range_index_errors() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let error_message = set_result_view_impl(
        &state,
        &sqllumen_lib::mysql::result_view::SetResultViewRequest {
            slot: sqllumen_lib::mysql::result_view::ResultSlotKey {
                connection_id: "c1".to_string(),
                tab_id: "t1".to_string(),
                result_index: 99,
                query_id: "q-first".to_string(),
            },
            base_view_version: 1,
            view_spec: ResultViewSpec::default(),
        },
    )
    .expect_err("out-of-range result_index should error");
    assert!(error_message.contains("Result index 99 out of range"));
}

#[test]
fn update_result_cell_with_result_index_one() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let mut updates = HashMap::new();
    updates.insert(0, serde_json::json!("Charlie"));

    let result = update_result_cell_impl(
        &state,
        sqllumen_lib::mysql::query_executor::UpdateResultCellRequest {
            connection_id: "c1".to_string(),
            tab_id: "t1".to_string(),
            row_index: 0,
            updates,
            result_index: Some(1),
            query_id: "q-second".to_string(),
        },
    );
    assert!(result.is_ok());

    let entry = state.result_cache.get("c1", "t1").into_entry().unwrap();
    let result_vec = &entry.value;
    assert_eq!(query_ids(result_vec), vec!["q-first", "q-second"]);
    assert_eq!(result_vec[1].rows[0][0], serde_json::json!("Charlie"));

    assert_eq!(result_vec[0].rows[0][0], serde_json::json!(10));
}

#[test]
fn update_result_cell_with_out_of_range_index_errors() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let updates = HashMap::new();
    let result = update_result_cell_impl(
        &state,
        sqllumen_lib::mysql::query_executor::UpdateResultCellRequest {
            connection_id: "c1".to_string(),
            tab_id: "t1".to_string(),
            row_index: 0,
            updates,
            result_index: Some(10),
            query_id: "q-first".to_string(),
        },
    );
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("Result index 10 out of range"));
}

#[test]
fn export_with_result_index_one_exports_second_result() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let dir = std::env::temp_dir();
    let path = dir.join(format!("test_multi_export_{}.json", std::process::id()));
    let path_str = path.to_string_lossy().to_string();

    let options = ExportOptions {
        format: ExportFormat::Json,
        file_path: path_str.clone(),
        include_headers: true,
        table_name: None,
    };

    let result = export_results_impl(
        &state,
        sqllumen_lib::commands::export::ExportResultsRequest {
            connection_id: "c1".to_string(),
            tab_id: "t1".to_string(),
            options,
            result_index: Some(1),
        },
    )
    .expect("export at index 1 should succeed");
    assert_eq!(result.rows_exported, 2);

    let content = std::fs::read_to_string(&path).expect("read file");
    assert!(content.contains("Alice"));
    assert!(content.contains("Bob"));

    let _ = std::fs::remove_file(&path);
}

#[test]
fn export_with_result_index_out_of_range_errors() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let options = ExportOptions {
        format: ExportFormat::Csv,
        file_path: "unused.csv".to_string(),
        include_headers: true,
        table_name: None,
    };

    let error_message = export_results_impl(
        &state,
        sqllumen_lib::commands::export::ExportResultsRequest {
            connection_id: "c1".to_string(),
            tab_id: "t1".to_string(),
            options,
            result_index: Some(5),
        },
    )
    .expect_err("out-of-range result_index should error");
    assert!(error_message.contains("Result index 5 out of range"));
}

#[test]
fn export_with_none_defaults_to_first_result() {
    let state = test_app_state();
    insert_multi_results(&state, CacheKey::new("c1", "t1"), two_results());

    let dir = std::env::temp_dir();
    let path = dir.join(format!(
        "test_multi_export_default_{}.csv",
        std::process::id()
    ));
    let path_str = path.to_string_lossy().to_string();

    let options = ExportOptions {
        format: ExportFormat::Csv,
        file_path: path_str.clone(),
        include_headers: true,
        table_name: None,
    };

    let result = export_results_impl(
        &state,
        sqllumen_lib::commands::export::ExportResultsRequest {
            connection_id: "c1".to_string(),
            tab_id: "t1".to_string(),
            options,
            result_index: None,
        },
    )
    .expect("export with None should default to index 0");
    assert_eq!(result.rows_exported, 3);

    let _ = std::fs::remove_file(&path);
}

#[cfg(coverage)]
mod coverage_reexecute {
    use super::*;
    use crate::common::editor_session_fixtures::EDITOR_TAB;
    use crate::common::mock_session::{MockSession, register_unreachable_session};
    use sqllumen_lib::mysql::query_executor::reexecute_single_result_impl;

    #[tokio::test]
    async fn reexecute_replaces_only_targeted_index() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("conn-re"));
        insert_multi_results(&state, CacheKey::new("conn-re", "tab-re"), two_results());

        let initial_entry = state
            .result_cache
            .get("conn-re", "tab-re")
            .into_entry()
            .unwrap();
        assert_eq!(query_ids(&initial_entry.value), vec!["q-first", "q-second"]);
        drop(initial_entry);

        let item = reexecute_single_result_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ReexecuteSingleResultRequest {
                connection_id: "conn-re".to_string(),
                tab_id: "tab-re".to_string(),
                result_index: 1,
                sql: "SELECT name FROM users".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect("reexecute should succeed");

        assert!(!item.query_id.is_empty());
        assert_eq!(item.source_sql, "SELECT name FROM users");
        assert!(item.re_executable);

        let entry = state
            .result_cache
            .get("conn-re", "tab-re")
            .into_entry()
            .unwrap();
        let result_vec = &entry.value;
        assert_eq!(
            query_ids(result_vec),
            vec!["q-first", item.query_id.as_str()]
        );
        assert_ne!(
            result_vec[1].query_id, "q-second",
            "index 1 should be replaced"
        );
        assert_eq!(
            *result_vec[0].rows,
            shared_row_list(first_result_rows()),
            "index 0 rows should be unchanged"
        );
    }

    #[tokio::test]
    async fn reexecute_missing_connection_errors() {
        let state = test_app_state();
        insert_multi_results(
            &state,
            CacheKey::new("conn-missing", EDITOR_TAB),
            two_results(),
        );

        let error_message = reexecute_single_result_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ReexecuteSingleResultRequest {
                connection_id: "conn-missing".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                result_index: 0,
                sql: "SELECT 1".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect_err("missing connection should error");
        assert!(error_message.contains("not found"));
    }

    #[tokio::test]
    async fn reexecute_read_only_blocks_dml() {
        let state = test_app_state();
        register_unreachable_session(
            &state,
            MockSession {
                read_only: true,
                ..MockSession::new("ro-conn")
            },
        );
        insert_multi_results(&state, CacheKey::new("ro-conn", EDITOR_TAB), two_results());

        let error_message = reexecute_single_result_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ReexecuteSingleResultRequest {
                connection_id: "ro-conn".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                result_index: 0,
                sql: "INSERT INTO t VALUES (1)".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect_err("read-only should block DML");
        assert!(error_message.contains("read-only"));
    }

    #[tokio::test]
    async fn reexecute_out_of_range_index_errors() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("conn-re2"));
        insert_multi_results(&state, CacheKey::new("conn-re2", EDITOR_TAB), two_results());

        let error_message = reexecute_single_result_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ReexecuteSingleResultRequest {
                connection_id: "conn-re2".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                result_index: 5,
                sql: "SELECT 1".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect_err("out-of-range index should error");
        assert!(error_message.contains("Result index 5 out of range"));
    }

    #[tokio::test]
    async fn reexecute_no_results_errors() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("conn-re3"));

        let error_message = reexecute_single_result_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ReexecuteSingleResultRequest {
                connection_id: "conn-re3".to_string(),
                tab_id: "tab-missing".to_string(),
                result_index: 0,
                sql: "SELECT 1".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
                view_spec: None,
            },
        )
        .await
        .expect_err("missing results should error");
        assert!(error_message.contains("No results found"));
    }
}

#[cfg(coverage)]
mod coverage_multi_query {
    use super::*;
    use crate::common::editor_session_fixtures::EDITOR_TAB;
    use crate::common::mock_session::{MockSession, register_unreachable_session};
    use crate::common::multi_result_fixtures::{sorted, sorted_distinct};
    use sqllumen_lib::mysql::query_executor::{
        MultiQueryResultItem, READ_ONLY_VIOLATION_MESSAGE, execute_multi_query_impl,
    };

    const BLOCKED_STATEMENT_INDEX: usize = 1;

    fn sql_and_re_executable(results: &[MultiQueryResultItem]) -> Vec<(&str, bool)> {
        results
            .iter()
            .map(|item| (item.source_sql.as_str(), item.re_executable))
            .collect()
    }

    fn result_query_ids(results: &[MultiQueryResultItem]) -> Vec<&str> {
        results.iter().map(|item| item.query_id.as_str()).collect()
    }

    #[tokio::test]
    async fn multi_query_returns_entries_for_each_statement() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("mq-conn"));

        let sql_statements = vec![
            "SELECT 1".to_string(),
            "INSERT INTO t VALUES (1)".to_string(),
            "SELECT 2".to_string(),
        ];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "mq-conn".to_string(),
                tab_id: "mq-tab".to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed");

        assert_eq!(
            sql_and_re_executable(&result.results),
            vec![
                ("SELECT 1", true),
                ("INSERT INTO t VALUES (1)", true),
                ("SELECT 2", true),
            ]
        );

        let entry = state
            .result_cache
            .get("mq-conn", "mq-tab")
            .into_entry()
            .expect("results should be stored");
        assert_eq!(query_ids(&entry.value), result_query_ids(&result.results));
    }

    #[tokio::test]
    async fn multi_query_call_is_not_re_executable() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("mq-call"));

        let sql_statements = vec![
            "SELECT 1".to_string(),
            "CALL my_proc()".to_string(),
            "SELECT 2".to_string(),
        ];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "mq-call".to_string(),
                tab_id: "mq-tab".to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed");

        assert_eq!(
            sql_and_re_executable(&result.results),
            vec![
                ("SELECT 1", true),
                ("CALL my_proc()", false),
                ("SELECT 2", true),
            ]
        );
    }

    #[tokio::test]
    async fn multi_query_missing_connection_errors() {
        let state = test_app_state();

        let sql_statements = vec!["SELECT 1".to_string()];
        let error_message = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "no-conn".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect_err("missing connection should error");
        assert!(error_message.contains("not found"));
    }

    #[tokio::test]
    async fn multi_query_read_only_blocks_dml() {
        let state = test_app_state();
        register_unreachable_session(
            &state,
            MockSession {
                read_only: true,
                ..MockSession::new("ro-mq")
            },
        );

        let sql_statements = vec![
            "SELECT 1".to_string(),
            "DELETE FROM t".to_string(),
            "SELECT 2".to_string(),
        ];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "ro-mq".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed with error entry");

        let failed: Vec<(&str, bool)> = result
            .results
            .iter()
            .map(|item| (item.source_sql.as_str(), item.error.is_some()))
            .collect();
        assert_eq!(failed, vec![("SELECT 1", false), ("DELETE FROM t", true)]);
        assert_eq!(
            result.results[1].error.as_deref(),
            Some(READ_ONLY_VIOLATION_MESSAGE)
        );

        let entry = state
            .result_cache
            .get("ro-mq", EDITOR_TAB)
            .into_entry()
            .unwrap();
        let blocked = &entry.value[1];
        assert_eq!(blocked.statement_index, BLOCKED_STATEMENT_INDEX);
        assert_eq!(
            blocked.error_message.as_deref(),
            Some(READ_ONLY_VIOLATION_MESSAGE)
        );
    }

    #[tokio::test]
    async fn multi_query_empty_statements_skipped() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("mq-empty"));

        let sql_statements = vec!["".to_string(), "  ".to_string(), "SELECT 1".to_string()];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "mq-empty".to_string(),
                tab_id: "mq-tab".to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed");

        assert_eq!(
            sql_and_re_executable(&result.results),
            vec![("SELECT 1", true)]
        );
    }

    #[tokio::test]
    async fn multi_query_auto_limit_applied() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("mq-limit"));

        let needs_auto_limit = "SELECT * FROM t".to_string();
        let already_limited = "SELECT * FROM t LIMIT 10".to_string();
        let sql_statements = vec![needs_auto_limit, already_limited];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "mq-limit".to_string(),
                tab_id: "mq-tab".to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed");

        let auto_limited: Vec<(&str, bool)> = result
            .results
            .iter()
            .map(|item| (item.source_sql.as_str(), item.auto_limit_applied))
            .collect();
        assert_eq!(
            auto_limited,
            vec![
                ("SELECT * FROM t", true),
                ("SELECT * FROM t LIMIT 10", false)
            ]
        );
    }

    #[tokio::test]
    async fn multi_query_call_in_batch_exercises_full_pipeline() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("mq-call-batch"));

        let sql_statements = vec![
            "SELECT 1".to_string(),
            "CALL my_proc_with_results()".to_string(),
            "SELECT 2".to_string(),
        ];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "mq-call-batch".to_string(),
                tab_id: "mq-tab-batch".to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed");

        assert_eq!(
            sql_and_re_executable(&result.results),
            vec![
                ("SELECT 1", true),
                ("CALL my_proc_with_results()", false),
                ("SELECT 2", true),
            ]
        );

        let entry = state
            .result_cache
            .get("mq-call-batch", "mq-tab-batch")
            .into_entry()
            .expect("results should be stored");
        let returned_ids = result_query_ids(&result.results);
        assert_eq!(query_ids(&entry.value), returned_ids);

        assert_eq!(
            sorted_distinct(&returned_ids),
            sorted(&returned_ids),
            "All entries should have unique query IDs"
        );
    }

    #[tokio::test]
    async fn multi_query_call_in_executable_comment() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("mq-exec-comment"));

        let sql_statements = vec!["/*!50001 CALL my_proc() */".to_string()];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "mq-exec-comment".to_string(),
                tab_id: "mq-tab-ec".to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed");

        assert_eq!(
            sql_and_re_executable(&result.results),
            vec![("/*!50001 CALL my_proc() */", false)],
            "CALL in executable comment should NOT be re-executable"
        );
    }

    #[tokio::test]
    async fn multi_query_mixed_dml_call_source_sql() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("mq-mixed"));

        let sql_statements = vec![
            "INSERT INTO t VALUES (1)".to_string(),
            "CALL my_proc()".to_string(),
            "DELETE FROM t WHERE id = 1".to_string(),
            "SELECT * FROM t".to_string(),
        ];

        let result = execute_multi_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteMultiQueryRequest {
                connection_id: "mq-mixed".to_string(),
                tab_id: "mq-tab-mixed".to_string(),
                statements: sql_statements,
                row_limit: Some(STATEMENT_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("should succeed");

        assert_eq!(
            sql_and_re_executable(&result.results),
            vec![
                ("INSERT INTO t VALUES (1)", true),
                ("CALL my_proc()", false),
                ("DELETE FROM t WHERE id = 1", true),
                ("SELECT * FROM t", true),
            ]
        );
        assert!(
            result.results[3].auto_limit_applied,
            "SELECT * FROM t should have auto-limit"
        );
    }
}

#[cfg(coverage)]
mod coverage_call_query {
    use super::*;
    use crate::common::editor_session_fixtures::EDITOR_TAB;
    use crate::common::mock_session::{MockSession, register_unreachable_session};
    use sqllumen_lib::mysql::query_executor::execute_call_query_impl;

    #[tokio::test]
    async fn call_query_returns_result() {
        let state = test_app_state();
        register_unreachable_session(&state, MockSession::new("call-conn"));

        let result = execute_call_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteCallQueryRequest {
                connection_id: "call-conn".to_string(),
                tab_id: "call-tab".to_string(),
                sql: "CALL my_proc()".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
            },
        )
        .await
        .expect("should succeed");

        let summaries: Vec<(&str, bool)> = result
            .results
            .iter()
            .map(|item| (item.source_sql.as_str(), item.re_executable))
            .collect();
        assert_eq!(summaries, vec![("CALL my_proc()", false)]);

        let entry = state
            .result_cache
            .get("call-conn", "call-tab")
            .into_entry()
            .expect("results should be stored");
        assert_eq!(
            query_ids(&entry.value),
            vec![result.results[0].query_id.as_str()]
        );
    }

    #[tokio::test]
    async fn call_query_missing_connection_errors() {
        let state = test_app_state();

        let error_message = execute_call_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteCallQueryRequest {
                connection_id: "no-conn".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "CALL my_proc()".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
            },
        )
        .await
        .expect_err("missing connection should error");
        assert!(error_message.contains("not found"));
    }

    #[tokio::test]
    async fn call_query_read_only_blocks() {
        let state = test_app_state();
        register_unreachable_session(
            &state,
            MockSession {
                read_only: true,
                ..MockSession::new("ro-call")
            },
        );

        let error_message = execute_call_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteCallQueryRequest {
                connection_id: "ro-call".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "CALL my_proc()".to_string(),
                row_limit: Some(STATEMENT_ROW_LIMIT),
            },
        )
        .await
        .expect_err("read-only should block CALL");
        assert!(error_message.contains("read-only"));
        assert!(error_message.contains("CALL"));
    }
}

mod serialization_parity {
    use mysql_async::Column;
    use mysql_async::consts::{ColumnFlags, ColumnType};
    use sqllumen_lib::mysql::cell_values::{JS_SAFE_INTEGER_MAX, cell_json, decode_cell};
    use sqllumen_lib::mysql::multi_result::is_call_statement;

    const BINARY_CHARACTER_SET: u16 = 63;

    fn column(column_type: ColumnType, flags: ColumnFlags) -> Column {
        let column = Column::new(column_type).with_flags(flags);
        if flags.contains(ColumnFlags::BINARY_FLAG) {
            return column.with_character_set(BINARY_CHARACTER_SET);
        }
        column
    }

    fn serialize_mysql_value(
        value: &mysql_async::Value,
        column_type: ColumnType,
        flags: ColumnFlags,
    ) -> serde_json::Value {
        cell_json(&decode_cell(value, &column(column_type, flags)))
    }

    fn serialize_bytes_value(
        bytes: &[u8],
        column_type: ColumnType,
        flags: ColumnFlags,
    ) -> serde_json::Value {
        let value = mysql_async::Value::Bytes(bytes.to_vec());
        serialize_mysql_value(&value, column_type, flags)
    }

    fn column_type_display_name(column_type: ColumnType, flags: ColumnFlags) -> String {
        sqllumen_lib::mysql::cell_values::column_type_display_name(&column(column_type, flags))
    }

    fn microsecond_column(column_type: ColumnType) -> Column {
        Column::new(column_type).with_decimals(6)
    }

    #[test]
    fn int_types_serialize_as_numbers() {
        let mysql_value = mysql_async::Value::Int(127);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_TINY,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!(127));

        let mysql_value = mysql_async::Value::Int(32000);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_SHORT,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!(32000));

        let mysql_value = mysql_async::Value::Int(2_000_000_000);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_LONG,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!(2_000_000_000i64));
    }

    #[test]
    fn bigint_safe_boundary() {
        let mysql_value = mysql_async::Value::Int(JS_SAFE_INTEGER_MAX);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_LONGLONG,
            ColumnFlags::empty(),
        );
        assert!(result.is_number());
        assert_eq!(result.as_i64().unwrap(), JS_SAFE_INTEGER_MAX);

        let mysql_value = mysql_async::Value::Int(JS_SAFE_INTEGER_MAX + 1);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_LONGLONG,
            ColumnFlags::empty(),
        );
        assert!(result.is_string());
        assert_eq!(result.as_str().unwrap(), "9007199254740992");
    }

    #[test]
    fn bigint_unsigned_safe_boundary() {
        let mysql_value = mysql_async::Value::UInt(JS_SAFE_INTEGER_MAX.unsigned_abs());
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_LONGLONG,
            ColumnFlags::UNSIGNED_FLAG,
        );
        assert!(result.is_number());

        let mysql_value = mysql_async::Value::UInt(JS_SAFE_INTEGER_MAX.unsigned_abs() + 1);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_LONGLONG,
            ColumnFlags::UNSIGNED_FLAG,
        );
        assert!(result.is_string());
    }

    #[test]
    fn float_double_serialize_as_numbers() {
        let mysql_value = mysql_async::Value::Float(1.25);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_FLOAT,
            ColumnFlags::empty(),
        );
        assert!(result.is_number());

        let mysql_value = mysql_async::Value::Double(2.5);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_DOUBLE,
            ColumnFlags::empty(),
        );
        assert!(result.is_number());
    }

    #[test]
    fn float_nan_serializes_as_null() {
        let mysql_value = mysql_async::Value::Float(f32::NAN);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_FLOAT,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::Value::Null);

        let mysql_value = mysql_async::Value::Double(f64::NAN);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_DOUBLE,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::Value::Null);
    }

    #[test]
    fn decimal_preserves_precision_as_string() {
        let bytes = b"99999999999999999.99";
        let result = serialize_bytes_value(
            bytes,
            ColumnType::MYSQL_TYPE_NEWDECIMAL,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!("99999999999999999.99"));
    }

    #[test]
    fn date_formats() {
        let mysql_value = mysql_async::Value::Date(2025, 1, 15, 0, 0, 0, 0);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_DATE,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!("2025-01-15"));
    }

    #[test]
    fn datetime_without_microseconds() {
        let mysql_value = mysql_async::Value::Date(2025, 1, 15, 10, 30, 45, 0);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_DATETIME,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!("2025-01-15 10:30:45"));
    }

    #[test]
    fn datetime_with_microseconds() {
        let mysql_value = mysql_async::Value::Date(2025, 1, 15, 10, 30, 45, 123456);
        let result = cell_json(&decode_cell(
            &mysql_value,
            &microsecond_column(ColumnType::MYSQL_TYPE_TIMESTAMP),
        ));
        assert_eq!(result, serde_json::json!("2025-01-15 10:30:45.123456"));
    }

    #[test]
    fn time_formats() {
        let mysql_value = mysql_async::Value::Time(false, 0, 10, 30, 45, 0);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_TIME,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!("10:30:45"));

        let mysql_value = mysql_async::Value::Time(true, 0, 2, 15, 0, 0);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_TIME,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!("-02:15:00"));

        let mysql_value = mysql_async::Value::Time(false, 3, 5, 0, 0, 0);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_TIME,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!("77:00:00"));

        let mysql_value = mysql_async::Value::Time(false, 0, 1, 2, 3, 456789);
        let result = cell_json(&decode_cell(
            &mysql_value,
            &microsecond_column(ColumnType::MYSQL_TYPE_TIME),
        ));
        assert_eq!(result, serde_json::json!("01:02:03.456789"));
    }

    #[test]
    fn varchar_text_serialize_as_strings() {
        let bytes = b"hello world";
        let result = serialize_bytes_value(
            bytes,
            ColumnType::MYSQL_TYPE_VAR_STRING,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!("hello world"));

        let bytes = b"text content";
        let result =
            serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_BLOB, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!("text content"));
    }

    #[test]
    fn blob_binary_base64_encoded() {
        use base64::{Engine, engine::general_purpose::STANDARD};
        let bytes = &[0xDE, 0xAD, 0xBE, 0xEF];
        let result =
            serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_BLOB, ColumnFlags::BINARY_FLAG);
        assert_eq!(result, serde_json::json!(STANDARD.encode(bytes)));

        let result = serialize_bytes_value(
            bytes,
            ColumnType::MYSQL_TYPE_VAR_STRING,
            ColumnFlags::BINARY_FLAG,
        );
        assert_eq!(result, serde_json::json!(STANDARD.encode(bytes)));
    }

    #[test]
    fn bit_converts_bytes_to_integer() {
        let bytes = &[0x01u8];
        let result = serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_BIT, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!(1));

        let bytes = &[0x01u8, 0x00u8];
        let result = serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_BIT, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!(256));

        let bytes: &[u8] = &[];
        let result = serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_BIT, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!(0));
    }

    #[test]
    fn text_protocol_integers_parse_to_json_numbers() {
        let int = |bytes: &[u8], flags| {
            serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_LONGLONG, flags)
        };
        assert_eq!(int(b"42", ColumnFlags::empty()), serde_json::json!(42));
        assert_eq!(int(b"-7", ColumnFlags::empty()), serde_json::json!(-7));
        assert_eq!(
            int(b"9007199254740992", ColumnFlags::empty()),
            serde_json::json!("9007199254740992")
        );
        assert_eq!(
            int(b"18446744073709551615", ColumnFlags::UNSIGNED_FLAG),
            serde_json::json!("18446744073709551615")
        );
        assert_eq!(
            serialize_bytes_value(b"2024", ColumnType::MYSQL_TYPE_YEAR, ColumnFlags::empty()),
            serde_json::json!(2024)
        );
        assert_eq!(int(b"abc", ColumnFlags::empty()), serde_json::json!("abc"));
    }

    #[test]
    fn text_protocol_floats_parse_to_json_numbers() {
        let float = |bytes: &[u8]| {
            serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_DOUBLE, ColumnFlags::empty())
        };
        assert_eq!(float(b"1.5"), serde_json::json!(1.5));
        assert_eq!(
            serialize_bytes_value(b"0.25", ColumnType::MYSQL_TYPE_FLOAT, ColumnFlags::empty()),
            serde_json::json!(0.25)
        );
        assert_eq!(float(b"nope"), serde_json::json!("nope"));
    }

    #[test]
    fn null_serializes_as_json_null() {
        let mysql_value = mysql_async::Value::NULL;
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_LONG,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::Value::Null);
    }

    #[test]
    fn is_call_detects_call_statements() {
        assert!(is_call_statement("CALL my_proc()"));
        assert!(is_call_statement("call MY_PROC()"));
        assert!(is_call_statement("  CALL my_proc()"));
        assert!(is_call_statement("/* comment */ CALL my_proc()"));
        assert!(is_call_statement("-- comment\nCALL my_proc()"));
        assert!(!is_call_statement("SELECT * FROM t"));
        assert!(!is_call_statement("INSERT INTO t VALUES (1)"));
        assert!(!is_call_statement(""));
    }

    #[test]
    fn is_call_detects_call_with_executable_comments() {
        assert!(is_call_statement("/*!50001 CALL my_proc() */"));
        assert!(is_call_statement("/* standard comment */ CALL my_proc()"));
        assert!(is_call_statement("# hash comment\nCALL my_proc()"));
        assert!(is_call_statement("-- line1\n-- line2\nCALL my_proc()"));
        assert!(is_call_statement("CALL my_proc(1, 'test', @var)"));
        assert!(is_call_statement("CALL mydb.my_proc()"));
    }

    #[test]
    fn is_call_rejects_non_call_statements() {
        assert!(!is_call_statement("SELECT CALL FROM t"));
        assert!(!is_call_statement("INSERT INTO call_log VALUES (1)"));
        assert!(!is_call_statement("DROP PROCEDURE my_proc"));
        assert!(!is_call_statement("SHOW TABLES"));
        assert!(!is_call_statement("DESCRIBE my_table"));
        assert!(!is_call_statement("   "));
        assert!(!is_call_statement(""));
    }

    #[test]
    fn statement_classification_pipeline() {
        use sqllumen_lib::mysql::query_executor::{
            get_first_keyword, is_select_like, strip_non_executable_comments,
        };

        let sql = "SELECT * FROM users";
        let stripped = strip_non_executable_comments(sql);
        let keyword = get_first_keyword(&stripped);
        assert_eq!(keyword, "SELECT");
        assert!(is_select_like(&keyword));
        assert!(!is_call_statement(sql));

        let sql = "CALL my_proc()";
        let stripped = strip_non_executable_comments(sql);
        let keyword = get_first_keyword(&stripped);
        assert_eq!(keyword, "CALL");
        assert!(!is_select_like(&keyword));
        assert!(is_call_statement(sql));

        let sql = "INSERT INTO t VALUES (1)";
        let stripped = strip_non_executable_comments(sql);
        let keyword = get_first_keyword(&stripped);
        assert_eq!(keyword, "INSERT");
        assert!(!is_select_like(&keyword));
        assert!(!is_call_statement(sql));

        let sql = "/*!50001 CALL my_proc() */";
        let stripped = strip_non_executable_comments(sql);
        let keyword = get_first_keyword(&stripped);
        assert_eq!(keyword, "CALL");
        assert!(is_call_statement(sql));

        let sql = "SHOW DATABASES";
        let stripped = strip_non_executable_comments(sql);
        let keyword = get_first_keyword(&stripped);
        assert_eq!(keyword, "SHOW");
        assert!(is_select_like(&keyword));
        assert!(!is_call_statement(sql));
    }

    #[test]
    fn column_type_names_match_expectations() {
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_LONG, ColumnFlags::empty()),
            "INT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_LONG, ColumnFlags::UNSIGNED_FLAG),
            "INT UNSIGNED"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_NEWDECIMAL, ColumnFlags::empty()),
            "DECIMAL"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_VAR_STRING, ColumnFlags::empty()),
            "VARCHAR"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_BLOB, ColumnFlags::BINARY_FLAG),
            "BLOB"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_BLOB, ColumnFlags::empty()),
            "TEXT"
        );
    }

    #[test]
    fn column_type_names_all_int_types() {
        let empty = ColumnFlags::empty();
        let unsigned = ColumnFlags::UNSIGNED_FLAG;
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TINY, empty),
            "TINYINT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TINY, unsigned),
            "TINYINT UNSIGNED"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_SHORT, empty),
            "SMALLINT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_SHORT, unsigned),
            "SMALLINT UNSIGNED"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_INT24, empty),
            "MEDIUMINT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_INT24, unsigned),
            "MEDIUMINT UNSIGNED"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_LONGLONG, empty),
            "BIGINT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_LONGLONG, unsigned),
            "BIGINT UNSIGNED"
        );
    }

    #[test]
    fn column_type_names_numeric_and_temporal() {
        let empty = ColumnFlags::empty();
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_FLOAT, empty),
            "FLOAT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_DOUBLE, empty),
            "DOUBLE"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_DECIMAL, empty),
            "DECIMAL"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_DATE, empty),
            "DATE"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_NEWDATE, empty),
            "DATE"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_DATETIME, empty),
            "DATETIME"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_DATETIME2, empty),
            "DATETIME"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TIMESTAMP, empty),
            "TIMESTAMP"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TIMESTAMP2, empty),
            "TIMESTAMP"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TIME, empty),
            "TIME"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TIME2, empty),
            "TIME"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_YEAR, empty),
            "YEAR"
        );
    }

    #[test]
    fn column_type_names_special_types() {
        let empty = ColumnFlags::empty();
        let binary = ColumnFlags::BINARY_FLAG;
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_BIT, empty),
            "BIT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_JSON, empty),
            "JSON"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_ENUM, empty),
            "ENUM"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_SET, empty),
            "SET"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_GEOMETRY, empty),
            "GEOMETRY"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_NULL, empty),
            "NULL"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_STRING, binary),
            "BINARY"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_STRING, empty),
            "CHAR"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_VAR_STRING, binary),
            "VARBINARY"
        );
    }

    #[test]
    fn column_type_names_blob_variants() {
        let binary = ColumnFlags::BINARY_FLAG;
        let empty = ColumnFlags::empty();
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TINY_BLOB, binary),
            "TINYBLOB"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_TINY_BLOB, empty),
            "TINYTEXT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_MEDIUM_BLOB, binary),
            "MEDIUMBLOB"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_MEDIUM_BLOB, empty),
            "MEDIUMTEXT"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_LONG_BLOB, binary),
            "LONGBLOB"
        );
        assert_eq!(
            column_type_display_name(ColumnType::MYSQL_TYPE_LONG_BLOB, empty),
            "LONGTEXT"
        );
    }

    #[test]
    fn int_boundary_safe_integer() {
        let mysql_value = mysql_async::Value::Int(JS_SAFE_INTEGER_MAX);
        assert!(
            serialize_mysql_value(
                &mysql_value,
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::empty()
            )
            .is_number()
        );

        let mysql_value = mysql_async::Value::Int(JS_SAFE_INTEGER_MAX + 1);
        assert!(
            serialize_mysql_value(
                &mysql_value,
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::empty()
            )
            .is_string()
        );

        let mysql_value = mysql_async::Value::Int(-JS_SAFE_INTEGER_MAX);
        assert!(
            serialize_mysql_value(
                &mysql_value,
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::empty()
            )
            .is_number()
        );

        let mysql_value = mysql_async::Value::Int(-JS_SAFE_INTEGER_MAX - 1);
        assert!(
            serialize_mysql_value(
                &mysql_value,
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::empty()
            )
            .is_string()
        );
    }

    #[test]
    fn uint_boundary_safe_integer() {
        let mysql_value = mysql_async::Value::UInt(JS_SAFE_INTEGER_MAX.unsigned_abs());
        assert!(
            serialize_mysql_value(
                &mysql_value,
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::UNSIGNED_FLAG
            )
            .is_number()
        );

        let mysql_value = mysql_async::Value::UInt(JS_SAFE_INTEGER_MAX.unsigned_abs() + 1);
        assert!(
            serialize_mysql_value(
                &mysql_value,
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::UNSIGNED_FLAG
            )
            .is_string()
        );
    }

    #[test]
    fn bit_large_value_becomes_string() {
        let bytes = &u64::MAX.to_be_bytes();
        let result = serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_BIT, ColumnFlags::empty());
        assert!(result.is_string());
    }

    #[test]
    fn serialize_bytes_json_type() {
        let bytes = br#"{"key": "value"}"#;
        let result =
            serialize_bytes_value(bytes, ColumnType::MYSQL_TYPE_JSON, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!(r#"{"key": "value"}"#));
    }

    #[test]
    fn serialize_bytes_enum_and_set() {
        let result =
            serialize_bytes_value(b"val1", ColumnType::MYSQL_TYPE_ENUM, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!("val1"));

        let result =
            serialize_bytes_value(b"a,b,c", ColumnType::MYSQL_TYPE_SET, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!("a,b,c"));
    }

    #[test]
    fn serialize_bytes_binary_string_types() {
        use base64::{Engine, engine::general_purpose::STANDARD};
        let bytes = &[0x00, 0x01, 0x02];

        let result = serialize_bytes_value(
            bytes,
            ColumnType::MYSQL_TYPE_STRING,
            ColumnFlags::BINARY_FLAG,
        );
        assert_eq!(result, serde_json::json!(STANDARD.encode(bytes)));

        let result = serialize_bytes_value(
            bytes,
            ColumnType::MYSQL_TYPE_TINY_BLOB,
            ColumnFlags::BINARY_FLAG,
        );
        assert_eq!(result, serde_json::json!(STANDARD.encode(bytes)));

        let result = serialize_bytes_value(
            bytes,
            ColumnType::MYSQL_TYPE_MEDIUM_BLOB,
            ColumnFlags::BINARY_FLAG,
        );
        assert_eq!(result, serde_json::json!(STANDARD.encode(bytes)));

        let text = b"long text";
        let result =
            serialize_bytes_value(text, ColumnType::MYSQL_TYPE_LONG_BLOB, ColumnFlags::empty());
        assert_eq!(result, serde_json::json!("long text"));

        let result = serialize_bytes_value(
            bytes,
            ColumnType::MYSQL_TYPE_LONG_BLOB,
            ColumnFlags::BINARY_FLAG,
        );
        assert_eq!(result, serde_json::json!(STANDARD.encode(bytes)));
    }

    #[test]
    fn serialize_float_and_double_values() {
        let mysql_value = mysql_async::Value::Float(1.25);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_FLOAT,
            ColumnFlags::empty(),
        );
        assert!(result.is_number());

        let mysql_value = mysql_async::Value::Double(2.5);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_DOUBLE,
            ColumnFlags::empty(),
        );
        assert!(result.is_number());
    }

    #[test]
    fn serialize_negative_int() {
        let mysql_value = mysql_async::Value::Int(-100);
        let result = serialize_mysql_value(
            &mysql_value,
            ColumnType::MYSQL_TYPE_LONG,
            ColumnFlags::empty(),
        );
        assert_eq!(result, serde_json::json!(-100));
    }
}

#[cfg(not(coverage))]
mod mock_server_batches {
    use super::test_app_state;
    use crate::common::editor_session_fixtures::{EDITOR_ROW_LIMIT, EDITOR_TAB};
    use crate::common::mock_mysql_server::{
        MockCell, MockMultiResultStep, MockMySqlServer, MockQueryStep,
    };
    use crate::common::mock_session::{
        integer_column, mock_connection_params, mock_pool, register_mock_connection,
    };
    use crate::common::multi_result_fixtures::{sorted, sorted_distinct};
    use sqllumen_lib::mysql::query_executor::{
        ExecuteMultiQueryRequest, MultiQueryResultItem, execute_multi_query_impl,
    };

    const BATCH_CONNECTION_ID: &str = "mq-call-batch";
    const FIRST_SELECT: &str = "SELECT 1 AS a LIMIT 1";
    const PROCEDURE_CALL: &str = "CALL proc_touch_then_list()";
    const LAST_SELECT: &str = "SELECT 2 AS b LIMIT 1";

    fn single_value_step(query: &'static str, column: &'static str, value: i64) -> MockQueryStep {
        MockQueryStep::with_rows(
            query,
            vec![integer_column(column)],
            vec![vec![MockCell::I64(value)]],
        )
    }

    fn procedure_with_one_row_set() -> MockMultiResultStep {
        MockMultiResultStep {
            query: PROCEDURE_CALL,
            leading_ok_affected: vec![1],
            columns: vec![integer_column("n")],
            rows: vec![vec![MockCell::I64(7)]],
        }
    }

    async fn run_select_call_select_batch() -> Vec<MultiQueryResultItem> {
        let server = MockMySqlServer::start_script_with_multi_results(
            vec![
                single_value_step(FIRST_SELECT, "a", 1),
                single_value_step(LAST_SELECT, "b", 2),
            ],
            vec![procedure_with_one_row_set()],
        )
        .await;
        let state = test_app_state();
        let params = mock_connection_params(BATCH_CONNECTION_ID, server.port);
        register_mock_connection(&state, mock_pool(server.port), params);

        let response = execute_multi_query_impl(
            &state,
            &ExecuteMultiQueryRequest {
                connection_id: BATCH_CONNECTION_ID.to_string(),
                tab_id: EDITOR_TAB.to_string(),
                statements: [FIRST_SELECT, PROCEDURE_CALL, LAST_SELECT]
                    .map(str::to_string)
                    .to_vec(),
                row_limit: Some(EDITOR_ROW_LIMIT),
                run_export: None,
            },
        )
        .await
        .expect("the batch runs against the mock server");
        response.results
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_call_inside_a_batch_keeps_statement_order_and_is_not_re_executable() {
        let results = run_select_call_select_batch().await;

        let source_sql: Vec<&str> = results
            .iter()
            .map(|item| item.source_sql.as_str())
            .collect();
        assert_eq!(source_sql, vec![FIRST_SELECT, PROCEDURE_CALL, LAST_SELECT]);
        let re_executable: Vec<bool> = results.iter().map(|item| item.re_executable).collect();
        assert_eq!(re_executable, vec![true, false, true]);
        let errors: Vec<Option<&String>> = results.iter().map(|item| item.error.as_ref()).collect();
        assert_eq!(errors, vec![None, None, None]);
        let query_ids: Vec<&str> = results.iter().map(|item| item.query_id.as_str()).collect();
        assert_eq!(sorted_distinct(&query_ids), sorted(&query_ids));
    }
}
