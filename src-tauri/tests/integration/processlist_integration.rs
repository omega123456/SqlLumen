//! Integration tests for processlist commands (`commands/processlist.rs`).
//!
//! Tests that open real MySQL connections via `MockMySqlServer` are gated
//! behind `#[cfg(not(coverage))]` because the `#[cfg(coverage)]` build
//! stubs out `open_connection_impl` (it creates a pool, immediately closes
//! it, and never registers the session in the connection registry).
//! This matches the pattern used in `table_data_integration.rs`.

use crate::common;
use sqllumen_lib::commands::processlist::{get_processlist_impl, kill_queries_impl};

#[cfg(not(coverage))]
use crate::common::history_polling::wait_for_logged_history;
#[cfg(not(coverage))]
use crate::common::mock_mysql_server::{MockCell, MockColumnDef, MockMySqlServer, MockQueryStep};
#[cfg(not(coverage))]
use crate::common::mock_session::{MockSession, mock_pool, register_session_pool};
#[cfg(not(coverage))]
use opensrv_mysql::{ColumnFlags, ColumnType, ErrorKind};
#[cfg(not(coverage))]
use sqllumen_lib::commands::connections::SaveConnectionInput;
#[cfg(not(coverage))]
use sqllumen_lib::commands::history::list_history_impl;
#[cfg(not(coverage))]
use sqllumen_lib::state::AppState;

#[cfg(not(coverage))]
const PROCESSLIST_CONNECT_TIMEOUT_SECS: i64 = 30;
#[cfg(not(coverage))]
const PROCESSLIST_KEEPALIVE_INTERVAL_SECS: i64 = 60;
#[cfg(not(coverage))]
use crate::common::tauri_ipc::{open_profile_session, save_input};

#[cfg(not(coverage))]
const PROCESSLIST_PROFILE_ID: &str = "profile-processlist-test";

#[cfg(not(coverage))]
fn register_mock_session(state: &AppState, session: MockSession<'_>) {
    register_session_pool(state, session, mock_pool(session.port));
}

#[cfg(not(coverage))]
fn processlist_profile_input(port: u16, read_only: bool) -> SaveConnectionInput {
    SaveConnectionInput {
        read_only,
        connect_timeout_secs: Some(PROCESSLIST_CONNECT_TIMEOUT_SECS),
        keepalive_interval_secs: Some(PROCESSLIST_KEEPALIVE_INTERVAL_SECS),
        ..save_input(port)
    }
}

#[cfg(not(coverage))]
fn processlist_steps() -> Vec<MockQueryStep> {
    vec![MockQueryStep::with_rows(
        "SHOW FULL PROCESSLIST",
        vec![
            MockColumnDef::new(
                "Id",
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "User",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Host",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "db",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Command",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Time",
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "State",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Info",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
        ],
        vec![vec![
            MockCell::U64(42),
            MockCell::Bytes(b"root"),
            MockCell::Bytes(b"localhost:3306"),
            MockCell::Bytes(b"mydb"),
            MockCell::Bytes(b"Query"),
            MockCell::I64(5),
            MockCell::Bytes(b"executing"),
            MockCell::Bytes(b"SELECT 1"),
        ]],
    )]
}

#[cfg(not(coverage))]
async fn open_session(state: &AppState, port: u16, read_only: bool) -> String {
    open_profile_session(state, processlist_profile_input(port, read_only)).await
}

#[cfg(not(coverage))]
fn processlist_steps_with_kill_error() -> Vec<MockQueryStep> {
    let mut steps = processlist_steps();
    steps.push(MockQueryStep::error(
        "KILL QUERY 99",
        ErrorKind::ER_WRONG_VALUE,
        b"Cannot kill query 99",
    ));
    steps
}

#[cfg(not(coverage))]
fn processlist_steps_with_rds_kill_error() -> Vec<MockQueryStep> {
    let mut steps = processlist_steps();
    steps.extend([
        MockQueryStep::with_rows("SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = 'mysql' AND ROUTINE_NAME = 'rds_kill' AND ROUTINE_TYPE = 'PROCEDURE' LIMIT 1", vec![MockColumnDef::new("ROUTINE_NAME", ColumnType::MYSQL_TYPE_VAR_STRING, ColumnFlags::empty())], vec![vec![MockCell::Bytes(b"rds_kill")]]),
        MockQueryStep::error("CALL mysql.rds_kill(99)", ErrorKind::ER_WRONG_VALUE, b"Used mysql.rds_kill"),
    ]);
    steps
}

#[cfg(not(coverage))]
fn processlist_steps_with_signed_id_and_null_fields() -> Vec<MockQueryStep> {
    vec![MockQueryStep::with_rows(
        "SHOW FULL PROCESSLIST",
        vec![
            MockColumnDef::new("Id", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::empty()),
            MockColumnDef::new(
                "User",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Host",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "db",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Command",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Time",
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "State",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "Info",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
        ],
        vec![vec![
            MockCell::I64(7),
            MockCell::Null,
            MockCell::Null,
            MockCell::Null,
            MockCell::Bytes(b"Sleep"),
            MockCell::Null,
            MockCell::Null,
            MockCell::Null,
        ]],
    )]
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_get_processlist_returns_rows() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    let server = MockMySqlServer::start_script(processlist_steps()).await;

    let session_id = open_session(&state, server.port, false).await;
    let rows = get_processlist_impl(&state, &session_id)
        .await
        .expect("should get processlist");
    assert!(!rows.is_empty());
    assert_eq!(rows[0].id, 42);
    assert_eq!(rows[0].user, "root");
    assert_eq!(rows[0].host, "localhost:3306");
    assert_eq!(rows[0].db.as_deref(), Some("mydb"));
    assert_eq!(rows[0].command, "Query");
    assert_eq!(rows[0].time, 5);
    assert_eq!(rows[0].state.as_deref(), Some("executing"));
    assert_eq!(rows[0].info.as_deref(), Some("SELECT 1"));
}

#[tokio::test]
async fn test_get_processlist_invalid_session() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();
    let result = get_processlist_impl(&state, "nonexistent").await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_get_processlist_returns_rows_with_registered_mock_session() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    let server = MockMySqlServer::start_script(processlist_steps()).await;
    register_mock_session(
        &state,
        MockSession {
            profile_id: PROCESSLIST_PROFILE_ID,
            port: server.port,
            ..MockSession::new("sess-processlist")
        },
    );

    let rows = get_processlist_impl(&state, "sess-processlist")
        .await
        .expect("should get processlist");

    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].id, 42);
    assert_eq!(rows[0].state.as_deref(), Some("executing"));
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_get_processlist_handles_signed_ids_and_null_fields() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    let server =
        MockMySqlServer::start_script(processlist_steps_with_signed_id_and_null_fields()).await;
    register_mock_session(
        &state,
        MockSession {
            profile_id: PROCESSLIST_PROFILE_ID,
            port: server.port,
            ..MockSession::new("sess-processlist-null")
        },
    );

    let rows = get_processlist_impl(&state, "sess-processlist-null")
        .await
        .expect("should get processlist");

    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].id, 7);
    assert_eq!(rows[0].user, "");
    assert_eq!(rows[0].host, "");
    assert_eq!(rows[0].db, None);
    assert_eq!(rows[0].command, "Sleep");
    assert_eq!(rows[0].time, 0);
    assert_eq!(rows[0].state, None);
    assert_eq!(rows[0].info, None);
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_kill_queries_allows_read_only_connection() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    let server = MockMySqlServer::start_script(processlist_steps()).await;
    let session_id = open_session(&state, server.port, true).await;

    let results = kill_queries_impl(
        &state,
        sqllumen_lib::commands::processlist::KillQueriesRequest {
            session_id: session_id.to_string(),
            ids: vec![42],
        },
    )
    .await
    .expect("read-only profiles should still be able to kill queries");
    assert!(results[0].success);
}

#[tokio::test]
async fn test_kill_queries_invalid_session() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();
    let result = kill_queries_impl(
        &state,
        sqllumen_lib::commands::processlist::KillQueriesRequest {
            session_id: "nonexistent".to_string(),
            ids: vec![1],
        },
    )
    .await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_kill_queries_allows_read_only_registered_mock_session() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    let server = MockMySqlServer::start_script(processlist_steps()).await;
    register_mock_session(
        &state,
        MockSession {
            profile_id: PROCESSLIST_PROFILE_ID,
            port: server.port,
            read_only: true,
            ..MockSession::new("sess-readonly")
        },
    );

    let results = kill_queries_impl(
        &state,
        sqllumen_lib::commands::processlist::KillQueriesRequest {
            session_id: "sess-readonly".to_string(),
            ids: vec![42],
        },
    )
    .await
    .expect("read-only profiles should still be able to kill queries");
    assert!(results[0].success);
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_kill_queries_uses_rds_stored_procedure() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();
    state
        .db
        .lock()
        .expect("db lock")
        .execute(
            "INSERT INTO connections (id, name, created_at, updated_at) \
             VALUES ('profile-processlist-test', 'Test DB', '0', '0')",
            [],
        )
        .expect("seed connection");

    let server = MockMySqlServer::start_script(processlist_steps_with_rds_kill_error()).await;
    register_mock_session(
        &state,
        MockSession {
            profile_id: PROCESSLIST_PROFILE_ID,
            port: server.port,
            ..MockSession::new("sess-rds")
        },
    );

    let results = kill_queries_impl(
        &state,
        sqllumen_lib::commands::processlist::KillQueriesRequest {
            session_id: "sess-rds".to_string(),
            ids: vec![99],
        },
    )
    .await
    .expect("kill queries should return result list");

    assert!(!results[0].success);
    assert!(
        results[0]
            .error
            .as_deref()
            .unwrap_or_default()
            .contains("Used mysql.rds_kill")
    );

    assert!(
        wait_for_logged_history(&state.db).await,
        "history entry logged"
    );
    let page = list_history_impl(
        &state,
        &sqllumen_lib::commands::history::ListHistoryRequest {
            connection_id: "profile-processlist-test".to_string(),
            page: 1,
            page_size: 50,
            search: None,
            since: None,
        },
    )
    .expect("history");
    assert_eq!(page.total, 1);
    assert_eq!(page.entries[0].sql_text, "CALL mysql.rds_kill(99)");
    assert!(!page.entries[0].success);
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_kill_queries_returns_results_with_registered_mock_session() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    let server = MockMySqlServer::start_script(processlist_steps()).await;
    register_mock_session(
        &state,
        MockSession {
            profile_id: PROCESSLIST_PROFILE_ID,
            port: server.port,
            ..MockSession::new("sess-kill")
        },
    );

    let results = kill_queries_impl(
        &state,
        sqllumen_lib::commands::processlist::KillQueriesRequest {
            session_id: "sess-kill".to_string(),
            ids: vec![42, 99],
        },
    )
    .await
    .expect("should kill queries");

    assert_eq!(results.len(), 2);
    assert!(results.iter().all(|result| result.success));
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_kill_queries_returns_per_id_failures() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    let server = MockMySqlServer::start_script(processlist_steps_with_kill_error()).await;
    register_mock_session(
        &state,
        MockSession {
            profile_id: PROCESSLIST_PROFILE_ID,
            port: server.port,
            ..MockSession::new("sess-kill-error")
        },
    );

    let results = kill_queries_impl(
        &state,
        sqllumen_lib::commands::processlist::KillQueriesRequest {
            session_id: "sess-kill-error".to_string(),
            ids: vec![42, 99],
        },
    )
    .await
    .expect("kill queries should return result list");

    assert_eq!(results.len(), 2);
    assert!(results[0].success);
    assert!(!results[1].success);
    assert!(
        results[1]
            .error
            .as_deref()
            .unwrap_or_default()
            .contains("Cannot kill query 99")
    );
}

#[cfg(not(coverage))]
#[tokio::test]
async fn test_kill_queries_returns_results() {
    common::ensure_fake_backend_once();
    let state = common::test_app_state();

    // The mock server will return OK for any unknown query (including KILL QUERY)
    let server = MockMySqlServer::start_script(processlist_steps()).await;
    let session_id = open_session(&state, server.port, false).await;

    let results = kill_queries_impl(
        &state,
        sqllumen_lib::commands::processlist::KillQueriesRequest {
            session_id: session_id.to_string(),
            ids: vec![42, 99],
        },
    )
    .await
    .expect("should kill queries");
    assert_eq!(results.len(), 2);
    assert_eq!(results[0].id, 42);
    assert!(results[0].success);
    assert_eq!(results[1].id, 99);
    assert!(results[1].success);
}
