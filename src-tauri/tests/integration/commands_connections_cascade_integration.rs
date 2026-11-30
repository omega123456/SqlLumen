use crate::common;
use crate::common::table_exists;
use sqllumen_lib::db::ssl_mode::SslMode;

use rusqlite::{Connection, params};
use sqllumen_lib::commands::connections::delete_connection_impl;
use sqllumen_lib::db::connections::{self, NewConnectionData};
use sqllumen_lib::db::migrations::run_migrations;
use sqllumen_lib::init_sqlite_vec;
use sqllumen_lib::{ai_memory, schema_index};

fn seed_connection(conn: &Connection, name: &str) -> String {
    let id = connections::insert_connection(
        conn,
        &NewConnectionData {
            name: name.to_string(),
            host: "localhost".to_string(),
            port: 3306,
            username: "root".to_string(),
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
        },
    )
    .expect("should insert connection");
    mark_password_as_never_stored(conn, &id);
    id
}

fn mark_password_as_never_stored(conn: &Connection, id: &str) {
    connections::set_keychain_ref(conn, id, None).expect("clear keychain ref");
}

fn seed_all_child_rows(conn: &Connection, id: &str) {
    conn.execute(
        "INSERT INTO schema_cache_snapshots (connection_id, snapshot_json, updated_at)
         VALUES (?1, '{}', 0)",
        params![id],
    )
    .expect("seed schema_cache_snapshots");

    conn.execute(
        "INSERT INTO schema_index_meta (connection_id, model_id, embedding_dimension, status)
         VALUES (?1, 'model', 8, 'ready')",
        params![id],
    )
    .expect("seed schema_index_meta");

    conn.execute(
        "INSERT INTO schema_index_chunks
            (connection_id, chunk_key, db_name, table_name, chunk_type, ddl_text, ddl_hash, model_id)
         VALUES (?1, 'k', 'db', 't', 'table', 'CREATE TABLE t (id INT)', 'hash', 'model')",
        params![id],
    )
    .expect("seed schema_index_chunks");

    conn.execute(
        "INSERT INTO schema_index_table_signatures
            (connection_id, db_name, table_name, mysql_signature)
         VALUES (?1, 'db', 't', 'sig')",
        params![id],
    )
    .expect("seed schema_index_table_signatures");

    conn.execute(
        "INSERT INTO schema_index_fk_edges
            (connection_id, src_db, src_tbl, src_col, dst_db, dst_tbl, dst_col, constraint_name)
         VALUES (?1, 'db', 'child', 'pid', 'db', 'parent', 'id', 'fk_child_parent')",
        params![id],
    )
    .expect("seed schema_index_fk_edges");

    conn.execute(
        "INSERT INTO schema_index_segment_df (connection_id, segment, doc_count)
         VALUES (?1, 'users', 3)",
        params![id],
    )
    .expect("seed schema_index_segment_df");

    conn.execute(
        "INSERT INTO query_history
            (connection_id, database_name, sql_text, timestamp, success)
         VALUES (?1, 'mydb', 'SELECT 1', '2026-01-01T00:00:00Z', 1)",
        params![id],
    )
    .expect("seed query_history");

    conn.execute(
        "INSERT INTO favorites (name, sql_text, connection_id, created_at, updated_at)
         VALUES ('fav', 'SELECT 1', ?1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
        params![id],
    )
    .expect("seed favorites");
}

fn child_row_count(conn: &Connection, table: &str, id: &str) -> i64 {
    conn.query_row(
        &format!("SELECT COUNT(*) FROM {table} WHERE connection_id = ?1"),
        params![id],
        |row| row.get(0),
    )
    .unwrap_or_else(|error| panic!("count {table}: {error}"))
}

const CASCADE_TABLES: &[&str] = &[
    "schema_cache_snapshots",
    "schema_index_meta",
    "schema_index_chunks",
    "schema_index_table_signatures",
    "schema_index_fk_edges",
    "schema_index_segment_df",
    "query_history",
    "favorites",
];

#[test]
fn test_delete_connection_cascades_all_eight_tables() {
    init_sqlite_vec();
    let state = common::test_app_state_fk_enabled();
    let id = {
        let conn = state.db.lock().unwrap();
        let id = seed_connection(&conn, "Cascade DB");
        seed_all_child_rows(&conn, &id);
        for table in CASCADE_TABLES {
            assert_eq!(child_row_count(&conn, table, &id), 1, "{table} pre-delete");
        }
        id
    };

    delete_connection_impl(&state, &id).expect("delete should succeed");

    let conn = state.db.lock().unwrap();
    for table in CASCADE_TABLES {
        assert_eq!(
            child_row_count(&conn, table, &id),
            0,
            "{table} should be cascade-deleted"
        );
    }
    assert!(
        connections::get_connection(&conn, &id)
            .expect("get")
            .is_none(),
        "connection row should be gone"
    );
}

#[test]
fn test_child_rows_survive_parent_delete_without_fk_enforcement() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let id = seed_connection(&conn, "No-Cascade DB");
    seed_all_child_rows(&conn, &id);

    connections::delete_connection(&conn, &id).expect("delete parent row");

    for table in CASCADE_TABLES {
        assert_eq!(
            child_row_count(&conn, table, &id),
            1,
            "{table} should survive when FK enforcement is OFF"
        );
    }
}

#[test]
fn test_delete_connection_drops_both_vector_tables() {
    init_sqlite_vec();
    let state = common::test_app_state_fk_enabled();
    let id = {
        let conn = state.db.lock().unwrap();
        let id = seed_connection(&conn, "Vector DB");
        schema_index::storage::create_vec_table(&conn, &id, 8)
            .expect("create schema-index vec table");
        ai_memory::storage::ensure_vec_table(&conn, &id, 8).expect("create ai-memory vec table");

        let schema_vec = schema_index::storage::vec_table_name(&id);
        let memory_vec = ai_memory::storage::vec_table_name(&id);
        assert!(table_exists(&conn, &schema_vec), "schema vec table created");
        assert!(table_exists(&conn, &memory_vec), "memory vec table created");
        id
    };

    delete_connection_impl(&state, &id).expect("delete should succeed");

    let conn = state.db.lock().unwrap();
    let schema_vec = schema_index::storage::vec_table_name(&id);
    let memory_vec = ai_memory::storage::vec_table_name(&id);
    assert!(
        !table_exists(&conn, &schema_vec),
        "schema_index_vectors table should be dropped"
    );
    assert!(
        !table_exists(&conn, &memory_vec),
        "ai_memory_vectors table should be dropped"
    );
}

#[test]
fn test_global_favorites_survive_connection_deletion() {
    init_sqlite_vec();
    let state = common::test_app_state_fk_enabled();
    let id = {
        let conn = state.db.lock().unwrap();
        let id = seed_connection(&conn, "Fav DB");
        conn.execute(
            "INSERT INTO favorites (name, sql_text, connection_id, created_at, updated_at)
             VALUES ('scoped', 'SELECT 1', ?1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
            params![id],
        )
        .expect("seed scoped favorite");
        conn.execute(
            "INSERT INTO favorites (name, sql_text, connection_id, created_at, updated_at)
             VALUES ('global', 'SELECT 2', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
            params![],
        )
        .expect("seed global favorite");
        id
    };

    delete_connection_impl(&state, &id).expect("delete should succeed");

    let conn = state.db.lock().unwrap();
    let scoped: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM favorites WHERE name = 'scoped'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    let global: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM favorites WHERE name = 'global' AND connection_id IS NULL",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(scoped, 0, "scoped favorite should cascade away");
    assert_eq!(global, 1, "global (NULL) favorite should survive");
}

#[test]
fn test_delete_connection_rolls_back_when_a_non_cascading_fk_blocks_it() {
    init_sqlite_vec();
    let state = common::test_app_state_fk_enabled();
    let id = {
        let conn = state.db.lock().unwrap();
        let id = seed_connection(&conn, "Atomic DB");
        seed_all_child_rows(&conn, &id);

        schema_index::storage::create_vec_table(&conn, &id, 8)
            .expect("create schema-index vec table");
        ai_memory::storage::ensure_vec_table(&conn, &id, 8).expect("create ai-memory vec table");
        let schema_vec = schema_index::storage::vec_table_name(&id);
        let memory_vec = ai_memory::storage::vec_table_name(&id);
        assert!(table_exists(&conn, &schema_vec), "schema vec table created");
        assert!(table_exists(&conn, &memory_vec), "memory vec table created");

        conn.execute_batch(
            "CREATE TABLE blocking_child (
                id INTEGER PRIMARY KEY,
                connection_id TEXT NOT NULL,
                FOREIGN KEY(connection_id) REFERENCES connections(id)
            );",
        )
        .expect("create blocking child table");
        conn.execute(
            "INSERT INTO blocking_child (connection_id) VALUES (?1)",
            params![id],
        )
        .expect("seed blocking child row");
        id
    };

    let result = delete_connection_impl(&state, &id);
    assert!(
        result.is_err(),
        "deletion should fail due to the blocking FK row"
    );

    let conn = state.db.lock().unwrap();
    assert!(
        connections::get_connection(&conn, &id)
            .expect("get")
            .is_some(),
        "connection should remain after rollback"
    );
    for table in CASCADE_TABLES {
        assert_eq!(
            child_row_count(&conn, table, &id),
            1,
            "{table} should be intact after rollback"
        );
    }
    let schema_vec = schema_index::storage::vec_table_name(&id);
    let memory_vec = ai_memory::storage::vec_table_name(&id);
    assert!(
        table_exists(&conn, &schema_vec),
        "schema_index_vectors table should survive rollback"
    );
    assert!(
        table_exists(&conn, &memory_vec),
        "ai_memory_vectors table should survive rollback"
    );
}

#[test]
fn test_migration_013_purges_orphans_and_keeps_valid_and_global_rows() {
    init_sqlite_vec();
    let mut conn = Connection::open_in_memory().expect("open in-memory db");

    run_migrations(&mut conn).expect("run all migrations");
    conn.execute_batch("PRAGMA foreign_keys = OFF;")
        .expect("disable fk for orphan seeding");

    let valid_id = seed_connection(&conn, "Valid DB");
    seed_all_child_rows(&conn, &valid_id);

    let orphan_id = "orphan-connection-id";
    seed_all_child_rows(&conn, orphan_id);

    conn.execute(
        "INSERT INTO favorites (name, sql_text, connection_id, created_at, updated_at)
         VALUES ('global', 'SELECT 9', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
        [],
    )
    .expect("seed global favorite");

    let migration_013 = include_str!("../../migrations/main/V13__connection_cascade_cleanup.sql");
    conn.execute_batch(migration_013)
        .expect("re-apply migration 013 body");

    for table in CASCADE_TABLES {
        assert_eq!(
            child_row_count(&conn, table, &valid_id),
            1,
            "{table} valid row should survive purge"
        );
        assert_eq!(
            child_row_count(&conn, table, orphan_id),
            0,
            "{table} orphan row should be purged"
        );
    }

    let global: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM favorites WHERE name = 'global' AND connection_id IS NULL",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(global, 1, "global favorite should survive purge");
}

fn insert_history_row(conn: &Connection, connection_id: &str, sql_text: &str) {
    conn.execute(
        "INSERT INTO query_history (connection_id, database_name, sql_text, timestamp, success)
         VALUES (?1, 'mydb', ?2, '2026-01-01T00:00:00Z', 1)",
        params![connection_id, sql_text],
    )
    .expect("insert query_history row");
}

fn insert_chunk_row(conn: &Connection, connection_id: &str, chunk_number: u32) {
    conn.execute(
        "INSERT INTO schema_index_chunks
            (connection_id, chunk_key, db_name, table_name, chunk_type, ddl_text, ddl_hash, model_id)
         VALUES (?1, ?2, 'db', 't', 'table', 'CREATE TABLE t (id INT)', ?3, 'model')",
        params![
            connection_id,
            format!("k{chunk_number}"),
            format!("h{chunk_number}")
        ],
    )
    .expect("insert schema_index_chunks row");
}

fn sqlite_sequence_value(conn: &Connection, table_name: &str) -> i64 {
    conn.query_row(
        "SELECT seq FROM sqlite_sequence WHERE name = ?1",
        params![table_name],
        |row| row.get(0),
    )
    .expect("sqlite_sequence value")
}

#[test]
fn test_migration_013_retains_autoincrement_high_water_after_orphan_purge() {
    init_sqlite_vec();
    let mut conn = Connection::open_in_memory().expect("open in-memory db");
    run_migrations(&mut conn).expect("run all migrations");
    conn.execute_batch("PRAGMA foreign_keys = OFF;")
        .expect("disable fk for orphan seeding");

    let valid_id = seed_connection(&conn, "Seq DB");
    let orphan_id = "orphan-seq-id";

    insert_history_row(&conn, &valid_id, "SELECT 1");
    insert_history_row(&conn, orphan_id, "SELECT 2");

    insert_chunk_row(&conn, &valid_id, 1);
    insert_chunk_row(&conn, orphan_id, 2);

    let original_qh_hwm: i64 = sqlite_sequence_value(&conn, "query_history");
    let original_chunk_hwm: i64 = sqlite_sequence_value(&conn, "schema_index_chunks");
    assert_eq!(original_qh_hwm, 2, "query_history high-water before purge");
    assert_eq!(original_chunk_hwm, 2, "chunks high-water before purge");

    let migration_013 = include_str!("../../migrations/main/V13__connection_cascade_cleanup.sql");
    conn.execute_batch(migration_013)
        .expect("re-apply migration 013 body");

    let qh_seq: i64 = sqlite_sequence_value(&conn, "query_history");
    let chunk_seq: i64 = sqlite_sequence_value(&conn, "schema_index_chunks");
    assert_eq!(
        qh_seq, 2,
        "query_history seq must retain original high-water"
    );
    assert_eq!(chunk_seq, 2, "chunks seq must retain original high-water");

    insert_history_row(&conn, &valid_id, "SELECT 3");
    let new_qh_id = conn.last_insert_rowid();
    assert!(
        new_qh_id > original_qh_hwm,
        "new query_history id ({new_qh_id}) must exceed original high-water ({original_qh_hwm})"
    );

    insert_chunk_row(&conn, &valid_id, 3);
    let new_chunk_id = conn.last_insert_rowid();
    assert!(
        new_chunk_id > original_chunk_hwm,
        "new chunk id ({new_chunk_id}) must exceed original high-water ({original_chunk_hwm})"
    );
}
