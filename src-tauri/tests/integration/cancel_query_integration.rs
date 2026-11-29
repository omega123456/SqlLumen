//! Integration tests for query cancellation via `cancel_query_impl`.
//!
//! Tests verify:
//! - No-op cancel returns `Ok(false)` when no running query exists
//! - Thread ID tracking in `running_queries` works correctly
//! - `KILL QUERY` is issued when a running query exists (non-coverage, mock MySQL)

use crate::common;
use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::editor_session_fixtures::EDITOR_TAB;

use sqllumen_lib::mysql::query_executor::cancel_query_impl;

// ── No-op cancel (no running query) ──────────────────────────────────────────

#[tokio::test]
async fn cancel_query_returns_false_when_no_running_query() {
    let state = common::test_app_state();

    let result = cancel_query_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: EDITOR_TAB.to_string(),
        },
    )
    .await;
    assert_eq!(
        result,
        Ok(false),
        "should return Ok(false) for missing query"
    );
}

#[tokio::test]
async fn cancel_query_returns_false_for_wrong_connection_id() {
    let state = common::test_app_state();

    // Insert a thread ID for a different connection
    state
        .running_queries
        .write()
        .await
        .insert(("conn-other".to_string(), EDITOR_TAB.to_string()), 42u64);

    let result = cancel_query_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: EDITOR_TAB.to_string(),
        },
    )
    .await;
    assert_eq!(
        result,
        Ok(false),
        "should return Ok(false) for wrong connection"
    );
}

#[tokio::test]
async fn cancel_query_returns_false_for_wrong_tab_id() {
    let state = common::test_app_state();

    // Insert a thread ID for a different tab
    state.running_queries.write().await.insert(
        (DEFAULT_CONNECTION_ID.to_string(), "tab-other".to_string()),
        42u64,
    );

    let result = cancel_query_impl(
        &state,
        &sqllumen_lib::commands::requests::ConnectionTabRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            tab_id: EDITOR_TAB.to_string(),
        },
    )
    .await;
    assert_eq!(result, Ok(false), "should return Ok(false) for wrong tab");
}

// ── Running queries tracking ─────────────────────────────────────────────────

#[tokio::test]
async fn running_queries_insert_and_remove() {
    let state = common::test_app_state();
    let key = (DEFAULT_CONNECTION_ID.to_string(), EDITOR_TAB.to_string());

    // Initially empty
    assert!(state.running_queries.read().await.is_empty());

    // Insert
    state
        .running_queries
        .write()
        .await
        .insert(key.clone(), 999u64);

    {
        let running = state.running_queries.read().await;
        assert_eq!(running.get(&key), Some(&999u64));
    }

    // Remove
    state.running_queries.write().await.remove(&key);
    assert!(state.running_queries.read().await.is_empty());
}

// ── Coverage-mode tests ──────────────────────────────────────────────────────

#[cfg(coverage)]
mod coverage_cancel {
    use super::*;
    use crate::common::mock_session::{MockSession, register_unreachable_session};
    use sqllumen_lib::mysql::query_executor::execute_query_impl;
    use sqllumen_lib::state::AppState;

    fn register_lazy_pool(state: &AppState, connection_id: &str) {
        register_unreachable_session(state, MockSession::new(connection_id));
    }

    #[tokio::test]
    async fn execute_query_coverage_stub_tracks_running_queries() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "conn-cov");

        // Before execution, running_queries should be empty
        assert!(state.running_queries.read().await.is_empty());

        // Execute — the coverage stub inserts and removes dummy thread ID 42
        let result = execute_query_impl(
            &state,
            &sqllumen_lib::mysql::query_executor::ExecuteQueryRequest {
                connection_id: "conn-cov".to_string(),
                tab_id: EDITOR_TAB.to_string(),
                sql: "SELECT 1".to_string(),
                row_limit: Some(100),
                view_spec: None,
            },
        )
        .await
        .expect("coverage stub should succeed");

        assert!(!result.query_id.is_empty());

        // After execution, running_queries should be empty (cleanup happened)
        assert!(state.running_queries.read().await.is_empty());
    }

    #[tokio::test]
    async fn cancel_query_no_op_coverage() {
        let state = common::test_app_state();

        // No running query → Ok(false)
        let result = cancel_query_impl(
            &state,
            &sqllumen_lib::commands::requests::ConnectionTabRequest {
                connection_id: DEFAULT_CONNECTION_ID.to_string(),
                tab_id: EDITOR_TAB.to_string(),
            },
        )
        .await;
        assert_eq!(result, Ok(false));
    }

    #[tokio::test]
    async fn cancel_query_found_thread_id_with_connection() {
        let state = common::test_app_state();
        register_lazy_pool(&state, "conn-cancel");

        // Insert a running query thread ID
        state
            .running_queries
            .write()
            .await
            .insert(("conn-cancel".to_string(), EDITOR_TAB.to_string()), 999u64);

        // Coverage stub: thread ID found + connection exists → Ok(true)
        let result = cancel_query_impl(
            &state,
            &sqllumen_lib::commands::requests::ConnectionTabRequest {
                connection_id: "conn-cancel".to_string(),
                tab_id: EDITOR_TAB.to_string(),
            },
        )
        .await;
        assert_eq!(
            result,
            Ok(true),
            "should return Ok(true) when thread ID found and connection exists"
        );
    }

    #[tokio::test]
    async fn cancel_query_found_thread_id_no_connection() {
        let state = common::test_app_state();

        // Insert a running query thread ID but do NOT register a pool
        state
            .running_queries
            .write()
            .await
            .insert(("no-conn".to_string(), EDITOR_TAB.to_string()), 123u64);

        // Coverage stub: thread ID found but connection not in registry → Err
        let result = cancel_query_impl(
            &state,
            &sqllumen_lib::commands::requests::ConnectionTabRequest {
                connection_id: "no-conn".to_string(),
                tab_id: EDITOR_TAB.to_string(),
            },
        )
        .await;
        assert!(result.is_err(), "should error when connection not found");
        assert!(
            result.unwrap_err().contains("not found"),
            "error should mention connection not found"
        );
    }
}

// ── Non-coverage: KILL QUERY via mock MySQL server ───────────────────────────

#[cfg(not(coverage))]
mod mock_cancel {
    use super::*;
    use crate::common::mock_mysql_server::MockMySqlServer;

    async fn start_mock_accepting_kill()
    -> (MockMySqlServer, sqllumen_lib::mysql::pool::BackgroundPool) {
        let server = MockMySqlServer::start_script(vec![]).await;

        let pool = crate::common::mock_session::mock_pool(server.port);

        (server, pool)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn cancel_query_issues_kill_when_thread_id_found() {
        let (server, pool) = start_mock_accepting_kill().await;
        let state = common::test_app_state();

        // Register the mock pool in the state registry so cancel_query_impl can find it
        crate::common::mock_session::register_mock_pool(&state, DEFAULT_CONNECTION_ID, pool);

        // Simulate a running query by inserting a thread ID
        state.running_queries.write().await.insert(
            (DEFAULT_CONNECTION_ID.to_string(), EDITOR_TAB.to_string()),
            12345u64,
        );

        // cancel_query_impl should find the thread ID and issue KILL QUERY 12345
        // The mock server returns OK for unmatched queries (like KILL QUERY 12345)
        let result = cancel_query_impl(
            &state,
            &sqllumen_lib::commands::requests::ConnectionTabRequest {
                connection_id: DEFAULT_CONNECTION_ID.to_string(),
                tab_id: EDITOR_TAB.to_string(),
            },
        )
        .await;
        assert_eq!(
            result,
            Ok(true),
            "should return Ok(true) after issuing KILL QUERY"
        );
        assert_eq!(server.killed_thread_ids(), vec![12345]);
        let kill_was_text_query = server
            .text_queries()
            .contains(&"KILL QUERY 12345".to_string());
        assert!(
            kill_was_text_query,
            "KILL QUERY should arrive as a text query"
        );
    }
}
