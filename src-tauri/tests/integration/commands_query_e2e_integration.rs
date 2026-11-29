//! Query IPC against the in-process mock MySQL server. Omitted from `cargo sqllumen-llvm-cov`:
//! instrumented builds replace the database-executing functions with coverage stubs; `pnpm test:rust` runs this suite.

#![cfg(not(coverage))]

use crate::common;
use crate::common::editor_session_fixtures::EDITOR_TAB;
use crate::common::polling::wait_until_blocking;
use crate::common::tauri_ipc::{
    self, TestApp, build_app, invoke_payload_command, invoke_tauri_command, open_mock_session,
};

use crate::common::log_capture::LogCaptureGuard;
use crate::common::mock_mysql_server::{
    MockCell, MockColumnDef, MockDateTimeValue, MockMySqlServer, MockQueryResponse, MockQueryStep,
    MockTimeValue,
};
use jiff::civil;
use opensrv_mysql::{ColumnFlags, ColumnType, ErrorKind};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqllumen_lib::commands::mysql::close_connection_impl;
use sqllumen_lib::commands::requests::ConnectionTabRequest;
use sqllumen_lib::commands::session::{
    SelectDatabaseRequest, select_database_impl, set_test_select_database_hook,
};
use sqllumen_lib::mysql::query_executor::{
    ExecuteCallQueryRequest, ExecuteMultiQueryRequest, ExecuteQueryRequest, ExecuteQueryResult,
    MultiQueryResult, MultiQueryResultItem, ReexecuteSingleResultRequest, cancel_query_impl,
    execute_call_query_impl, execute_multi_query_impl, execute_query_impl,
    reexecute_single_result_impl,
};
use sqllumen_lib::mysql::session::QUEUED_RUN_CANCELLED_MESSAGE;
use sqllumen_lib::state::AppState;
use tauri::Manager;

const DEFAULT_ROW_LIMIT: usize = 1000;
const SEED_ROW_LIMIT: usize = 25;

fn build_query_commands_app() -> TestApp {
    build_app(
        common::test_app_state(),
        tauri::generate_handler![
            tauri_ipc::save_connection,
            tauri_ipc::open_connection,
            execute_query,
            execute_multi_query,
            execute_call_query,
            reexecute_single_result,
            close_connection,
            select_database,
            cancel_query
        ],
    )
}

#[tauri::command]
async fn close_connection(
    connection_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    close_connection_impl(&state, &connection_id).await
}

#[tauri::command]
async fn select_database(
    payload: SelectDatabaseRequest,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    select_database_impl(&state, &payload).await
}

#[tauri::command]
async fn execute_query(
    payload: ExecuteQueryRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ExecuteQueryResult, String> {
    execute_query_impl(&state, &payload).await
}

#[tauri::command]
async fn execute_multi_query(
    payload: ExecuteMultiQueryRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MultiQueryResult, String> {
    execute_multi_query_impl(&state, &payload).await
}

#[tauri::command]
async fn execute_call_query(
    payload: ExecuteCallQueryRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MultiQueryResult, String> {
    execute_call_query_impl(&state, &payload).await
}

#[tauri::command]
async fn reexecute_single_result(
    payload: ReexecuteSingleResultRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MultiQueryResultItem, String> {
    reexecute_single_result_impl(&state, &payload).await
}

#[tauri::command]
async fn cancel_query(
    payload: ConnectionTabRequest,
    state: tauri::State<'_, AppState>,
) -> Result<bool, String> {
    cancel_query_impl(&state, &payload).await
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ColumnMetaDto {
    name: String,
    data_type: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExecuteQueryResultDto {
    columns: Vec<ColumnMetaDto>,
    total_rows: usize,
    first_window: ResultWindowDto,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MultiQueryResultItemDto {
    query_id: String,
    source_sql: String,
    columns: Vec<ColumnMetaDto>,
    total_rows: i64,
    execution_time_ms: u64,
    total_time_ms: u64,
    affected_rows: u64,
    auto_limit_applied: bool,
    error: Option<String>,
    re_executable: bool,
    view_row_count: usize,
    view_version: u64,
    truncated: bool,
    row_ceiling: usize,
    applied_row_limit: Option<usize>,
    full_export_blocked_reason: Option<String>,
    first_window: ResultWindowDto,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ResultWindowDto {
    offset: usize,
    rows: Vec<Vec<serde_json::Value>>,
    base_indices: Vec<u32>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct MultiQueryResultDto {
    results: Vec<MultiQueryResultItemDto>,
}

async fn execute_query_via_mock(response: MockQueryResponse) -> ExecuteQueryResultDto {
    let sql = response.query;
    let server = MockMySqlServer::start_script(vec![response.into()]).await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);

    invoke_payload_command(
        &webview,
        "execute_query",
        json!({
            "connectionId": session_id,
            "tabId": EDITOR_TAB,
            "sql": sql,
            "rowLimit": DEFAULT_ROW_LIMIT,
        }),
    )
    .expect("execute_query IPC should succeed")
}

async fn execute_multi_query_via_mock(
    steps: Vec<MockQueryStep>,
    statements: Vec<&'static str>,
    row_limit: usize,
) -> (MultiQueryResultDto, serde_json::Value) {
    let server = MockMySqlServer::start_script(steps).await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);

    let request_body = json!({
        "connectionId": session_id,
        "tabId": EDITOR_TAB,
        "statements": statements,
        "rowLimit": row_limit,
    });

    let result = invoke_payload_command(&webview, "execute_multi_query", request_body.clone())
        .expect("execute_multi_query IPC should succeed");

    (result, request_body)
}

async fn execute_call_query_via_mock(
    steps: Vec<MockQueryStep>,
    sql: &'static str,
    row_limit: usize,
) -> (MultiQueryResultDto, serde_json::Value) {
    let server = MockMySqlServer::start_script(steps).await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);

    let request_body = json!({
        "connectionId": session_id,
        "tabId": EDITOR_TAB,
        "sql": sql,
        "rowLimit": row_limit,
    });

    let result = invoke_payload_command(&webview, "execute_call_query", request_body.clone())
        .expect("execute_call_query IPC should succeed");

    (result, request_body)
}

async fn reexecute_single_result_via_mock(
    steps: Vec<MockQueryStep>,
    sql: &'static str,
    row_limit: usize,
) -> (MultiQueryResultItemDto, serde_json::Value) {
    let server = MockMySqlServer::start_script(steps).await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);

    let _initial: MultiQueryResultDto = invoke_payload_command(
        &webview,
        "execute_multi_query",
        json!({
            "connectionId": session_id,
            "tabId": EDITOR_TAB,
            "statements": [sql],
            "rowLimit": SEED_ROW_LIMIT,
        }),
    )
    .expect("seed execute_multi_query IPC should succeed");

    let request_body = json!({
        "connectionId": session_id,
        "tabId": EDITOR_TAB,
        "resultIndex": 0,
        "sql": sql,
        "rowLimit": row_limit,
    });

    let result = invoke_payload_command(&webview, "reexecute_single_result", request_body.clone())
        .expect("reexecute_single_result IPC should succeed");

    (result, request_body)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_query_ipc_serializes_mysql_result_values_instead_of_nulls() {
    let result = execute_query_via_mock(MockQueryResponse {
        query: "SELECT id, type, consumption, created_at FROM meter_readings_hourly LIMIT 1",
        columns: vec![
            MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "type",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "consumption",
                ColumnType::MYSQL_TYPE_NEWDECIMAL,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "created_at",
                ColumnType::MYSQL_TYPE_DATETIME,
                ColumnFlags::empty(),
            ),
        ],
        row: vec![
            MockCell::U32(1),
            MockCell::Bytes(b"electric"),
            MockCell::Bytes(b"0.38"),
            MockCell::DateTime(MockDateTimeValue(civil::date(2023, 10, 1).at(0, 0, 0, 0))),
        ],
    })
    .await;

    assert_eq!(
        result
            .columns
            .iter()
            .map(|column| column.name.as_str())
            .collect::<Vec<_>>(),
        vec!["id", "type", "consumption", "created_at"]
    );
    assert_eq!(result.total_rows, 1);
    assert_eq!(
        result.first_window.rows,
        vec![vec![
            serde_json::json!(1),
            serde_json::json!("electric"),
            serde_json::json!("0.38"),
            serde_json::json!("2023-10-01 00:00:00"),
        ]]
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_query_ipc_logs_decimal_columns_without_decode_errors() {
    let capture = LogCaptureGuard::start();

    let _result = execute_query_via_mock(MockQueryResponse {
        query: "SELECT id, type, consumption, cost, created_at FROM meter_readings_hourly LIMIT 1",
        columns: vec![
            MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::NOT_NULL_FLAG | ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "type",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "consumption",
                ColumnType::MYSQL_TYPE_NEWDECIMAL,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "cost",
                ColumnType::MYSQL_TYPE_NEWDECIMAL,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new(
                "created_at",
                ColumnType::MYSQL_TYPE_TIMESTAMP,
                ColumnFlags::empty(),
            ),
        ],
        row: vec![
            MockCell::U32(128),
            MockCell::Bytes(b"gas"),
            MockCell::Bytes(b"123.45"),
            MockCell::Bytes(b"67.89"),
            MockCell::DateTime(MockDateTimeValue(civil::date(2023, 12, 3).at(0, 0, 0, 0))),
        ],
    })
    .await;

    let logs = capture.contents();
    assert!(logs.contains("consumption=Some(\"123.45\")"));
    assert!(logs.contains("cost=Some(\"67.89\")"));
    assert!(!logs.contains("consumption=<decode_error"));
    assert!(!logs.contains("cost=<decode_error"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_query_ipc_serializes_unsafe_integers_as_strings() {
    let result = execute_query_via_mock(MockQueryResponse {
        query: "SELECT safe_signed, unsafe_signed, safe_unsigned, unsafe_unsigned FROM numeric_edges LIMIT 1",
        columns: vec![
            MockColumnDef::new("safe_signed", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::empty()),
            MockColumnDef::new("unsafe_signed", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::empty()),
            MockColumnDef::new("safe_unsigned", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::UNSIGNED_FLAG),
            MockColumnDef::new("unsafe_unsigned", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::UNSIGNED_FLAG),
        ],
        row: vec![
            MockCell::I64(9_007_199_254_740_991),
            MockCell::I64(-9_007_199_254_740_992),
            MockCell::U64(9_007_199_254_740_991),
            MockCell::U64(9_007_199_254_740_992),
        ],
    })
    .await;

    assert_eq!(result.total_rows, 1);
    assert_eq!(
        result.first_window.rows[0],
        vec![
            serde_json::json!(9_007_199_254_740_991i64),
            serde_json::json!("-9007199254740992"),
            serde_json::json!(9_007_199_254_740_991u64),
            serde_json::json!("9007199254740992"),
        ]
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_query_ipc_preserves_fractional_datetime_and_mysql_time_strings() {
    let result = execute_query_via_mock(MockQueryResponse {
        query: "SELECT created_at, elapsed FROM temporal_edges LIMIT 1",
        columns: vec![
            MockColumnDef::new(
                "created_at",
                ColumnType::MYSQL_TYPE_DATETIME,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new("elapsed", ColumnType::MYSQL_TYPE_TIME, ColumnFlags::empty()),
        ],
        row: vec![
            MockCell::DateTime(MockDateTimeValue(civil::date(2023, 10, 1).at(
                12,
                34,
                56,
                123_456_000,
            ))),
            MockCell::Time(MockTimeValue {
                negative: false,
                hours: 7,
                minutes: 15,
                seconds: 0,
                microseconds: 123_456,
            }),
        ],
    })
    .await;

    assert_eq!(result.total_rows, 1);
    assert_eq!(
        result.first_window.rows[0],
        vec![
            serde_json::json!("2023-10-01 12:34:56.123456"),
            serde_json::json!("07:15:00.123456"),
        ]
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_query_ipc_serializes_timestamp_and_negative_mysql_time_strings() {
    let result = execute_query_via_mock(MockQueryResponse {
        query: "SELECT created_at, elapsed FROM temporal_edges_negative LIMIT 1",
        columns: vec![
            MockColumnDef::new(
                "created_at",
                ColumnType::MYSQL_TYPE_TIMESTAMP,
                ColumnFlags::empty(),
            ),
            MockColumnDef::new("elapsed", ColumnType::MYSQL_TYPE_TIME, ColumnFlags::empty()),
        ],
        row: vec![
            MockCell::DateTime(MockDateTimeValue(civil::date(2023, 10, 2).at(
                1,
                2,
                3,
                654_321_000,
            ))),
            MockCell::Time(MockTimeValue {
                negative: true,
                hours: 27,
                minutes: 15,
                seconds: 0,
                microseconds: 123_456,
            }),
        ],
    })
    .await;

    assert_eq!(result.total_rows, 1);
    assert_eq!(
        result.first_window.rows[0],
        vec![
            serde_json::json!("2023-10-02 01:02:03.654321"),
            serde_json::json!("-27:15:00.123456"),
        ]
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_query_ipc_treats_call_as_dml_after_call_removal_from_select_like() {
    // After removing CALL from is_select_like, CALL statements that leak to
    // the execute_query path are treated as DML (execute, not fetch_all).
    // This test verifies that behavior — CALL should now be routed to
    // execute_call_query instead of execute_query.
    let result = execute_query_via_mock(MockQueryResponse {
        query: "CALL sp_list_users()",
        columns: vec![
            MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "name",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
        ],
        row: vec![MockCell::U32(1), MockCell::Bytes(b"Alice")],
    })
    .await;

    // CALL treated as DML: no columns, no rows, affected_rows from execute()
    assert!(
        result.columns.is_empty(),
        "CALL should be treated as DML — no columns"
    );
    assert_eq!(result.total_rows, 0);
    assert!(result.first_window.rows.is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_multi_query_ipc_uses_row_limit_and_serializes_rows_without_total_pages() {
    let statements = vec!["SELECT 1 AS id", "SELECT 2 AS id"];
    let steps = vec![
        MockQueryStep::with_rows(
            "SELECT 1 AS id LIMIT 321",
            vec![MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            )],
            vec![vec![MockCell::U32(1)]],
        ),
        MockQueryStep::with_rows(
            "SELECT 2 AS id LIMIT 321",
            vec![MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            )],
            vec![vec![MockCell::U32(2)]],
        ),
    ];

    let (result, request_body) = execute_multi_query_via_mock(steps, statements, 321).await;

    assert_eq!(request_body.get("rowLimit"), Some(&json!(321)));
    let sql_and_rows: Vec<(&str, i64, &Vec<Vec<serde_json::Value>>)> = result
        .results
        .iter()
        .map(|item| {
            (
                item.source_sql.as_str(),
                item.total_rows,
                &item.first_window.rows,
            )
        })
        .collect();
    assert_eq!(
        sql_and_rows,
        vec![
            ("SELECT 1 AS id", 1, &vec![vec![json!(1)]]),
            ("SELECT 2 AS id", 1, &vec![vec![json!(2)]]),
        ]
    );
    let serialized = serde_json::to_value(&result).expect("result should serialize");
    assert!(serialized.pointer("/results/0/firstWindow/rows").is_some());
    assert!(
        serialized
            .pointer("/results/0/firstWindow/baseIndices")
            .is_some()
    );
    assert!(serialized.pointer("/results/0/rows").is_none());
    assert!(serialized.pointer("/results/1/firstWindow/rows").is_some());
    assert!(
        serialized
            .pointer("/results/1/firstWindow/baseIndices")
            .is_some()
    );
    assert!(serialized.pointer("/results/1/rows").is_none());
    assert!(serialized.pointer("/results/0/totalPages").is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_call_query_ipc_uses_row_limit_and_serializes_rows_without_total_pages() {
    let sql = "CALL sp_list_users()";
    let steps = vec![MockQueryStep::with_rows(
        sql,
        vec![
            MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "name",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
        ],
        vec![vec![MockCell::U32(1), MockCell::Bytes(b"Alice")]],
    )];

    let (result, request_body) = execute_call_query_via_mock(steps, sql, 654).await;

    assert_eq!(request_body.get("rowLimit"), Some(&json!(654)));
    let result_rows: Vec<_> = result
        .results
        .iter()
        .map(|item| item.first_window.rows.clone())
        .collect();
    assert_eq!(result_rows, vec![vec![vec![json!(1), json!("Alice")]]]);
    let serialized = serde_json::to_value(&result).expect("result should serialize");
    assert!(serialized.pointer("/results/0/firstWindow/rows").is_some());
    assert!(
        serialized
            .pointer("/results/0/firstWindow/baseIndices")
            .is_some()
    );
    assert!(serialized.pointer("/results/0/rows").is_none());
    assert!(serialized.pointer("/results/0/totalPages").is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn reexecute_single_result_ipc_uses_row_limit_and_serializes_rows_without_total_pages() {
    let sql = "SELECT id, name FROM users";
    let seeded_query_step = MockQueryStep::with_rows(
        sql,
        vec![
            MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "name",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
        ],
        vec![vec![MockCell::U32(1), MockCell::Bytes(b"Alice")]],
    );
    let reexecute_step = MockQueryStep::with_rows(
        sql,
        vec![
            MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "name",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
        ],
        vec![vec![MockCell::U32(2), MockCell::Bytes(b"Bob")]],
    );

    let (result, request_body) =
        reexecute_single_result_via_mock(vec![seeded_query_step, reexecute_step], sql, 777).await;

    assert_eq!(request_body.get("rowLimit"), Some(&json!(777)));
    let serialized = serde_json::to_value(&result).expect("result should serialize");
    assert!(serialized.pointer("/firstWindow/rows").is_some());
    assert!(serialized.get("rows").is_none());
    assert!(serialized.get("totalPages").is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_query_ipc_runs_start_transaction_without_prepared_statement_protocol() {
    let server = MockMySqlServer::start_script_with_unsupported_prepared_prefixes(
        vec![],
        vec!["START TRANSACTION"],
    )
    .await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);

    let result: ExecuteQueryResultDto = invoke_payload_command(
        &webview,
        "execute_query",
        json!({
            "connectionId": session_id,
            "tabId": EDITOR_TAB,
            "sql": "START TRANSACTION",
            "rowLimit": DEFAULT_ROW_LIMIT,
        }),
    )
    .expect("START TRANSACTION should fall back to the text protocol");

    assert_eq!(result.total_rows, 0);
}

#[derive(Clone, Copy)]
struct SingleRun<'a> {
    connection_id: &'a str,
    tab_id: &'a str,
    sql: &'a str,
}

fn run_single(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    run: SingleRun<'_>,
) -> ExecuteQueryResultDto {
    try_run_single(webview, run).expect("execute_query IPC should succeed")
}

const EDITOR_STATEMENT_PREFIX: &str = "SET @";

fn editor_session_count(server: &MockMySqlServer) -> usize {
    let editor_connections: std::collections::HashSet<u32> = server
        .recorded_queries()
        .iter()
        .filter(|query| query.sql.starts_with(EDITOR_STATEMENT_PREFIX))
        .map(|query| query.connection_id)
        .collect();
    editor_connections.len()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn query_editor_windows_share_one_session_per_connection() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);
    let conn_id = session_id.as_str();
    let connections_before = server.connection_count();

    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: EDITOR_TAB,
            sql: "SET @region_id = 22",
        },
    );
    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: "tab-2",
            sql: "SET @other = @region_id",
        },
    );
    let multi: MultiQueryResultDto = invoke_payload_command(
        &webview,
        "execute_multi_query",
        json!({
            "connectionId": conn_id,
            "tabId": "tab-3",
            "statements": ["SET @a = 1", "SET @b = @a"],
            "rowLimit": DEFAULT_ROW_LIMIT,
        }),
    )
    .expect("execute_multi_query IPC should succeed");

    assert!(multi.results.iter().all(|item| item.error.is_none()));
    assert_eq!(server.connection_count(), connections_before + 1);
    assert_eq!(editor_session_count(&server), 1);
    let queries = server.text_queries();
    for sql in [
        "SET @region_id = 22",
        "SET @other = @region_id",
        "SET @a = 1",
        "SET @b = @a",
    ] {
        assert!(
            queries.iter().any(|query| query == sql),
            "{sql} should use the text protocol"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn query_editor_concurrent_runs_queue_on_the_shared_session() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);
    let conn_id = session_id.as_str();
    let connections_before = server.connection_count();

    run_set_concurrently_on_tabs(&webview, conn_id, &[EDITOR_TAB, "tab-2", "tab-3"]);

    assert_eq!(server.connection_count(), connections_before + 1);
    assert_eq!(editor_session_count(&server), 1);
}

fn run_set_concurrently_on_tabs(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    connection_id: &str,
    tab_ids: &[&str],
) {
    std::thread::scope(|scope| {
        for tab_id in tab_ids {
            let webview = webview.clone();
            let run = SingleRun {
                connection_id,
                tab_id,
                sql: "SET @x = 1",
            };
            scope.spawn(move || run_single(&webview, run));
        }
    });
}

const QUEUE_WAIT_DEADLINE: std::time::Duration = std::time::Duration::from_millis(1500);
const QUEUED_TAB_ID: &str = "tab-2";
const QUEUED_SQL: &str = "SET @x = 1";

fn try_run_single(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    run: SingleRun<'_>,
) -> Result<ExecuteQueryResultDto, serde_json::Value> {
    invoke_payload_command(
        webview,
        "execute_query",
        json!({
            "connectionId": run.connection_id,
            "tabId": run.tab_id,
            "sql": run.sql,
            "rowLimit": DEFAULT_ROW_LIMIT,
        }),
    )
}

fn cancel_run(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    connection_id: &str,
    tab_id: &str,
) -> bool {
    invoke_payload_command(
        webview,
        "cancel_query",
        json!({ "connectionId": connection_id, "tabId": tab_id }),
    )
    .expect("cancel_query IPC should succeed")
}

fn cancel_once_queued(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    connection_id: &str,
    tab_id: &str,
) {
    let cancelled = wait_until_blocking(QUEUE_WAIT_DEADLINE, || {
        cancel_run(webview, connection_id, tab_id)
    });
    assert!(cancelled, "{tab_id} never queued for the editor session");
}

fn server_received(server: &MockMySqlServer, sql: &str) -> bool {
    server.text_queries().iter().any(|query| query == sql)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn cancel_query_cancels_a_run_queued_behind_another_window() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let TestApp { app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);
    let conn_id = session_id.as_str();
    let state = app.state::<AppState>();
    let busy_session = sqllumen_lib::mysql::session::acquire(&state, conn_id)
        .await
        .expect("first window should acquire the session");

    let queued_result = run_queued_then_cancel(&webview, conn_id);
    drop(busy_session);

    let error = queued_result.expect_err("cancelled queued run should fail");
    assert_eq!(error, json!(QUEUED_RUN_CANCELLED_MESSAGE));
    let cancelled_again = cancel_run(&webview, conn_id, QUEUED_TAB_ID);
    assert!(!cancelled_again);
    let queued_sql_reached_server = server_received(&server, QUEUED_SQL);
    assert!(!queued_sql_reached_server);

    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: QUEUED_TAB_ID,
            sql: QUEUED_SQL,
        },
    );
}

fn run_queued_then_cancel(
    webview: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    connection_id: &str,
) -> Result<ExecuteQueryResultDto, serde_json::Value> {
    std::thread::scope(|scope| {
        let queued_run = scope.spawn(|| {
            try_run_single(
                webview,
                SingleRun {
                    connection_id,
                    tab_id: QUEUED_TAB_ID,
                    sql: QUEUED_SQL,
                },
            )
        });
        cancel_once_queued(webview, connection_id, QUEUED_TAB_ID);
        queued_run
            .join()
            .expect("queued run thread should not panic")
    })
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn close_connection_drops_the_editor_session() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let TestApp { app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);
    let conn_id = session_id.as_str();

    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: EDITOR_TAB,
            sql: "SET @x = 1",
        },
    );
    assert!(app.state::<AppState>().editor_sessions.has_session(conn_id));

    let _: () = invoke_tauri_command(
        &webview,
        "close_connection",
        json!({ "connectionId": conn_id }),
    )
    .expect("close_connection IPC should succeed");

    assert!(app.state::<AppState>().editor_sessions.is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn select_database_switches_the_existing_editor_session() {
    set_test_select_database_hook(Some(|_, _| Ok(())));
    let server = MockMySqlServer::start_script(vec![]).await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);
    let conn_id = session_id.as_str();

    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: EDITOR_TAB,
            sql: "SET @x = 1",
        },
    );
    let result: Result<(), _> = invoke_payload_command(
        &webview,
        "select_database",
        json!({ "connectionId": conn_id, "databaseName": "web_content" }),
    );
    set_test_select_database_hook(None);
    result.expect("select_database IPC should succeed");

    let queries = server.text_queries();
    assert!(
        queries
            .iter()
            .any(|query| query.starts_with("USE ") && query.contains("web_content")),
        "session should switch database, got {queries:?}"
    );
    assert_eq!(editor_session_count(&server), 1);
}

fn registry_default_database(app: &tauri::App<tauri::test::MockRuntime>, conn_id: &str) -> String {
    app.state::<AppState>()
        .registry
        .get_connection_params(conn_id)
        .expect("connection should be registered")
        .default_database
        .unwrap_or_default()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn select_database_recovers_when_the_editor_session_died() {
    set_test_select_database_hook(Some(|_, _| Ok(())));
    let server = MockMySqlServer::start_script(vec![]).await;
    let TestApp { app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);
    let conn_id = session_id.as_str();
    let session_index = server.connection_count();

    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: EDITOR_TAB,
            sql: "SET @x = 1",
        },
    );
    server.drop_connection(session_index);

    let result: Result<(), _> = invoke_payload_command(
        &webview,
        "select_database",
        json!({ "connectionId": conn_id, "databaseName": "web_content" }),
    );
    set_test_select_database_hook(None);
    result.expect("select_database should succeed on a dead session");

    assert_eq!(registry_default_database(&app, conn_id), "web_content");
    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: EDITOR_TAB,
            sql: "SET @y = 1",
        },
    );
    assert_eq!(editor_session_count(&server), 2, "session should reconnect");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn select_database_surfaces_server_errors_and_keeps_the_previous_database() {
    set_test_select_database_hook(Some(|_, _| Ok(())));
    let server = MockMySqlServer::start_script(vec![MockQueryStep::error(
        "USE web_content",
        ErrorKind::ER_DBACCESS_DENIED_ERROR,
        b"Access denied",
    )])
    .await;
    let TestApp { app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);
    let conn_id = session_id.as_str();
    let previous_database = registry_default_database(&app, conn_id);

    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: EDITOR_TAB,
            sql: "SET @x = 1",
        },
    );
    let result: Result<(), serde_json::Value> = invoke_payload_command(
        &webview,
        "select_database",
        json!({ "connectionId": conn_id, "databaseName": "web_content" }),
    );
    set_test_select_database_hook(None);
    let error = result.expect_err("server errors should surface");

    assert!(
        error
            .as_str()
            .is_some_and(|message| message.contains("Failed to switch session to 'web_content'")),
        "unexpected error: {error}"
    );
    assert_eq!(registry_default_database(&app, conn_id), previous_database);
    run_single(
        &webview,
        SingleRun {
            connection_id: conn_id,
            tab_id: EDITOR_TAB,
            sql: "SET @y = 1",
        },
    );
    assert_eq!(editor_session_count(&server), 1, "session should be kept");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_multi_query_ipc_streams_nulls_blobs_and_non_utf8_bytes_row_by_row() {
    let sql = "SELECT id, payload, label FROM blobs LIMIT 10";
    let steps = vec![MockQueryStep::with_rows(
        sql,
        vec![
            MockColumnDef::new(
                "id",
                ColumnType::MYSQL_TYPE_LONG,
                ColumnFlags::UNSIGNED_FLAG,
            ),
            MockColumnDef::new(
                "payload",
                ColumnType::MYSQL_TYPE_BLOB,
                ColumnFlags::BINARY_FLAG,
            ),
            MockColumnDef::new(
                "label",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            ),
        ],
        vec![
            vec![
                MockCell::U32(1),
                MockCell::Bytes(b"\x00\x01\xff"),
                MockCell::Bytes(b"plain"),
            ],
            vec![MockCell::U32(2), MockCell::Null, MockCell::Null],
            vec![
                MockCell::U32(3),
                MockCell::Bytes(b""),
                MockCell::Bytes(b"bad\xff\xfeutf8"),
            ],
        ],
    )];

    let (result, _) = execute_multi_query_via_mock(steps, vec![sql], DEFAULT_ROW_LIMIT).await;

    let actual_items: Vec<_> = result
        .results
        .iter()
        .map(|item| {
            (
                item.error.clone(),
                item.total_rows,
                item.first_window.rows.clone(),
            )
        })
        .collect();
    assert_eq!(
        actual_items,
        vec![(
            None,
            3,
            vec![
                vec![json!(1), json!("AAH/"), json!("plain")],
                vec![json!(2), serde_json::Value::Null, serde_json::Value::Null],
                vec![json!(3), json!(""), json!("bad\u{FFFD}\u{FFFD}utf8")],
            ],
        )]
    );
}

#[derive(Debug, PartialEq)]
struct MultiQuerySetSummary<'items> {
    error: Option<String>,
    columns: Vec<&'items str>,
    total_rows: i64,
    rows: Vec<Vec<serde_json::Value>>,
}

fn summarize_multi_query_sets(result: &MultiQueryResultDto) -> Vec<MultiQuerySetSummary<'_>> {
    result
        .results
        .iter()
        .map(|item| MultiQuerySetSummary {
            error: item.error.clone(),
            columns: item
                .columns
                .iter()
                .map(|column| column.name.as_str())
                .collect(),
            total_rows: item.total_rows,
            rows: item.first_window.rows.clone(),
        })
        .collect()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_call_query_ipc_drains_column_less_sets_and_streams_row_set() {
    use crate::common::mock_mysql_server::MockMultiResultStep;

    let sql = "CALL sp_touch_then_list()";
    let server = MockMySqlServer::start_script_with_multi_results(
        vec![],
        vec![MockMultiResultStep {
            query: sql,
            leading_ok_affected: vec![2, 5],
            columns: vec![MockColumnDef::new(
                "name",
                ColumnType::MYSQL_TYPE_VAR_STRING,
                ColumnFlags::empty(),
            )],
            rows: vec![
                vec![MockCell::Bytes(b"Alice")],
                vec![MockCell::Null],
                vec![MockCell::Bytes(b"Bob")],
            ],
        }],
    )
    .await;
    let TestApp { app: _app, webview } = build_query_commands_app();
    let session_id = open_mock_session(&webview, server.port);

    let result: MultiQueryResultDto = invoke_payload_command(
        &webview,
        "execute_call_query",
        json!({
            "connectionId": session_id,
            "tabId": EDITOR_TAB,
            "sql": sql,
            "rowLimit": DEFAULT_ROW_LIMIT,
        }),
    )
    .expect("execute_call_query IPC should succeed");

    assert_eq!(
        summarize_multi_query_sets(&result),
        vec![MultiQuerySetSummary {
            error: None,
            columns: vec!["name"],
            total_rows: 3,
            rows: vec![
                vec![json!("Alice")],
                vec![serde_json::Value::Null],
                vec![json!("Bob")],
            ],
        }],
        "column-less sets must be drained, not returned: {result:?}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn execute_multi_query_ipc_drains_dml_response_before_next_statement() {
    let update_sql = "UPDATE users SET active = 1";
    let select_sql = "SELECT 7 LIMIT 1";
    let steps = vec![
        MockQueryStep::ok_affected(update_sql, 4),
        MockQueryStep::with_rows(
            select_sql,
            vec![MockColumnDef::new(
                "7",
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::empty(),
            )],
            vec![vec![MockCell::I64(7)]],
        ),
    ];

    let (result, _) =
        execute_multi_query_via_mock(steps, vec![update_sql, select_sql], DEFAULT_ROW_LIMIT).await;

    let actual_results: Vec<_> = result
        .results
        .iter()
        .map(|item| {
            (
                item.error.clone(),
                item.affected_rows,
                item.first_window.rows.clone(),
            )
        })
        .collect();
    assert_eq!(
        actual_results,
        vec![(None, 4, Vec::new()), (None, 0, vec![vec![json!(7)]]),]
    );
}
