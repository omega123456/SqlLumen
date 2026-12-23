use crate::common::{seed_legacy_migrations, table_exists, unmigrated_test_conn};
use rusqlite::Connection;
use serde::Deserialize;
use sqllumen_lib::db::migrations::run_migrations;

const QUERY_ONLY: &str = "PRAGMA query_only = ON";
const LEGACY_NAMES: &str = "SELECT name FROM _migrations ORDER BY name";
const REFINERY_HISTORY: &str = "refinery_schema_history";
const EXPECTED: &str = include_str!("../../fixtures/migrations/cutover-failure.json");

#[derive(Deserialize)]
struct ExpectedCutoverFailure {
    legacy_names: Vec<String>,
    error_context: String,
}

fn legacy_names(conn: &Connection) -> Vec<String> {
    let mut query = conn
        .prepare(LEGACY_NAMES)
        .expect("legacy history remains readable");
    query
        .query_map([], |row| row.get(0))
        .expect("read legacy rows")
        .collect::<rusqlite::Result<_>>()
        .expect("decode legacy migration names")
}

#[test]
fn a_failed_cutover_leaves_legacy_history_in_place() {
    let expected: ExpectedCutoverFailure = serde_json::from_str(EXPECTED).unwrap();
    let mut conn = unmigrated_test_conn();
    let names: Vec<_> = expected.legacy_names.iter().map(String::as_str).collect();
    seed_legacy_migrations(&conn, &names);
    conn.execute_batch(QUERY_ONLY)
        .expect("make the database read-only");

    let result = run_migrations(&mut conn).expect_err("SQLite cannot seed the new history");

    let (context, _) = result
        .split_once(": ")
        .expect("migration error carries context");
    assert_eq!(context, expected.error_context);
    assert_eq!(legacy_names(&conn), expected.legacy_names);
    assert!(!table_exists(&conn, REFINERY_HISTORY));
}
