use crate::common::utc_timestamps::utc_timestamp;
use jiff::{SignedDuration, Timestamp, civil};
use rusqlite::Connection;
use sqllumen_lib::db::migrations::run_log_migrations;
use sqllumen_lib::logging::log_store::{
    LOG_PAGE_SIZE, LogEntry, export_logs_in_range, initialize_log_database, insert_log_entries,
    list_logs, open_log_database, prune_logs,
};
use sqllumen_lib::timestamps::{days_before, log_timestamp};
use tempfile::tempdir;

#[derive(Clone, Copy)]
struct TestLevel {
    name: &'static str,
    num: i64,
}

const INFO_LEVEL: TestLevel = TestLevel {
    name: "INFO",
    num: 30,
};
const WARN_LEVEL: TestLevel = TestLevel {
    name: "WARN",
    num: 40,
};
const ERROR_LEVEL: TestLevel = TestLevel {
    name: "ERROR",
    num: 50,
};
const LEGACY_INFO_LEVEL: TestLevel = TestLevel {
    name: "info",
    num: 4,
};
const RECENT_ROW_COUNT: i64 = 960;
const UNIVERSE_CAP: i64 = 1000;
const SEEDED_LOG_COUNT: i64 = 1040;
const ERROR_EVERY_NTH: i64 = 3;
const FIRST_RECENT_ERROR_INDEX: i64 = 957;
const EXPECTED_FILTERED_TOTAL: i64 = 334;
const LAST_FILTERED_PAGE: i64 = 17;
const AUTO_VACUUM_INCREMENTAL: i64 = 2;

fn log_entry(
    timestamp: Timestamp,
    level: TestLevel,
    message: &str,
) -> sqllumen_lib::logging::log_store::NewLogEntry {
    sqllumen_lib::logging::log_store::NewLogEntry {
        timestamp: log_timestamp(timestamp),
        level: level.name.to_string(),
        level_num: level.num,
        target: "test.target".to_string(),
        message: message.to_string(),
    }
}

fn migrated_log_test_conn() -> Connection {
    let mut conn = Connection::open_in_memory().expect("open in-memory log db");
    run_log_migrations(&mut conn).expect("run log migrations");
    conn
}

fn paged_log_timestamp(now: Timestamp, index: i64) -> Timestamp {
    let is_recent = index < RECENT_ROW_COUNT;
    if is_recent {
        return now - SignedDuration::from_hours(1) + SignedDuration::from_secs(index);
    }
    now - SignedDuration::from_hours(48) - SignedDuration::from_secs(index - RECENT_ROW_COUNT)
}

fn paged_log_level(index: i64) -> TestLevel {
    let is_error = index % ERROR_EVERY_NTH == 0;
    if is_error {
        return ERROR_LEVEL;
    }
    INFO_LEVEL
}

fn paged_log_rows(now: Timestamp) -> Vec<sqllumen_lib::logging::log_store::NewLogEntry> {
    (0..SEEDED_LOG_COUNT)
        .map(|index| {
            log_entry(
                paged_log_timestamp(now, index),
                paged_log_level(index),
                &format!("message-{index}"),
            )
        })
        .collect()
}

fn first_message(page: &sqllumen_lib::logging::log_store::LogPage) -> Option<&str> {
    page.entries.first().map(|entry| entry.message.as_str())
}

fn levels_and_messages(entries: &[LogEntry]) -> Vec<(&str, String)> {
    entries
        .iter()
        .map(|entry| (entry.level.as_str(), entry.message.clone()))
        .collect()
}

#[test]
fn list_logs_pages_newest_first_with_threshold_and_universe_cap() {
    let mut conn = migrated_log_test_conn();
    let now = utc_timestamp(civil::date(2026, 6, 6).at(12, 0, 0, 0));
    let rows = paged_log_rows(now);

    insert_log_entries(&mut conn, &rows).expect("insert log entries");

    let first_page = list_logs(
        &conn,
        &sqllumen_lib::logging::log_store::LogPageQuery {
            page: 1,
            level_num: Some(WARN_LEVEL.num),
            now,
        },
    )
    .expect("list first page");
    assert_eq!(first_page.page, 1);
    assert_eq!(first_page.page_size, LOG_PAGE_SIZE);
    assert_eq!(first_page.total, EXPECTED_FILTERED_TOTAL);
    let expected_first_page: Vec<_> = (0..LOG_PAGE_SIZE)
        .map(|offset| {
            let index = FIRST_RECENT_ERROR_INDEX - offset * ERROR_EVERY_NTH;
            (ERROR_LEVEL.name, format!("message-{index}"))
        })
        .collect();
    assert_eq!(
        levels_and_messages(&first_page.entries),
        expected_first_page
    );

    let last_page = list_logs(
        &conn,
        &sqllumen_lib::logging::log_store::LogPageQuery {
            page: LAST_FILTERED_PAGE,
            level_num: Some(WARN_LEVEL.num),
            now,
        },
    )
    .expect("list last page");
    let error_step = usize::try_from(ERROR_EVERY_NTH).expect("step fits usize");
    let expected_last_page: Vec<_> = (RECENT_ROW_COUNT..UNIVERSE_CAP)
        .step_by(error_step)
        .map(|index| (ERROR_LEVEL.name, format!("message-{index}")))
        .collect();
    assert_eq!(levels_and_messages(&last_page.entries), expected_last_page);

    let unfiltered_page = list_logs(
        &conn,
        &sqllumen_lib::logging::log_store::LogPageQuery {
            page: 1,
            level_num: None,
            now,
        },
    )
    .expect("list unfiltered page");
    assert_eq!(unfiltered_page.total, UNIVERSE_CAP);
    assert_eq!(first_message(&unfiltered_page), Some("message-959"));
}

#[test]
fn a_rejected_row_rolls_back_the_whole_batch_without_removing_saved_logs() {
    const FIRST_IN_BATCH: &str = "earlier in the rejected batch";
    const REJECTED_SAMPLE: &str = "rejected sample";
    let mut conn = migrated_log_test_conn();
    let expected: Vec<LogEntry> =
        serde_json::from_str(include_str!("../fixtures/logging/rollback-rows.json")).unwrap();
    let saved = &expected[0];
    let timestamp = saved.timestamp.parse().unwrap();
    let seed = log_entry(timestamp, INFO_LEVEL, &saved.message);
    insert_log_entries(&mut conn, &[seed]).unwrap();
    conn.execute_batch(include_str!("../fixtures/logging/reject-log-insert.sql"))
        .unwrap();

    let batch = [
        log_entry(timestamp, INFO_LEVEL, FIRST_IN_BATCH),
        log_entry(timestamp, ERROR_LEVEL, REJECTED_SAMPLE),
    ];
    let error = insert_log_entries(&mut conn, &batch).unwrap_err();

    assert_eq!(
        error.sqlite_error_code(),
        Some(rusqlite::ErrorCode::ConstraintViolation)
    );
    let remaining = export_logs_in_range(&conn, &saved.timestamp, &saved.timestamp).unwrap();
    assert_eq!(remaining, expected);
}

#[test]
fn export_logs_returns_oldest_first_in_requested_range() {
    let mut conn = migrated_log_test_conn();
    let now = utc_timestamp(civil::date(2026, 6, 6).at(12, 0, 0, 0));
    let rows = vec![
        log_entry(days_before(now, 2), INFO_LEVEL, "older"),
        log_entry(days_before(now, 1), WARN_LEVEL, "middle"),
        log_entry(now, ERROR_LEVEL, "newer"),
    ];
    insert_log_entries(&mut conn, &rows).expect("insert log entries");

    let exported: Vec<LogEntry> = export_logs_in_range(
        &conn,
        &log_timestamp(days_before(now, 2)),
        &log_timestamp(now - SignedDuration::from_hours(1)),
    )
    .expect("export log range");

    let messages: Vec<_> = exported
        .iter()
        .map(|entry| entry.message.as_str())
        .collect();
    assert_eq!(messages, vec!["older", "middle"]);
}

#[test]
fn prune_logs_removes_rows_older_than_seven_days() {
    let mut conn = migrated_log_test_conn();
    let now = utc_timestamp(civil::date(2026, 6, 6).at(12, 0, 0, 0));
    let rows = vec![
        log_entry(days_before(now, 8), INFO_LEVEL, "stale"),
        log_entry(days_before(now, 7), INFO_LEVEL, "edge"),
        log_entry(days_before(now, 1), INFO_LEVEL, "fresh"),
    ];
    insert_log_entries(&mut conn, &rows).expect("insert log entries");

    let deleted = prune_logs(&conn, now).expect("prune log entries");
    assert_eq!(deleted, 1);

    let remaining = export_logs_in_range(
        &conn,
        &log_timestamp(days_before(now, 10)),
        &log_timestamp(now),
    )
    .expect("read remaining rows");
    let messages: Vec<_> = remaining
        .iter()
        .map(|entry| entry.message.as_str())
        .collect();
    assert_eq!(messages, vec!["edge", "fresh"]);
}

#[test]
fn open_log_database_errors_when_parent_directory_cannot_be_created() {
    let dir = tempdir().expect("create tempdir");
    let file_in_place_of_directory = dir.path().join("not-a-directory");
    std::fs::write(&file_in_place_of_directory, b"x").expect("write blocking file");

    let db_path = file_in_place_of_directory.join("nested").join("logs.db");
    let result = open_log_database(&db_path);

    assert!(
        result.is_err(),
        "expected open_log_database to fail when the parent cannot be created"
    );
}

#[test]
fn initialize_log_database_yields_incremental_mode_with_schema() {
    let dir = tempdir().expect("create tempdir");
    let db_path = dir.path().join("sqllumen-logs.db");

    let conn = initialize_log_database(&db_path).expect("initialize log database");

    let mode: i64 = conn
        .query_row("PRAGMA auto_vacuum;", [], |row| row.get(0))
        .expect("query auto_vacuum");
    assert_eq!(
        mode, AUTO_VACUUM_INCREMENTAL,
        "expected logs database in incremental auto-vacuum mode"
    );

    for table in &["log_entries", "_vacuum_state", "refinery_schema_history"] {
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                [table],
                |row| row.get(0),
            )
            .expect("query sqlite_master");
        assert_eq!(count, 1, "table '{table}' should exist");
    }

    let seeded: String = conn
        .query_row(
            "SELECT value FROM _vacuum_state WHERE key='last_vacuum_at'",
            [],
            |row| row.get(0),
        )
        .expect("query seeded vacuum state");
    assert_eq!(seeded, "0");
}

#[test]
fn initialize_log_database_preserves_rows_of_a_pre_migration_logs_database() {
    let dir = tempdir().expect("create tempdir");
    let db_path = dir.path().join("sqllumen-logs.db");

    {
        let mut conn = Connection::open(&db_path).expect("open pre-existing log db");
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS log_entries (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                level TEXT NOT NULL,
                level_num INTEGER NOT NULL,
                target TEXT NOT NULL,
                message TEXT NOT NULL
            );",
        )
        .expect("create pre-existing schema");
        let now = utc_timestamp(civil::date(2026, 6, 6).at(12, 0, 0, 0));
        insert_log_entries(
            &mut conn,
            &[log_entry(now, LEGACY_INFO_LEVEL, "pre-existing")],
        )
        .expect("insert pre-existing row");
    }

    let conn = initialize_log_database(&db_path).expect("initialize existing log database");

    let mode: i64 = conn
        .query_row("PRAGMA auto_vacuum;", [], |row| row.get(0))
        .expect("query auto_vacuum");
    assert_eq!(
        mode, AUTO_VACUUM_INCREMENTAL,
        "expected incremental mode after conversion"
    );

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM log_entries", [], |row| row.get(0))
        .expect("count log entries");
    assert_eq!(count, 1, "pre-existing rows must survive conversion");

    let message: String = conn
        .query_row("SELECT message FROM log_entries", [], |row| row.get(0))
        .expect("read message");
    assert_eq!(message, "pre-existing");
}

#[test]
fn prune_logs_compares_existing_millisecond_rows_with_the_new_cutoff() {
    let mut conn = migrated_log_test_conn();
    let now = utc_timestamp(civil::date(2026, 6, 6).at(12, 0, 0, 0));
    let legacy_row =
        |timestamp: &str, message: &str| sqllumen_lib::logging::log_store::NewLogEntry {
            timestamp: timestamp.to_string(),
            level: INFO_LEVEL.name.to_string(),
            level_num: INFO_LEVEL.num,
            target: "test.target".to_string(),
            message: message.to_string(),
        };
    let rows = vec![
        legacy_row("2026-05-30T11:59:59.999Z", "legacy just expired"),
        legacy_row("2026-05-30T12:00:00.000Z", "legacy at cutoff"),
        log_entry(days_before(now, 8), INFO_LEVEL, "new expired"),
        log_entry(days_before(now, 6), INFO_LEVEL, "new fresh"),
    ];
    insert_log_entries(&mut conn, &rows).expect("insert log entries");

    let deleted = prune_logs(&conn, now).expect("prune log entries");

    assert_eq!(deleted, 2);
    let remaining = export_logs_in_range(
        &conn,
        &log_timestamp(days_before(now, 10)),
        &log_timestamp(now),
    )
    .expect("read remaining rows");
    let messages: Vec<_> = remaining
        .iter()
        .map(|entry| entry.message.as_str())
        .collect();
    assert_eq!(messages, vec!["legacy at cutoff", "new fresh"]);
}
