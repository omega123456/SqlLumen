use refinery::Target;
use sqllumen_lib::db::migrations::run_migrations;

use crate::common::{history_count, seed_legacy_migrations, table_exists, unmigrated_test_conn};

mod embedded_main {
    use refinery::embed_migrations;
    embed_migrations!("migrations/main");
}

mod cutover_failure;
mod read_timeout;

const LATEST_MAIN_MIGRATION: i32 = 20;
const MAIN_MIGRATION_COUNT: i64 = 20;
const STRUCTURED_MEMORY_MIGRATION: i32 = 19;

#[test]
fn test_run_migrations_creates_refinery_history_table() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("should run migrations without error");

    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='refinery_schema_history'",
            [],
            |row| row.get(0),
        )
        .expect("should query sqlite_master");

    assert_eq!(count, 1);
    assert!(
        !table_exists(&conn, "_migrations"),
        "no legacy _migrations table on a fresh install"
    );
}

#[test]
fn test_run_migrations_records_initial_migration() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("should run migrations");

    let name: String = conn
        .query_row(
            "SELECT name FROM refinery_schema_history WHERE version = 1",
            [],
            |row| row.get(0),
        )
        .expect("should find version 1 in refinery_schema_history");

    // refinery's name() is the part after `V1__`, so `V1__initial.sql` => "initial".
    assert_eq!(name, "initial");
}

#[test]
fn test_run_migrations_creates_settings_table() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("should run migrations");

    assert!(table_exists(&conn, "settings"));
}

#[test]
fn test_run_migrations_creates_connections_table() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("should run migrations");

    assert!(table_exists(&conn, "connections"));
}

#[test]
fn test_run_migrations_creates_connection_groups_table() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("should run migrations");

    assert!(table_exists(&conn, "connection_groups"));
}

#[test]
fn test_run_migrations_applies_v14_vacuum_state() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("should run migrations");

    let name: String = conn
        .query_row(
            "SELECT name FROM refinery_schema_history WHERE version = 14",
            [],
            |row| row.get(0),
        )
        .expect("should find version 14 in refinery_schema_history");
    assert_eq!(name, "vacuum_state");

    assert!(
        table_exists(&conn, "_vacuum_state"),
        "_vacuum_state table should exist"
    );

    let seeded: String = conn
        .query_row(
            "SELECT value FROM _vacuum_state WHERE key='last_vacuum_at'",
            [],
            |row| row.get(0),
        )
        .expect("should find seeded last_vacuum_at row");
    assert_eq!(seeded, "0");
}

fn ssl_mode_of(conn: &rusqlite::Connection, id: &str) -> String {
    conn.query_row(
        "SELECT ssl_mode FROM connections WHERE id = ?1",
        [id],
        |row| row.get(0),
    )
    .expect("connection row")
}

#[test]
fn test_v15_maps_ssl_enabled_to_ssl_mode() {
    let mut conn = unmigrated_test_conn();
    embedded_main::migrations::runner()
        .set_target(Target::Version(14))
        .run(&mut conn)
        .expect("run to V14");
    conn.execute_batch(
        "INSERT INTO connections (id, name, ssl_enabled, ssl_ca_path, created_at, updated_at) VALUES
            ('off', 'Off', 0, '/certs/ca.pem', '0', '0'),
            ('on-with-ca', 'With CA', 1, '/certs/ca.pem', '0', '0'),
            ('on-blank-ca', 'Blank CA', 1, '   ', '0', '0'),
            ('on-no-ca', 'No CA', 1, NULL, '0', '0');",
    )
    .expect("seed V14 connections");

    run_migrations(&mut conn).expect("V15 should apply");

    assert_eq!(ssl_mode_of(&conn, "off"), "disabled");
    assert_eq!(ssl_mode_of(&conn, "on-with-ca"), "verify_ca");
    assert_eq!(ssl_mode_of(&conn, "on-blank-ca"), "required");
    assert_eq!(ssl_mode_of(&conn, "on-no-ca"), "required");
    let connected_rows: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM connections WHERE last_connected_at IS NOT NULL",
            [],
            |row| row.get(0),
        )
        .expect("count connected rows");
    assert_eq!(connected_rows, 0);
    let ssl_enabled_columns: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pragma_table_info('connections') WHERE name = 'ssl_enabled'",
            [],
            |row| row.get(0),
        )
        .expect("table info");
    assert_eq!(ssl_enabled_columns, 0);
}

#[test]
fn test_v17_maps_enable_reasoning_and_deletes_obsolete_ai_settings() {
    let mut conn = unmigrated_test_conn();
    embedded_main::migrations::runner()
        .set_target(Target::Version(16))
        .run(&mut conn)
        .expect("run to V16");
    conn.execute_batch(
        "INSERT INTO settings (key, value) VALUES
            ('ai.enableReasoning', '\"false\"'),
            ('ai.maxTokens', '\"4096\"'),
            ('ai.preferResponsesApi', '\"true\"'),
            ('ai.retrieval.rerankEnabled', '\"true\"'),
            ('ai.retrieval.feedbackBoost', '\"0.15\"'),
            ('ai.temperature', '\"0.4\"');",
    )
    .expect("seed V16 settings");

    run_migrations(&mut conn).expect("V17 should apply");

    let all = sqllumen_lib::db::settings::get_all_settings(&conn).expect("read settings");
    assert_eq!(
        all.get("ai.reasoningLevel").map(String::as_str),
        Some("none")
    );
    assert_eq!(all.get("ai.temperature").map(String::as_str), Some("0.4"));
    for deleted in [
        "ai.enableReasoning",
        "ai.maxTokens",
        "ai.preferResponsesApi",
        "ai.retrieval.rerankEnabled",
        "ai.retrieval.feedbackBoost",
    ] {
        assert!(!all.contains_key(deleted), "{deleted} should be deleted");
    }

    let mut conn_on = unmigrated_test_conn();
    embedded_main::migrations::runner()
        .set_target(Target::Version(16))
        .run(&mut conn_on)
        .expect("run to V16");
    sqllumen_lib::db::settings::set_setting(&conn_on, "ai.enableReasoning", "true")
        .expect("seed enableReasoning=true");
    run_migrations(&mut conn_on).expect("V17 should apply");
    assert_eq!(
        sqllumen_lib::db::settings::get_setting(&conn_on, "ai.reasoningLevel").expect("read"),
        Some("medium".to_string())
    );
}

#[derive(Debug, PartialEq, Eq)]
struct MigratedMemoryRow {
    scope: String,
    group_id: Option<String>,
    connection_id: Option<String>,
    memory_type: String,
    summary: String,
    source: String,
    created_at: i64,
    updated_at: i64,
}

fn load_migrated_memories(conn: &rusqlite::Connection) -> Vec<MigratedMemoryRow> {
    let mut stmt = conn
        .prepare(
            "SELECT scope, group_id, connection_id, memory_type, summary, source, created_at, updated_at
             FROM ai_memories ORDER BY created_at ASC",
        )
        .expect("prepare ai_memories query");
    stmt.query_map([], |row| {
        Ok(MigratedMemoryRow {
            scope: row.get(0)?,
            group_id: row.get(1)?,
            connection_id: row.get(2)?,
            memory_type: row.get(3)?,
            summary: row.get(4)?,
            source: row.get(5)?,
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
        })
    })
    .expect("query ai_memories")
    .collect::<Result<Vec<_>, _>>()
    .expect("collect rows")
}

#[test]
fn test_v19_unifies_memories_derives_summaries_and_drops_legacy_tables() {
    let mut conn = unmigrated_test_conn();
    embedded_main::migrations::runner()
        .set_target(Target::Version(18))
        .run(&mut conn)
        .expect("run to V18");
    conn.execute_batch(
        "INSERT INTO connection_groups (id, name, created_at) VALUES ('grp-1', 'Core', '0');
         INSERT INTO connections (id, name, group_id, created_at, updated_at)
             VALUES ('conn-1', 'Prod', 'grp-1', '0', '0');
         INSERT INTO global_memories (content, source, created_at)
             VALUES ('Prefer CTEs over nested subqueries', 'manual', 100);
         INSERT INTO group_memories (group_id, content, source, created_at)
             VALUES
                ('grp-1', 'Line one summary\nLine two details', 'assistant', 200),
                ('missing-group', 'Orphan group row', 'manual', 201);
         INSERT INTO connection_memories (connection_id, content, source, created_at)
             VALUES
                ('conn-1', 'Orders exclude cancelled rows', 'unknown_legacy', 300),
                ('missing-conn', 'Orphan conn row', 'manual', 301);",
    )
    .expect("seed V18 legacy memory tables");

    assert_eq!(
        run_migrations(&mut conn).expect("V19 and later migrations should apply"),
        (STRUCTURED_MEMORY_MIGRATION..=LATEST_MAIN_MIGRATION).collect::<Vec<_>>()
    );
    assert!(table_exists(&conn, "ai_memories"));
    assert!(!table_exists(&conn, "global_memories"));
    assert!(!table_exists(&conn, "group_memories"));
    assert!(!table_exists(&conn, "connection_memories"));

    let rows = load_migrated_memories(&conn);
    assert_eq!(rows.len(), 3, "orphan rows must be excluded during V19");
    assert_eq!(rows[0].scope, "global");
    assert_eq!(rows[0].summary, "Prefer CTEs over nested subqueries");
    assert_eq!(rows[1].scope, "group");
    assert_eq!(rows[1].group_id.as_deref(), Some("grp-1"));
    assert_eq!(rows[1].summary, "Line one summary");
    assert_eq!(rows[1].source, "assistant");
    assert_eq!(rows[2].scope, "connection");
    assert_eq!(rows[2].connection_id.as_deref(), Some("conn-1"));
    assert_eq!(rows[2].source, "manual");
    assert_eq!(rows[2].updated_at, 300);
}

#[test]
fn test_run_migrations_is_idempotent() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("first run should succeed");
    let second = run_migrations(&mut conn).expect("second run should also succeed (idempotent)");

    assert!(
        second.is_empty(),
        "second run applies nothing on an up-to-date DB"
    );
    assert_eq!(history_count(&conn), MAIN_MIGRATION_COUNT);
}

#[test]
fn test_cutover_fresh_install_applies_every_migration() {
    let mut conn = unmigrated_test_conn();
    let applied = run_migrations(&mut conn).expect("fresh install should run all migrations");

    assert_eq!(applied, (1..=LATEST_MAIN_MIGRATION).collect::<Vec<i32>>());
    assert_eq!(history_count(&conn), MAIN_MIGRATION_COUNT);
    assert!(!table_exists(&conn, "_migrations"));
}

#[test]
fn test_cutover_partial_legacy_upgrade_fakes_1_to_12_and_applies_the_rest() {
    let mut conn = unmigrated_test_conn();

    embedded_main::migrations::runner()
        .set_target(Target::Version(12))
        .run(&mut conn)
        .expect("run to V12");
    assert_eq!(history_count(&conn), 12);

    conn.execute_batch("DROP TABLE refinery_schema_history;")
        .expect("drop refinery history");
    seed_legacy_migrations(
        &conn,
        &[
            "001_initial",
            "002_connection_timeouts",
            "003_history_favorites",
            "004_fix_history_favorites_schema",
            "005_schema_index",
            "006_schema_index_signatures",
            "007_schema_index_content_redesign",
            "008_schema_index_segment_df",
            "009_ai_memory",
            "010_schema_cache",
            "011_ai_memory_multi_level",
            "012_session_snapshots",
        ],
    );

    conn.execute(
        "INSERT INTO connection_groups (id, name, created_at) VALUES (?1, ?2, '0')",
        rusqlite::params!["sentinel-id", "sentinel-group"],
    )
    .expect("seed sentinel row");

    let applied = run_migrations(&mut conn).expect("legacy upgrade should succeed");

    assert_eq!(
        applied,
        (13..=LATEST_MAIN_MIGRATION).collect::<Vec<i32>>(),
        "only 13 onwards applied for real"
    );
    assert_eq!(
        history_count(&conn),
        MAIN_MIGRATION_COUNT,
        "history fully populated"
    );
    assert!(!table_exists(&conn, "_migrations"), "legacy table dropped");

    let sentinel: String = conn
        .query_row(
            "SELECT name FROM connection_groups WHERE id = 'sentinel-id'",
            [],
            |row| row.get(0),
        )
        .expect("sentinel row should survive (1..12 not re-executed)");
    assert_eq!(sentinel, "sentinel-group");
}

#[test]
fn test_cutover_fully_current_legacy_fakes_all_and_applies_only_post_legacy() {
    let mut conn = unmigrated_test_conn();

    embedded_main::migrations::runner()
        .set_target(Target::Version(14))
        .run(&mut conn)
        .expect("run to V14");
    conn.execute_batch("DROP TABLE refinery_schema_history;")
        .expect("drop refinery history");
    seed_legacy_migrations(
        &conn,
        &[
            "001_initial",
            "002_connection_timeouts",
            "003_history_favorites",
            "004_fix_history_favorites_schema",
            "005_schema_index",
            "006_schema_index_signatures",
            "007_schema_index_content_redesign",
            "008_schema_index_segment_df",
            "009_ai_memory",
            "010_schema_cache",
            "011_ai_memory_multi_level",
            "012_session_snapshots",
            "013_connection_cascade_cleanup",
            "014_vacuum_state",
        ],
    );

    let applied = run_migrations(&mut conn).expect("fully-current legacy should succeed");

    assert_eq!(
        applied,
        (15..=LATEST_MAIN_MIGRATION).collect::<Vec<i32>>(),
        "only the post-legacy migrations applied"
    );
    assert_eq!(history_count(&conn), MAIN_MIGRATION_COUNT);
    assert!(!table_exists(&conn, "_migrations"));
}

#[test]
fn test_cutover_already_on_refinery_drops_stray_legacy() {
    let mut conn = unmigrated_test_conn();
    run_migrations(&mut conn).expect("initial run");

    seed_legacy_migrations(&conn, &["001_initial"]);

    let applied = run_migrations(&mut conn).expect("should succeed and drop the stray");

    assert!(applied.is_empty());
    assert_eq!(history_count(&conn), MAIN_MIGRATION_COUNT);
    assert!(!table_exists(&conn, "_migrations"), "stray dropped");
}

#[test]
fn test_cutover_empty_legacy_runs_all() {
    let mut conn = unmigrated_test_conn();

    conn.execute_batch(
        "CREATE TABLE _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);",
    )
    .expect("create empty legacy table");
    conn.execute(
        "INSERT INTO _migrations (name, applied_at) VALUES ('garbage', '0')",
        [],
    )
    .expect("insert garbage row");

    let applied = run_migrations(&mut conn).expect("empty/garbage legacy should run all");

    assert_eq!(applied, (1..=LATEST_MAIN_MIGRATION).collect::<Vec<i32>>());
    assert_eq!(history_count(&conn), MAIN_MIGRATION_COUNT);
    assert!(!table_exists(&conn, "_migrations"));
}

#[test]
fn test_cutover_corrupt_legacy_returns_error() {
    let mut conn = unmigrated_test_conn();

    conn.execute_batch("CREATE TABLE _migrations (bad INTEGER);")
        .expect("create corrupt legacy table");

    let err = run_migrations(&mut conn).expect_err("corrupt legacy table should error");
    assert!(
        err.contains("main migration error"),
        "error carries DB/operation context, got: {err}"
    );
}
