//! nextest runs each test in its own process, so each test may install the global tracing subscriber once.

use crate::common;
use crate::common::log_capture::LogCaptureGuard;
use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until_blocking};
use rusqlite::Connection;
use serde::Deserialize;
use sqllumen_lib::logging::log_store::open_log_database;
use sqllumen_lib::logging::sqlite_layer::{SQLITE_LAYER_TARGET, SqliteLogging, init_sqlite_layer};
use std::path::PathBuf;
use tempfile::TempDir;
use tracing_subscriber::layer::SubscriberExt;

const RUST_LOG_DIRECTIVES: &str = "warn";

fn initialized_log_db_path(dir: &TempDir) -> PathBuf {
    let log_db_path = dir.path().join("sqllumen-logs.db");
    sqllumen_lib::logging::log_store::initialize_log_database(&log_db_path)
        .expect("initialize log db");
    log_db_path
}

#[test]
fn init_logging_and_reload_helpers() {
    let dir = tempfile::tempdir().expect("tempdir");
    let log_db_path = initialized_log_db_path(&dir);
    let init = sqllumen_lib::logging::init_logging(&log_db_path, None).expect("init logging");
    let filter_reload = init
        .settings_filter_reload
        .expect("settings drive the filter when RUST_LOG is unset");

    tracing::info!(target: "sqllumen_lib::logging", "logging init integration test event");

    assert!(
        log_db_path.exists(),
        "expected sqlite log database to be created"
    );

    let log_conn =
        sqllumen_lib::logging::log_store::open_log_database(&log_db_path).expect("open log db");
    for _ in 0..20 {
        let count: i64 = log_conn
            .query_row("SELECT COUNT(*) FROM log_entries", [], |row| row.get(0))
            .expect("count log entries");
        if count > 0 {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let count: i64 = log_conn
        .query_row("SELECT COUNT(*) FROM log_entries", [], |row| row.get(0))
        .expect("count log entries");
    assert!(
        count > 0,
        "expected emitted log event to reach sqlite log store"
    );

    let conn = common::migrated_test_db_without_foreign_keys();
    sqllumen_lib::db::settings::set_setting(
        &conn,
        sqllumen_lib::logging::LOG_LEVEL_SETTING_KEY,
        "warn",
    )
    .expect("set log.level");
    sqllumen_lib::logging::apply_log_level_from_settings(&conn, &filter_reload);

    sqllumen_lib::logging::reload_log_level_from_setting_value(Some(&filter_reload), "error");
    sqllumen_lib::logging::reload_log_level_from_setting_value(None, "trace");
    sqllumen_lib::logging::reload_log_level_from_setting_value(Some(&filter_reload), "bogus");

    let second = sqllumen_lib::logging::init_logging(&log_db_path, None);
    let err = match second {
        Err(error) => error,
        Ok(_) => panic!("second init should fail"),
    };
    assert!(
        err.contains("subscriber") || err.contains("already"),
        "unexpected err: {err}"
    );
}

#[test]
fn init_logging_with_rust_log_keeps_the_filter_away_from_settings() {
    let dir = tempfile::tempdir().expect("tempdir");
    let log_db_path = initialized_log_db_path(&dir);
    let init = sqllumen_lib::logging::init_logging(&log_db_path, Some(RUST_LOG_DIRECTIVES))
        .expect("init logging");

    assert!(init.settings_filter_reload.is_none());
}

const EVENT_TARGET: &str = "test.sqlite_log_writer";
const REJECTED_SAMPLE: &str = "rejected sample";
const RECOVERY_MESSAGE: &str = "saved after the rejected insert";

#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct PersistedEvent {
    id: i64,
    level: String,
    level_num: i64,
    target: String,
    message: String,
}

fn persisted_events(conn: &Connection) -> Vec<PersistedEvent> {
    let mut statement = conn
        .prepare("SELECT id, level, level_num, target, message FROM log_entries ORDER BY id")
        .unwrap();
    let rows = statement
        .query_map([], |row| {
            Ok(PersistedEvent {
                id: row.get(0)?,
                level: row.get(1)?,
                level_num: row.get(2)?,
                target: row.get(3)?,
                message: row.get(4)?,
            })
        })
        .unwrap();
    rows.collect::<rusqlite::Result<_>>().unwrap()
}

fn assert_persisted_events(conn: &Connection, expected: &str) {
    let expected: Vec<PersistedEvent> = serde_json::from_str(expected).unwrap();
    let ready = wait_until_blocking(BACKGROUND_WORK_DEADLINE, || {
        persisted_events(conn) == expected
    });
    if !ready {
        assert_eq!(persisted_events(conn), expected);
    }
}

fn emit_mixed_events() {
    const RETRY_ATTEMPT: i64 = -2;
    const ROWS_READ: u64 = 12;
    const READ_PHASE: &str = "read";
    const WRITE_PHASE: &str = "write";
    const EXPLICIT_MESSAGE: &str = "Read finished";
    const WARN_MESSAGE: &str = "Batch needs attention";
    const ERROR_MESSAGE: &str = "Batch stopped";
    const WRITER_MESSAGE: &str = "Internal writer diagnostic";
    tracing::warn!(target: SQLITE_LAYER_TARGET, "{WRITER_MESSAGE}");
    tracing::trace!(target: EVENT_TARGET, summary = tracing::field::Empty);
    tracing::debug!(
        target: EVENT_TARGET,
        status = ?tracing::Level::WARN,
        cached = true,
        attempt = RETRY_ATTEMPT,
        rows = ROWS_READ,
        phase = READ_PHASE
    );
    tracing::info!(target: EVENT_TARGET, message = EXPLICIT_MESSAGE);
    tracing::warn!(target: EVENT_TARGET, phase = WRITE_PHASE, "{WARN_MESSAGE}");
    tracing::error!(target: EVENT_TARGET, "{ERROR_MESSAGE}");
}

#[test]
fn sqlite_writer_flushes_pending_events_and_excludes_its_own_target() {
    let dir = tempfile::tempdir().unwrap();
    let path = initialized_log_db_path(&dir);
    let conn = open_log_database(&path).unwrap();
    let SqliteLogging {
        layer,
        guard: _writer,
    } = init_sqlite_layer(&path).unwrap();
    let subscriber = tracing_subscriber::registry().with(layer);

    tracing::subscriber::with_default(subscriber, emit_mixed_events);

    assert_persisted_events(&conn, include_str!("../fixtures/logging/mixed-events.json"));
}

#[test]
fn sqlite_writer_accepts_new_events_after_sqlite_rejects_a_batch() {
    let dir = tempfile::tempdir().unwrap();
    let path = initialized_log_db_path(&dir);
    let conn = open_log_database(&path).unwrap();
    conn.execute_batch(include_str!("../fixtures/logging/reject-log-insert.sql"))
        .unwrap();
    let SqliteLogging {
        layer,
        guard: _writer,
    } = init_sqlite_layer(&path).unwrap();
    let diagnostics = LogCaptureGuard::start();
    let dispatch = tracing::Dispatch::new(tracing_subscriber::registry().with(layer));
    tracing::dispatcher::with_default(&dispatch, || {
        tracing::info!(target: EVENT_TARGET, "{REJECTED_SAMPLE}");
    });
    let batch_failed = wait_until_blocking(BACKGROUND_WORK_DEADLINE, || {
        diagnostics.contents().contains(SQLITE_LAYER_TARGET)
    });
    assert!(batch_failed, "the writer did not report the failed insert");

    tracing::dispatcher::with_default(&dispatch, || {
        tracing::error!(target: EVENT_TARGET, "{RECOVERY_MESSAGE}");
    });
    drop(dispatch);

    assert_persisted_events(
        &conn,
        include_str!("../fixtures/logging/recovered-event.json"),
    );
}
