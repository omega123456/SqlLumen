use opensrv_mysql::ErrorKind;
#[cfg(not(coverage))]
use sqllumen_lib::commands::sql_dump::DumpObjectType;
use sqllumen_lib::commands::sql_dump::list_exportable_objects_impl;

use crate::common;
#[cfg(not(coverage))]
use crate::common::log_capture::LogCaptureGuard;
#[cfg(not(coverage))]
use crate::common::mock_mysql_server::MockCell;
use crate::common::mock_mysql_server::{MockMySqlServer, MockQueryStep};
#[cfg(not(coverage))]
use crate::common::mock_session::{integer_column, text_column};
use crate::common::mock_session::{mock_pool, register_mock_pool};

const EXPORTABLE_OBJECTS_QUERY: &str = "SELECT s.SCHEMA_NAME, t.TABLE_NAME, t.TABLE_TYPE, t.TABLE_ROWS FROM information_schema.SCHEMATA s LEFT JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = s.SCHEMA_NAME WHERE s.SCHEMA_NAME NOT IN ('information_schema', 'performance_schema', 'mysql', 'sys') ORDER BY s.SCHEMA_NAME, t.TABLE_NAME";

#[cfg(not(coverage))]
fn exportable_row(schema: &'static [u8], table: MockCell, table_type: MockCell) -> Vec<MockCell> {
    vec![MockCell::Bytes(schema), table, table_type, MockCell::I64(7)]
}

#[cfg(not(coverage))]
fn exportable_objects_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        EXPORTABLE_OBJECTS_QUERY,
        vec![
            text_column("SCHEMA_NAME"),
            text_column("TABLE_NAME"),
            text_column("TABLE_TYPE"),
            integer_column("TABLE_ROWS"),
        ],
        vec![
            exportable_row(
                b"app",
                MockCell::Bytes(b"orders"),
                MockCell::Bytes(b"BASE TABLE"),
            ),
            exportable_row(
                b"app",
                MockCell::Bytes(b"order_totals"),
                MockCell::Bytes(b"VIEW"),
            ),
            exportable_row(b"empty_db", MockCell::Null, MockCell::Null),
        ],
    )
}

#[cfg(not(coverage))]
fn is_database_listing_query(query: &str) -> bool {
    query.contains("SCHEMA") || query.starts_with("SHOW")
}

#[cfg(not(coverage))]
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn listing_groups_tables_and_views_by_database() {
    let server = MockMySqlServer::start_script(vec![exportable_objects_step()]).await;
    let state = common::test_app_state();
    register_mock_pool(&state, "conn-dump", mock_pool(server.port));
    let logs = LogCaptureGuard::start();

    let databases = list_exportable_objects_impl(&state, "conn-dump")
        .await
        .expect("listing should succeed");

    let issued_queries = server.text_queries();
    let listing_queries: Vec<&String> = issued_queries
        .iter()
        .filter(|query| is_database_listing_query(query))
        .collect();
    assert_eq!(listing_queries, vec![EXPORTABLE_OBJECTS_QUERY]);
    assert!(
        logs.contents().contains(EXPORTABLE_OBJECTS_QUERY),
        "the listing query goes through the logged_query helpers"
    );
    assert_eq!(
        databases
            .iter()
            .map(|database| database.name.as_str())
            .collect::<Vec<_>>(),
        vec!["app", "empty_db"]
    );
    assert_eq!(
        databases[0]
            .tables
            .iter()
            .map(|table| table.name.as_str())
            .collect::<Vec<_>>(),
        vec!["orders", "order_totals"]
    );
    assert_eq!(databases[0].tables[0].object_type, DumpObjectType::Table);
    assert_eq!(databases[0].tables[0].estimated_rows, 7);
    assert_eq!(databases[0].tables[1].object_type, DumpObjectType::View);
    assert_eq!(databases[1].name, "empty_db");
    assert!(databases[1].tables.is_empty());
}

#[tokio::test]
async fn listing_rejects_an_unknown_connection() {
    let state = common::test_app_state();
    let error = list_exportable_objects_impl(&state, "missing")
        .await
        .expect_err("unknown connection");
    assert!(error.contains("not found in registry"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn listing_surfaces_query_failures() {
    let failing_listing =
        MockQueryStep::error(EXPORTABLE_OBJECTS_QUERY, ErrorKind::ER_WRONG_VALUE, b"boom");
    let server = MockMySqlServer::start_script(vec![failing_listing]).await;
    let state = common::test_app_state();
    register_mock_pool(&state, "conn-dump", mock_pool(server.port));

    let error = list_exportable_objects_impl(&state, "conn-dump")
        .await
        .expect_err("failing listing query");
    assert!(error.contains("Failed to list exportable objects"));
}
