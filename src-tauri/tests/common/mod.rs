//! Shared helpers for integration tests under `tests/`.
// Coverage builds skip the mock-server suites, so the helpers only they use are unused there.
#![cfg_attr(coverage, allow(dead_code))]

pub mod ai_fixtures;
pub mod blob_step_helpers;
pub mod column_definition_patch;
pub mod editor_session_fixtures;
pub mod fake_credentials;
pub mod first_packet_reader;
pub mod history_polling;
pub mod job_polling;
pub mod log_capture;
pub mod mock_http;
pub mod mock_mysql_server;
pub mod mock_session;
pub mod multi_result_fixtures;
pub mod polling;
pub mod result_cache_expiry;
pub mod schema_index_chunks;
pub mod silent_listener;
pub mod table_page_steps;
pub mod tauri_ipc;
pub mod tls_fixtures;
pub mod utc_timestamps;

use rusqlite::Connection;
use sqllumen_lib::commands::connections::SaveConnectionInput;
use sqllumen_lib::commands::mysql::OpenConnectionPayload;
use sqllumen_lib::db::migrations;
use sqllumen_lib::db::settings::set_setting;
use sqllumen_lib::db::ssl_mode::SslMode;
use sqllumen_lib::mysql::query_executor::{
    ColumnMeta, SharedRow, SharedRows, StoredResult, StoredResultParts,
};
use sqllumen_lib::mysql::registry::ConnectionRegistry;
use sqllumen_lib::mysql::result_cache::ResultCache;
use sqllumen_lib::state::AppState;
use std::panic::AssertUnwindSafe;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

pub const DEFAULT_CONNECTION_ID: &str = "conn-1";
pub const DEFAULT_DATABASE: &str = "testdb";
pub const RESULT_CACHE_TTL_SECS: u64 = 1800;
const STORED_RESULT_ELAPSED_MS: u64 = 1;

/// Builds a cached `SharedRows` value from plain row vectors.
pub fn shared_rows(rows: Vec<Vec<serde_json::Value>>) -> SharedRows {
    Arc::new(rows.into_iter().map(SharedRow::from).collect())
}

pub fn expected_n_csv(row_count: usize) -> String {
    let mut csv = String::from("n\n");
    for value in 0..row_count {
        csv.push_str(&format!("{value}\n"));
    }
    csv
}

/// Creates a fresh in-memory SQLite database with all migrations applied.
pub fn test_db() -> Connection {
    let mut conn = Connection::open_in_memory().expect("should open in-memory database");
    migrations::run_migrations(&mut conn).expect("should run migrations");
    // Non-cascade test helpers keep foreign keys OFF so existing tests can insert
    // child rows (chunks, history, favorites, schema-cache snapshots) without a
    // parent `connections` row. Migration 013 added ON DELETE CASCADE FKs; this
    // build enforces them, so disable enforcement explicitly here.
    conn.execute_batch("PRAGMA foreign_keys = OFF;")
        .expect("should disable foreign keys for non-cascade test db");
    conn
}

/// Creates a fresh in-memory SQLite database with all migrations applied and
/// foreign-key enforcement turned ON.
///
/// Cascade tests (migration 013 `ON DELETE CASCADE`) require enforcement so that
/// deleting a `connections` row removes its child rows. The default [`test_db`]
/// helper intentionally keeps foreign keys OFF; this helper mirrors the
/// production `initialize_database` behavior by enabling them explicitly after
/// migrations. Do not rely on a default — this build's bundled SQLite enforces
/// foreign keys by default, but the setting is made explicit here regardless.
pub fn test_db_fk_enabled() -> Connection {
    let mut conn = Connection::open_in_memory().expect("should open in-memory database");
    migrations::run_migrations(&mut conn).expect("should run migrations");
    conn.execute_batch("PRAGMA foreign_keys = ON;")
        .expect("should enable foreign keys for cascade test db");
    conn
}

pub fn test_db_with_vec() -> Connection {
    sqllumen_lib::init_sqlite_vec();
    test_db_fk_enabled()
}

/// Raw in-memory SQLite connection WITHOUT running migrations. Used by the
/// migration-runner integration suites that exercise `run_migrations` /
/// `run_log_migrations` directly (and the legacy-cutover path) on a blank DB.
pub fn test_conn() -> Connection {
    Connection::open_in_memory().expect("should open in-memory connection")
}

/// Number of rows in `refinery_schema_history` (migration-runner test helper).
pub fn history_count(conn: &Connection) -> i64 {
    conn.query_row("SELECT COUNT(*) FROM refinery_schema_history", [], |row| {
        row.get(0)
    })
    .expect("should count refinery_schema_history rows")
}

/// Whether a table with the given name exists (migration-runner test helper).
/// Distinct from the production `migrations::table_exists` which returns a
/// `Result<bool>`.
pub fn table_exists(conn: &Connection, name: &str) -> bool {
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
            [name],
            |row| row.get(0),
        )
        .expect("should query sqlite_master");
    count == 1
}

/// Build a legacy `_migrations` table seeded with the given `NNN_name` rows,
/// simulating an install last touched by the old custom runner.
pub fn seed_legacy_migrations(conn: &Connection, names: &[&str]) {
    conn.execute_batch(
        "CREATE TABLE _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);",
    )
    .expect("create legacy _migrations");
    for name in names {
        conn.execute(
            "INSERT INTO _migrations (name, applied_at) VALUES (?1, '0')",
            [name],
        )
        .expect("seed legacy row");
    }
}

/// Install the in-memory credential backend (idempotent). Use from suites that do not call [`test_app_state`].
pub fn ensure_fake_backend_once() {
    fake_credentials::ensure_fake_backend_once();
}

/// `AppState` backed by an in-memory migrated DB (for command `_impl` tests).
pub fn test_app_state() -> AppState {
    app_state_with_db(test_db())
}

pub fn test_app_state_with_result_ttl(ttl_seconds: u64) -> AppState {
    AppState {
        result_cache: Arc::new(test_result_cache(ttl_seconds)),
        ..test_app_state()
    }
}

pub fn test_result_cache(ttl_seconds: u64) -> ResultCache {
    ResultCache::new_for_test(ttl_seconds, unique_temp_dir("sqllumen-test-results"))
}

pub fn poison_mutex<T>(mutex: &Mutex<T>) {
    let poisoning = std::panic::catch_unwind(AssertUnwindSafe(|| {
        let _guard = mutex.lock().expect("mutex should not be poisoned yet");
        panic!("poison mutex");
    }));
    assert!(poisoning.is_err(), "the poisoning closure should panic");
}

pub fn poisoned_db() -> Arc<Mutex<Connection>> {
    let db = Arc::new(Mutex::new(test_conn()));
    poison_mutex(&db);
    db
}

pub fn map_session(state: &AppState, session_id: &str, profile_id: &str) {
    state
        .session_profile_map
        .lock()
        .expect("session profile map lock")
        .insert(session_id.to_string(), profile_id.to_string());
}

pub struct EmbeddingSettings<'a> {
    pub endpoint: &'a str,
    pub model: &'a str,
}

pub fn configure_embedding(conn: &Connection, settings: EmbeddingSettings<'_>) {
    set_setting(conn, "ai.endpoint", settings.endpoint).expect("set ai.endpoint");
    set_setting(conn, "ai.embeddingModel", settings.model).expect("set ai.embeddingModel");
}

pub fn column_meta(name: &str, data_type: &str) -> ColumnMeta {
    ColumnMeta {
        name: name.to_string(),
        data_type: data_type.to_string(),
    }
}

pub fn stored_result_parts(
    query_id: &str,
    columns: Vec<ColumnMeta>,
    rows: Vec<Vec<serde_json::Value>>,
) -> StoredResultParts {
    StoredResultParts {
        query_id: query_id.to_string(),
        columns,
        rows: shared_rows(rows),
        execution_time_ms: STORED_RESULT_ELAPSED_MS,
        total_time_ms: STORED_RESULT_ELAPSED_MS,
        affected_rows: 0,
        auto_limit_applied: false,
    }
}

pub fn stored_result(
    query_id: &str,
    columns: Vec<ColumnMeta>,
    rows: Vec<Vec<serde_json::Value>>,
) -> StoredResult {
    StoredResult::new(stored_result_parts(query_id, columns, rows))
}

/// `AppState` backed by an in-memory migrated DB with foreign-key enforcement
/// ON (for cascade-deletion `_impl` tests). Leaves the default FK-off helpers
/// unchanged.
pub fn test_app_state_fk_enabled() -> AppState {
    app_state_with_db(test_db_fk_enabled())
}

pub fn test_app_state_with_db(db: Arc<Mutex<Connection>>) -> AppState {
    AppState {
        db,
        ..test_app_state()
    }
}

/// Build an [`AppState`] around the provided in-memory connection. Shared by the
/// FK-off and FK-enabled state builders so the two only differ in their DB.
fn app_state_with_db(conn: Connection) -> AppState {
    ensure_fake_backend_once();
    AppState {
        db: Arc::new(Mutex::new(conn)),
        logs_db: Arc::new(Mutex::new(
            Connection::open_in_memory().expect("should open in-memory logs db"),
        )),
        registry: ConnectionRegistry::new(),
        app_handle: None,
        result_cache: Arc::new(test_result_cache(RESULT_CACHE_TTL_SECS)),
        metadata_cache: sqllumen_lib::mysql::metadata_cache::MetadataCache::new(),
        log_filter_reload: Mutex::new(None),
        running_queries: Default::default(),
        editor_sessions: Default::default(),
        dump_jobs: Default::default(),
        import_jobs: Default::default(),
        result_export_jobs: Default::default(),
        copy_jobs: Default::default(),
        ai_requests: Default::default(),
        index_build_tokens: Default::default(),
        session_profile_map: Default::default(),
        session_ref_counts: Default::default(),
        http_client: sqllumen_lib::http_client(),
        embedding_cache: sqllumen_lib::schema_index::embeddings_cache::EmbeddingCache::new(),
    }
}

/// Unique directory under the system temp dir (for filesystem-backed DB tests).
pub fn unique_temp_dir(prefix: &str) -> PathBuf {
    static NEXT_DIRECTORY_NUMBER: AtomicUsize = AtomicUsize::new(0);
    let unique = format!(
        "{}_{}_{}_{}",
        prefix,
        std::process::id(),
        NEXT_DIRECTORY_NUMBER.fetch_add(1, Ordering::Relaxed),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    std::env::temp_dir().join(unique)
}

/// Sample `SaveConnectionInput` without a password (no keychain required).
pub fn sample_save_input() -> SaveConnectionInput {
    SaveConnectionInput {
        name: "Test DB".to_string(),
        host: "localhost".to_string(),
        port: 3306,
        username: "root".to_string(),
        password: None,
        default_database: Some("mydb".to_string()),
        ssl_mode: SslMode::Disabled,
        ssl_ca_path: None,
        ssl_cert_path: None,
        ssl_key_path: None,
        color: None,
        group_id: None,
        read_only: false,
        sort_order: 0,
        connect_timeout_secs: Some(10),
        keepalive_interval_secs: Some(60),
    }
}

pub fn insert_memory_vector_or_panic(
    conn: &Connection,
    vec_table: &str,
    vector: sqllumen_lib::ai_memory::types::MemoryVector<'_>,
) {
    sqllumen_lib::ai_memory::storage::insert_memory_vector(conn, vec_table, &vector)
        .expect("insert memory vector");
}

pub fn new_connection_data(
    name: &str,
    group_id: Option<String>,
) -> sqllumen_lib::db::connections::NewConnectionData {
    sqllumen_lib::db::connections::NewConnectionData {
        name: name.to_string(),
        host: "localhost".to_string(),
        port: 3306,
        username: "root".to_string(),
        default_database: None,
        ssl_mode: SslMode::Disabled,
        ssl_ca_path: None,
        ssl_cert_path: None,
        ssl_key_path: None,
        color: None,
        group_id,
        read_only: false,
        sort_order: 0,
        connect_timeout_secs: None,
        keepalive_interval_secs: None,
    }
}

/// Payload that opens a saved profile with its stored password.
pub fn open_payload(profile_id: &str) -> OpenConnectionPayload {
    OpenConnectionPayload {
        profile_id: profile_id.to_string(),
        password: None,
    }
}

/// TLS settings for `mode`, trusting the named CA fixture when one is given.
pub fn ssl_settings(
    mode: sqllumen_lib::db::ssl_mode::SslMode,
    ca_file: Option<&str>,
) -> sqllumen_lib::mysql::pool::SslSettings {
    sqllumen_lib::mysql::pool::SslSettings {
        mode,
        ca_path: ca_file.map(tls_fixtures::fixture_path),
        cert_path: None,
        key_path: None,
    }
}
