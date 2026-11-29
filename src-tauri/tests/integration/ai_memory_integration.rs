//! Integration tests for `ai_memory` — storage CRUD + vec0 operations.

use crate::common::insert_memory_vector_or_panic;
use rusqlite::{Connection, params};
use sqllumen_lib::ai_memory::storage;
use sqllumen_lib::ai_memory::types::{AiMemory, MemoryScope, MemoryVector};
use sqllumen_lib::init_sqlite_vec;

// ── Migration ────────────────────────────────────────────────────────────

#[test]
fn migration_creates_connection_memories_table() {
    let conn = common::test_db_with_vec();
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='connection_memories'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn migration_creates_index_on_connection_id() {
    let conn = common::test_db_with_vec();
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='idx_connection_memories_connection_id'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 1);
}

// ── insert_memory ────────────────────────────────────────────────────────

#[test]
fn insert_memory_returns_id() {
    let conn = common::test_db_with_vec();
    let id = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Remember this").unwrap();
    assert!(id > 0);
}

#[test]
fn insert_memory_stores_correct_data() {
    let conn = common::test_db_with_vec();
    let id = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Test content").unwrap();
    let mem = storage::get_memory_by_id(&conn, id).unwrap().unwrap();
    assert_eq!(mem.connection_id.as_deref(), Some(DEFAULT_CONNECTION_ID));
    assert_eq!(mem.scope, MemoryScope::Connection);
    assert_eq!(mem.content, "Test content");
    assert_eq!(mem.source, "manual");
    assert!(mem.created_at > 0);
}

// ── list_memories ────────────────────────────────────────────────────────

#[test]
fn list_memories_returns_all_for_connection() {
    let conn = common::test_db_with_vec();
    storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "First").unwrap();
    storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Second").unwrap();
    storage::insert_memory(&conn, "conn-2", "Other").unwrap();

    let memories = storage::list_memories(&conn, DEFAULT_CONNECTION_ID).unwrap();
    let mut contents: Vec<&str> = memories
        .iter()
        .map(|memory| memory.content.as_str())
        .collect();
    contents.sort_unstable();
    assert_eq!(contents, vec!["First", "Second"]);
}

#[test]
fn list_memories_empty_when_none() {
    let conn = common::test_db_with_vec();
    let memories = storage::list_memories(&conn, "nonexistent").unwrap();
    assert!(memories.is_empty());
}

// ── delete_memory ────────────────────────────────────────────────────────

#[test]
fn delete_memory_removes_row() {
    let conn = common::test_db_with_vec();
    let id = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "To delete").unwrap();
    storage::delete_memory(&conn, id).unwrap();
    let mem = storage::get_memory_by_id(&conn, id).unwrap();
    assert!(mem.is_none());
}

// ── delete_memories_for_connection ───────────────────────────────────────

#[test]
fn delete_memories_for_connection_removes_all_and_drops_vec_table() {
    let conn = common::test_db_with_vec();
    storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "A").unwrap();
    storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "B").unwrap();
    storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).unwrap();

    storage::delete_memories_for_connection(&conn, DEFAULT_CONNECTION_ID).unwrap();

    let memories = storage::list_memories(&conn, DEFAULT_CONNECTION_ID).unwrap();
    assert!(memories.is_empty());

    // Vec table should be dropped
    let table = storage::vec_table_name(DEFAULT_CONNECTION_ID);
    let count: i64 = conn
        .query_row(
            &format!("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='{table}'"),
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 0);
}

// ── ensure_vec_table ─────────────────────────────────────────────────────

#[test]
fn ensure_vec_table_creates_table() {
    let conn = common::test_db_with_vec();
    let table_name = storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).unwrap();
    assert_eq!(table_name, storage::vec_table_name(DEFAULT_CONNECTION_ID));

    let count: i64 = conn
        .query_row(
            &format!(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='{table_name}'"
            ),
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn ensure_vec_table_idempotent() {
    let conn = common::test_db_with_vec();
    storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).unwrap();
    storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).unwrap(); // should not error
}

// ── insert_memory_vector ─────────────────────────────────────────────────

#[test]
fn insert_memory_vector_works() {
    let conn = common::test_db_with_vec();
    let id = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Test").unwrap();
    let table = storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).unwrap();
    let embedding = test_embedding(4, 1.0);
    insert_memory_vector_or_panic(
        &conn,
        &table,
        MemoryVector {
            memory_id: id,
            embedding: &embedding,
        },
    );

    // Verify the vector exists
    let count: i64 = conn
        .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(count, 1);
}

// ── delete_memory_vector ─────────────────────────────────────────────────

#[test]
fn delete_memory_vector_removes_entry() {
    let conn = common::test_db_with_vec();
    let id = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Test").unwrap();
    let table = storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).unwrap();
    insert_memory_vector_or_panic(
        &conn,
        &table,
        MemoryVector {
            memory_id: id,
            embedding: &test_embedding(4, 1.0),
        },
    );

    storage::delete_memory_vector(&conn, DEFAULT_CONNECTION_ID, id).unwrap();

    let count: i64 = conn
        .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(count, 0);
}

#[test]
fn delete_memory_vector_graceful_when_no_table() {
    let conn = common::test_db_with_vec();
    // Should not error even though vec table doesn't exist
    storage::delete_memory_vector(&conn, "nonexistent-conn", 999).unwrap();
}

// ── get_memory_texts ─────────────────────────────────────────────────────

#[test]
fn get_memory_texts_returns_id_content_pairs() {
    let conn = common::test_db_with_vec();
    let id1 = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "First").unwrap();
    let id2 = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Second").unwrap();

    let texts = storage::get_memory_texts(&conn, DEFAULT_CONNECTION_ID).unwrap();
    assert_eq!(
        texts,
        vec![(id1, "First".to_string()), (id2, "Second".to_string())]
    );
}

fn two_nearest_connection_memories(conn: &Connection, table: &str, query: &[f32]) -> Vec<AiMemory> {
    let query_bytes: Vec<u8> = query
        .iter()
        .flat_map(|component: &f32| component.to_le_bytes())
        .collect();

    let sql = format!(
        "SELECT m.id, m.connection_id, m.content, m.created_at, m.source \
         FROM {table} v JOIN connection_memories m ON m.id = v.id \
         WHERE v.embedding MATCH ?1 AND k = ?2 \
         ORDER BY v.distance"
    );
    let mut stmt = conn.prepare(&sql).unwrap();
    stmt.query_map(params![query_bytes, 2i64], |row| {
        Ok(AiMemory {
            id: row.get(0)?,
            scope: MemoryScope::Connection,
            connection_id: row.get::<_, Option<String>>(1)?,
            group_id: None,
            content: row.get(2)?,
            created_at: row.get(3)?,
            source: row.get(4)?,
        })
    })
    .unwrap()
    .collect::<Result<Vec<_>, _>>()
    .unwrap()
}

// ── KNN search (direct vec table query) ──────────────────────────────────

#[test]
fn knn_search_returns_nearest_vectors() {
    let conn = common::test_db_with_vec();
    let dim = 4;
    let table = storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, dim).unwrap();

    // Insert 3 memories with different embeddings
    let id1 = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Alpha").unwrap();
    let id2 = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Beta").unwrap();
    let id3 = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Gamma").unwrap();

    let emb1 = vec![1.0, 0.0, 0.0, 0.0];
    let emb2 = vec![0.9, 0.1, 0.0, 0.0]; // close to emb1
    let emb3 = vec![0.0, 0.0, 0.0, 1.0]; // far from emb1

    insert_memory_vector_or_panic(
        &conn,
        &table,
        MemoryVector {
            memory_id: id1,
            embedding: &emb1,
        },
    );
    insert_memory_vector_or_panic(
        &conn,
        &table,
        MemoryVector {
            memory_id: id2,
            embedding: &emb2,
        },
    );
    insert_memory_vector_or_panic(
        &conn,
        &table,
        MemoryVector {
            memory_id: id3,
            embedding: &emb3,
        },
    );

    // Search for something close to emb1
    let query_emb = [1.0, 0.0, 0.0, 0.0];
    let results = two_nearest_connection_memories(&conn, &table, &query_emb);
    let contents: Vec<&str> = results
        .iter()
        .map(|memory| memory.content.as_str())
        .collect();
    assert_eq!(contents, vec!["Alpha", "Beta"]);
}

// ── vec_table_name ───────────────────────────────────────────────────────

#[test]
fn vec_table_name_sanitizes_connection_id() {
    assert_eq!(
        storage::vec_table_name("abc-123"),
        "ai_memory_vectors_abc_123"
    );
    assert_eq!(storage::vec_table_name("a.b/c"), "ai_memory_vectors_a_b_c");
}

// ── Error path coverage ─────────────────────────────────────────────────

#[test]
fn insert_memory_vector_errors_on_missing_table() {
    let conn = common::test_db_with_vec();
    let embedding = test_embedding(4, 1.0);
    let result = storage::insert_memory_vector(
        &conn,
        "nonexistent_table",
        &sqllumen_lib::ai_memory::types::MemoryVector {
            memory_id: 1,
            embedding: &embedding,
        },
    );
    assert!(result.is_err());
}

#[test]
fn delete_memory_is_no_op_for_missing_id() {
    let conn = common::test_db_with_vec();
    // delete_memory doesn't error for missing id — it just does 0 affected rows
    storage::delete_memory(&conn, 99999).unwrap();
}

// ── Command-level tests ─────────────────────────────────────────────────

use crate::common;
use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::schema_index_chunks::test_embedding;

#[test]
fn delete_memory_impl_errors_for_missing_memory() {
    use sqllumen_lib::commands::ai_memory::delete_memory_impl;

    let state = common::test_app_state();
    let result = delete_memory_impl(
        &state,
        &sqllumen_lib::commands::ai_memory::DeleteMemoryRequest {
            scope: MemoryScope::Connection,
            memory_id: 99999,
        },
    );
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[test]
fn list_memories_impl_returns_memories() {
    use sqllumen_lib::commands::ai_memory::list_connection_memories_impl;

    let state = common::test_app_state();
    {
        let conn = state.db.lock().unwrap();
        storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "Hello").unwrap();
        storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "World").unwrap();
    }
    let memories = list_connection_memories_impl(&state, DEFAULT_CONNECTION_ID).unwrap();
    let mut contents: Vec<&str> = memories
        .iter()
        .map(|memory| memory.content.as_str())
        .collect();
    contents.sort_unstable();
    assert_eq!(contents, vec!["Hello", "World"]);
}

#[test]
fn list_memories_impl_empty_for_unknown_connection() {
    use sqllumen_lib::commands::ai_memory::list_connection_memories_impl;

    let state = common::test_app_state();
    let memories = list_connection_memories_impl(&state, "nonexistent").unwrap();
    assert!(memories.is_empty());
}

#[test]
fn delete_memory_impl_removes_memory_and_vector() {
    use sqllumen_lib::commands::ai_memory::delete_memory_impl;

    init_sqlite_vec();
    let state = common::test_app_state();
    let id = {
        let conn = state.db.lock().unwrap();
        let id = storage::insert_memory(&conn, DEFAULT_CONNECTION_ID, "To delete").unwrap();
        let table = storage::ensure_vec_table(&conn, DEFAULT_CONNECTION_ID, 4).unwrap();
        insert_memory_vector_or_panic(
            &conn,
            &table,
            MemoryVector {
                memory_id: id,
                embedding: &test_embedding(4, 1.0),
            },
        );
        id
    };
    delete_memory_impl(
        &state,
        &sqllumen_lib::commands::ai_memory::DeleteMemoryRequest {
            scope: MemoryScope::Connection,
            memory_id: id,
        },
    )
    .unwrap();
    let conn = state.db.lock().unwrap();
    let mem = storage::get_memory_by_id(&conn, id).unwrap();
    assert!(mem.is_none());
}

// ── embedding_to_bytes tests ────────────────────────────────────────────

#[test]
fn embedding_to_bytes_produces_correct_output() {
    use sqllumen_lib::ai_memory::embedding_to_bytes;

    let embedding = vec![1.0f32, 2.0f32];
    let bytes = embedding_to_bytes(&embedding);
    let expected: Vec<u8> = embedding
        .iter()
        .flat_map(|component| component.to_le_bytes())
        .collect();
    assert_eq!(bytes, expected);
}

#[test]
fn embedding_to_bytes_empty() {
    use sqllumen_lib::ai_memory::embedding_to_bytes;
    let bytes = embedding_to_bytes(&[]);
    assert!(bytes.is_empty());
}

// ── read_embedding_config tests ─────────────────────────────────────────

#[test]
fn read_embedding_config_returns_configured_values() {
    use sqllumen_lib::ai_memory::read_embedding_config;

    let conn = common::test_db_with_vec();
    common::configure_embedding(
        &conn,
        common::EmbeddingSettings {
            endpoint: "http://localhost:1234",
            model: "test-model",
        },
    );

    let sqllumen_lib::ai_memory::EmbeddingConfig { endpoint, model } =
        read_embedding_config(&conn).unwrap();
    assert_eq!(endpoint, "http://localhost:1234");
    assert_eq!(model, "test-model");
}

#[test]
fn read_embedding_config_errors_when_endpoint_missing() {
    use sqllumen_lib::ai_memory::read_embedding_config;

    let conn = common::test_db_with_vec();
    let result = read_embedding_config(&conn);
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("endpoint"));
}

#[test]
fn read_embedding_config_errors_when_model_missing() {
    use sqllumen_lib::ai_memory::read_embedding_config;
    use sqllumen_lib::db::settings;

    let conn = common::test_db_with_vec();
    settings::set_setting(&conn, "ai.endpoint", "http://localhost:1234").unwrap();
    let result = read_embedding_config(&conn);
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("model"));
}

#[test]
fn read_embedding_config_errors_when_endpoint_empty() {
    use sqllumen_lib::ai_memory::read_embedding_config;

    let conn = common::test_db_with_vec();
    common::configure_embedding(
        &conn,
        common::EmbeddingSettings {
            endpoint: "  ",
            model: "test-model",
        },
    );
    let result = read_embedding_config(&conn);
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("empty"));
}

#[test]
fn read_embedding_config_errors_when_model_empty() {
    use sqllumen_lib::ai_memory::read_embedding_config;

    let conn = common::test_db_with_vec();
    common::configure_embedding(
        &conn,
        common::EmbeddingSettings {
            endpoint: "http://localhost:1234",
            model: "  ",
        },
    );
    let result = read_embedding_config(&conn);
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("empty"));
}

#[test]
fn read_embedding_config_surfaces_settings_query_errors() {
    use sqllumen_lib::ai_memory::read_embedding_config;

    let conn = common::test_db_with_vec();
    conn.execute_batch("DROP TABLE settings").unwrap();

    let result = read_embedding_config(&conn);
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("no such table"));
}

// ── save_memory_impl tests ──────────────────────────────────────────────

#[test]
fn save_memory_impl_errors_without_embedding_config() {
    use sqllumen_lib::commands::ai_memory::save_memory_impl;

    let state = common::test_app_state();
    // Register a fake session -> profile mapping
    common::map_session(&state, "sess-1", "profile-1");

    let result = save_memory_impl(
        &state,
        &sqllumen_lib::commands::ai_memory::SaveMemoryRequest {
            session_id: "sess-1".to_string(),
            content: "Remember this".to_string(),
            scope: MemoryScope::Connection,
        },
    );
    assert!(result.is_err());
    // Should fail because embedding config is not set
    let err = result.unwrap_err();
    assert!(err.contains("endpoint") || err.contains("not configured"));
}

#[test]
fn save_memory_impl_succeeds_with_config() {
    use sqllumen_lib::commands::ai_memory::save_memory_impl;

    let state = common::test_app_state();
    common::map_session(&state, "sess-1", "profile-1");

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:1234",
            model: "test-model",
        },
    );

    let sqllumen_lib::commands::ai_memory::SavedMemory {
        memory,
        owner_id,
        embedding: sqllumen_lib::ai_memory::EmbeddingConfig { endpoint, model },
    } = save_memory_impl(
        &state,
        &sqllumen_lib::commands::ai_memory::SaveMemoryRequest {
            session_id: "sess-1".to_string(),
            content: "Remember this".to_string(),
            scope: MemoryScope::Connection,
        },
    )
    .unwrap();
    assert_eq!(memory.content, "Remember this");
    assert_eq!(owner_id.as_deref(), Some("profile-1"));
    assert_eq!(endpoint, "http://localhost:1234");
    assert_eq!(model, "test-model");
}
