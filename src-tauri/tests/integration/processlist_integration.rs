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
use sqllumen_lib::db::ssl_mode::SslMode;

#[cfg(not(coverage))]
use crate::common::history_polling::wait_for_logged_history;
#[cfg(not(coverage))]
use crate::common::mock_mysql_server::{MockCell, MockColumnDef, MockMySqlServer, MockQueryStep};
#[cfg(not(coverage))]
use opensrv_mysql::{ColumnFlags, ColumnType, ErrorKind};
#[cfg(not(coverage))]
use sqllumen_lib::commands::connections::{SaveConnectionInput, save_connection_impl};
#[cfg(not(coverage))]
use sqllumen_lib::commands::history::list_history_impl;
#[cfg(not(coverage))]
use sqllumen_lib::commands::mysql::open_connection_impl;
#[cfg(not(coverage))]
use sqllumen_lib::mysql::pool::SslSettings;
#[cfg(not(coverage))]
use sqllumen_lib::mysql::registry::{ConnectionStatus, RegistryEntry, StoredConnectionParams};
#[cfg(not(coverage))]
use sqllumen_lib::state::AppState;
#[cfg(not(coverage))]
use tokio_util::sync::CancellationToken;

#[cfg(not(coverage))]
fn save_input(port: u16) -> SaveConnectionInput {
    SaveConnectionInput {
        name: "Test DB".to_string(),
        host: "127.0.0.1".to_string(),
        port: port.into(),
        username: "root".to_string(),
        password: None,
        default_database: None,
        ssl_mode: SslMode::Disabled,
        ssl_ca_path: None,
        ssl_cert_path: None,
        ssl_key_path: None,
        color: None,
        group_id: None,
        read_only: false,
        sort_order: 0,
        connect_timeout_secs: Some(30),
        keepalive_interval_secs: Some(60),
    }
}

#[cfg(not(coverage))]
fn save_input_read_only(port: u16) -> SaveConnectionInput {
    SaveConnectionInput {
        read_only: true,
        ..save_input(port)
    }
}

#[cfg(not(coverage))]
fn processlist_steps() -> Vec<MockQueryStep> {
    vec![MockQueryStep {
        query: "SHOW FULL PROCESSLIST",
        columns: vec![
            MockColumnDef {
                name: "Id",
                coltype: ColumnType::MYSQL_TYPE_LONGLONG,
                colflags: ColumnFlags::UNSIGNED_FLAG,
            },
            MockColumnDef {
                name: "User",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Host",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "db",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Command",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Time",
                coltype: ColumnType::MYSQL_TYPE_LONGLONG,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "State",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Info",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
        ],
        rows: vec![vec![
            MockCell::U64(42),
            MockCell::Bytes(b"root"),
            MockCell::Bytes(b"localhost:3306"),
            MockCell::Bytes(b"mydb"),
            MockCell::Bytes(b"Query"),
            MockCell::I64(5),
            MockCell::Bytes(b"executing"),
            MockCell::Bytes(b"SELECT 1"),
        ]],
        error: None,
        affected_rows: None,
    }]
}

#[cfg(not(coverage))]
async fn open_session(state: &AppState, port: u16, read_only: bool) -> String {
    let input = if read_only {
        save_input_read_only(port)
    } else {
        save_input(port)
    };
    let profile_id = save_connection_impl(state, input).expect("save");
    let result = open_connection_impl(state, crate::common::open_payload(&profile_id))
        .await
        .expect("open");
    result.session_id
}

#[cfg(not(coverage))]
fn processlist_steps_with_kill_error() -> Vec<MockQueryStep> {
    let mut steps = processlist_steps();
    steps.push(MockQueryStep {
        query: "KILL QUERY 99",
        columns: vec![],
        rows: vec![],
        error: Some((ErrorKind::ER_WRONG_VALUE, b"Cannot kill query 99")),
        affected_rows: None,
    });
    steps
}

#[cfg(not(coverage))]
fn processlist_steps_with_rds_kill_error() -> Vec<MockQueryStep> {
    let mut steps = processlist_steps();
    steps.extend([
        MockQueryStep {
            query: "SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = 'mysql' AND ROUTINE_NAME = 'rds_kill' AND ROUTINE_TYPE = 'PROCEDURE' LIMIT 1",
            columns: vec![MockColumnDef {
                name: "ROUTINE_NAME",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            }],
            rows: vec![vec![MockCell::Bytes(b"rds_kill")]],
            error: None,
            affected_rows: None,
        },
        MockQueryStep {
            query: "CALL mysql.rds_kill(99)",
            columns: vec![],
            rows: vec![],
            error: Some((ErrorKind::ER_WRONG_VALUE, b"Used mysql.rds_kill")),
            affected_rows: None,
        },
    ]);
    steps
}

#[cfg(not(coverage))]
fn processlist_steps_with_signed_id_and_null_fields() -> Vec<MockQueryStep> {
    vec![MockQueryStep {
        query: "SHOW FULL PROCESSLIST",
        columns: vec![
            MockColumnDef {
                name: "Id",
                coltype: ColumnType::MYSQL_TYPE_LONGLONG,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "User",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Host",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "db",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Command",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Time",
                coltype: ColumnType::MYSQL_TYPE_LONGLONG,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "State",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
            MockColumnDef {
                name: "Info",
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            },
        ],
        rows: vec![vec![
            MockCell::I64(7),
            MockCell::Null,
            MockCell::Null,
            MockCell::Null,
            MockCell::Bytes(b"Sleep"),
            MockCell::Null,
            MockCell::Null,
            MockCell::Null,
        ]],
        error: None,
        affected_rows: None,
    }]
}

#[cfg(not(coverage))]
struct MockSession<'a> {
    session_id: &'a str,
    port: u16,
    read_only: bool,
}

#[cfg(not(coverage))]
fn register_mock_session(state: &AppState, session: MockSession<'_>) {
    let MockSession {
        session_id,
        port,
        read_only,
    } = session;
    let pool = crate::common::mock_session::mock_pool(port);

    state.registry.insert(
        session_id.to_string(),
        RegistryEntry {
            pool,
            session_id: session_id.to_string(),
            profile_id: "profile-processlist-test".to_string(),
            status: ConnectionStatus::Connected,
            server_version: "8.0.36-mock".to_string(),
            cancellation_token: CancellationToken::new(),
            connection_params: StoredConnectionParams {
                profile_id: "profile-processlist-test".to_string(),
                host: "127.0.0.1".to_string(),
                port,
                username: "root".to_string(),
                has_password: false,
                keychain_ref: None,
                default_database: None,
                ssl: SslSettings::default(),
                connect_timeout_secs: 30,
                keepalive_interval_secs: 60,
                session_password: None,
            },
            read_only,
        },
    );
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
            session_id: "sess-processlist",
            port: server.port,
            read_only: false,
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
            session_id: "sess-processlist-null",
            port: server.port,
            read_only: false,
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
            session_id: "sess-readonly",
            port: server.port,
            read_only: true,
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
            session_id: "sess-rds",
            port: server.port,
            read_only: false,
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
            session_id: "sess-kill",
            port: server.port,
            read_only: false,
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
            session_id: "sess-kill-error",
            port: server.port,
            read_only: false,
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
