use crate::common::{self, insert_memory_vector_or_panic};
use rusqlite::{Connection, params};
use sqllumen_lib::ai_memory::search::{MemorySearch, SEARCH_TIMEOUT, search_memories_impl};
use sqllumen_lib::ai_memory::storage;
use sqllumen_lib::ai_memory::types::{
    MemoryOwner, MemoryScope, MemorySource, MemoryType, MemoryVector, MemoryWrite,
};
use sqllumen_lib::commands::ai_memory::{
    DeleteMemoryRequest, SaveMemoryRequest, UpdateMemoryRequest, delete_memory_impl,
    list_connection_memories_impl, list_global_memories_impl, list_group_memories_impl,
    reembed_targets, resolve_save_owner, resolve_search_owners, save_memory_impl,
    update_memory_impl,
};
use sqllumen_lib::db::connection_groups::insert_group;
use sqllumen_lib::db::connections::insert_connection;

mod ownership;

fn seed_memory(conn: &Connection, owner: MemoryOwner<'_>, content: &str) -> i64 {
    storage::insert_memory(
        conn,
        &MemoryWrite {
            owner,
            memory_type: MemoryType::Domain,
            summary: content,
            content,
            source: MemorySource::Manual,
        },
    )
    .expect("seed memory")
}

fn seed_owner_state() -> (sqllumen_lib::state::AppState, String, String) {
    sqllumen_lib::init_sqlite_vec();
    let state = common::test_app_state();
    let (group_id, connection_id) = {
        let conn = state.db.lock().unwrap();
        let gid = insert_group(&conn, "Team A").unwrap();
        let cid = insert_connection(
            &conn,
            &common::new_connection_data("Prod", Some(gid.clone())),
        )
        .unwrap();
        (gid, cid)
    };
    common::map_session(&state, "sess-1", &connection_id);
    (state, group_id, connection_id)
}

#[test]
fn multi_level_commands_resolve_owners_and_save_all_scopes() {
    let (state, group_id, connection_id) = seed_owner_state();
    assert_eq!(
        resolve_save_owner(&state, "sess-1", MemoryScope::Connection).unwrap(),
        Some(connection_id.clone())
    );
    assert_eq!(
        resolve_save_owner(&state, "sess-1", MemoryScope::Group).unwrap(),
        Some(group_id.clone())
    );
    assert_eq!(
        resolve_save_owner(&state, "sess-1", MemoryScope::Global).unwrap(),
        None
    );
    let owners = resolve_search_owners(&state, "sess-1").unwrap();
    assert_eq!(owners.connection_id, connection_id);
    assert_eq!(owners.group_id.as_deref(), Some(group_id.as_str()));

    save_memory_impl(
        &state,
        &SaveMemoryRequest {
            session_id: None,
            connection_id: None,
            group_id: None,
            scope: MemoryScope::Global,
            memory_type: Some(MemoryType::Preference),
            summary: Some("Use UTC".to_string()),
            content: "Always show timestamps in UTC".to_string(),
        },
    )
    .expect("save global without active session");
    save_memory_impl(
        &state,
        &SaveMemoryRequest {
            session_id: None,
            connection_id: None,
            group_id: Some(group_id.clone()),
            scope: MemoryScope::Group,
            memory_type: None,
            summary: None,
            content: "Shared billing note".to_string(),
        },
    )
    .expect("save group without active session");
    assert_eq!(list_global_memories_impl(&state).unwrap().len(), 1);
    assert_eq!(
        list_group_memories_impl(&state, &group_id).unwrap().len(),
        1
    );
    assert_eq!(reembed_targets(&state).unwrap().len(), 3);
}

struct SavedMemoryIds {
    global: i64,
    connection: i64,
}

fn save_global_and_connection_memories(state: &sqllumen_lib::state::AppState) -> SavedMemoryIds {
    let global_mem = save_memory_impl(
        state,
        &SaveMemoryRequest {
            session_id: None,
            connection_id: None,
            group_id: None,
            scope: MemoryScope::Global,
            memory_type: None,
            summary: None,
            content: "Global rule".to_string(),
        },
    )
    .unwrap();
    let conn_mem = save_memory_impl(
        state,
        &SaveMemoryRequest {
            session_id: Some("sess-1".to_string()),
            connection_id: None,
            group_id: None,
            scope: MemoryScope::Connection,
            memory_type: Some(MemoryType::Schema),
            summary: None,
            content: "Orders join key is ref_code".to_string(),
        },
    )
    .unwrap();
    SavedMemoryIds {
        global: global_mem.id,
        connection: conn_mem.id,
    }
}

#[test]
fn multi_level_commands_update_move_and_delete() {
    let (state, group_id, connection_id) = seed_owner_state();
    let saved = save_global_and_connection_memories(&state);

    let updated = update_memory_impl(
        &state,
        &UpdateMemoryRequest {
            memory_id: saved.connection,
            scope: Some(MemoryScope::Group),
            group_id: Some(group_id.clone()),
            connection_id: None,
            memory_type: Some(MemoryType::Gotcha),
            summary: Some("Moved to group".to_string()),
            content: Some("Updated group body".to_string()),
        },
    )
    .expect("update & move memory");
    assert_eq!(
        (
            updated.updated.id,
            updated.updated.scope,
            updated.updated.memory_type
        ),
        (saved.connection, MemoryScope::Group, MemoryType::Gotcha)
    );
    assert_eq!(
        list_group_memories_impl(&state, &group_id).unwrap().len(),
        1
    );
    assert!(
        list_connection_memories_impl(&state, &connection_id)
            .unwrap()
            .is_empty()
    );

    let delete_global = DeleteMemoryRequest {
        scope: Some(MemoryScope::Global),
        memory_id: saved.global,
    };
    let delete_moved = DeleteMemoryRequest {
        scope: None,
        memory_id: saved.connection,
    };
    delete_memory_impl(&state, &delete_global).expect("delete global");
    delete_memory_impl(&state, &delete_moved).expect("delete moved group memory");
    assert!(list_global_memories_impl(&state).unwrap().is_empty());
    assert!(
        list_group_memories_impl(&state, &group_id)
            .unwrap()
            .is_empty()
    );
}

struct SemanticFixture {
    state: sqllumen_lib::state::AppState,
    group_id: String,
    connection_id: String,
    close_id: i64,
    medium_id: i64,
    far_id: i64,
}

fn seed_semantic_fixture(endpoint: &str) -> SemanticFixture {
    let state = common::test_app_state();
    let (group_id, connection_id, close_id, medium_id, far_id) = {
        let conn = state.db.lock().unwrap();
        let gid = insert_group(&conn, "Sales").unwrap();
        let cid = insert_connection(
            &conn,
            &common::new_connection_data("Main", Some(gid.clone())),
        )
        .unwrap();
        common::configure_embedding(
            &conn,
            common::EmbeddingSettings {
                endpoint,
                model: "embed-test",
            },
        );
        let close_id = seed_memory(&conn, MemoryOwner::connection(&cid), "Close match");
        let medium_id = seed_memory(&conn, MemoryOwner::group(&gid), "Medium match");
        let far_id = seed_memory(&conn, MemoryOwner::global(), "Unrelated memory");
        let conn_vec = storage::ensure_vec_table(&conn, &cid, 4).unwrap();
        let group_vec =
            storage::ensure_vec_table_for_scope(&conn, MemoryOwner::group(&gid), 4).unwrap();
        let global_vec =
            storage::ensure_vec_table_for_scope(&conn, MemoryOwner::global(), 4).unwrap();
        insert_memory_vector_or_panic(
            &conn,
            &conn_vec,
            MemoryVector {
                memory_id: close_id,
                embedding: &[1.0, 0.0, 0.0, 0.0],
            },
        );
        insert_memory_vector_or_panic(
            &conn,
            &group_vec,
            MemoryVector {
                memory_id: medium_id,
                embedding: &[0.8, 0.6, 0.0, 0.0],
            },
        );
        insert_memory_vector_or_panic(
            &conn,
            &global_vec,
            MemoryVector {
                memory_id: far_id,
                embedding: &[0.0, 0.0, 1.0, 0.0],
            },
        );
        (gid, cid, close_id, medium_id, far_id)
    };
    SemanticFixture {
        state,
        group_id,
        connection_id,
        close_id,
        medium_id,
        far_id,
    }
}

#[tokio::test]
async fn semantic_search_applies_distance_cutoff_and_exclude_ids() {
    sqllumen_lib::init_sqlite_vec();
    let server = wiremock::MockServer::start().await;
    common::mock_http::mount_json(
        &server,
        common::mock_http::EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [{ "embedding": [1.0, 0.0, 0.0, 0.0], "index": 0 }]
        }),
    )
    .await;
    let endpoint =
        common::mock_http::server_endpoint(&server, common::mock_http::CHAT_COMPLETIONS_PATH);
    let fixture = seed_semantic_fixture(&endpoint);

    let filtered = search_memories_impl(
        &fixture.state,
        &MemorySearch {
            connection_id: &fixture.connection_id,
            group_id: Some(&fixture.group_id),
            query: "bookings",
            limit: 5,
            max_distance: Some(0.45),
            exclude_ids: &[],
            timeout: SEARCH_TIMEOUT,
        },
    )
    .await
    .expect("semantic search");
    let ids: Vec<i64> = filtered.iter().map(|memory| memory.id).collect();
    assert_eq!(ids, vec![fixture.close_id, fixture.medium_id]);
    assert!(!ids.contains(&fixture.far_id));

    let deduped = search_memories_impl(
        &fixture.state,
        &MemorySearch {
            connection_id: &fixture.connection_id,
            group_id: Some(&fixture.group_id),
            query: "bookings",
            limit: 5,
            max_distance: Some(0.45),
            exclude_ids: &[fixture.close_id],
            timeout: SEARCH_TIMEOUT,
        },
    )
    .await
    .expect("deduped search");
    let deduped_ids: Vec<i64> = deduped.iter().map(|memory| memory.id).collect();
    assert_eq!(deduped_ids, vec![fixture.medium_id]);
}

#[test]
fn drop_all_memory_vec_tables_removes_every_legacy_vector_table() {
    let conn = common::test_db_with_vec();
    storage::ensure_vec_table(&conn, "conn-a", 4).unwrap();
    storage::ensure_vec_table_for_scope(&conn, MemoryOwner::global(), 4).unwrap();

    let dropped = storage::drop_all_memory_vec_tables(&conn).unwrap();
    assert!(dropped >= 2);

    let remaining: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name LIKE 'ai_memory_vectors_%'",
            params![],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(remaining, 0);
}

#[test]
fn repair_broken_memory_vec_tables_recovers_from_missing_chunks_and_checks_defensive_mode() {
    let conn = common::test_db_with_vec();
    storage::ensure_vec_table_for_scope(&conn, MemoryOwner::global(), 4).unwrap();
    // Simulate a shadow table dropped before the vec0 virtual table.
    conn.execute_batch("DROP TABLE ai_memory_vectors_global_chunks")
        .unwrap();

    // Confirm raw DROP TABLE fails with SQL logic error when _chunks is missing.
    let drop_err = conn
        .execute_batch("DROP TABLE IF EXISTS ai_memory_vectors_global")
        .expect_err("dropping vec0 table without _chunks should fail");
    let drop_msg = drop_err.to_string();
    assert!(
        drop_msg.contains("no such table") || drop_msg.contains("SQL logic error"),
        "unexpected drop error: {drop_msg}"
    );

    // Defensive mode on: repair skips cleanly with 0 rather than failing.
    conn.set_db_config(rusqlite::config::DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true)
        .unwrap();
    assert_eq!(storage::repair_broken_memory_vec_tables(&conn).unwrap(), 0);
    conn.set_db_config(rusqlite::config::DbConfig::SQLITE_DBCONFIG_DEFENSIVE, false)
        .unwrap();

    // Defensive mode off: repair removes broken virtual table and orphaned shadow tables.
    assert_eq!(storage::repair_broken_memory_vec_tables(&conn).unwrap(), 1);
    let remaining: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name LIKE 'ai_memory_vectors_global%'",
            params![],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(remaining, 0);

    // Recreating the vec0 table succeeds cleanly afterward.
    let recreated = storage::ensure_vec_table_for_scope(&conn, MemoryOwner::global(), 4).unwrap();
    assert_eq!(recreated, "ai_memory_vectors_global");
}

#[test]
fn has_any_memories_without_vec_tables_checks_each_scope() {
    let conn = common::test_db_with_vec();
    let cid = insert_connection(&conn, &common::new_connection_data("Main", None)).unwrap();
    seed_memory(&conn, MemoryOwner::connection(&cid), "Connection rule");
    seed_memory(&conn, MemoryOwner::global(), "Global rule");

    // Only connection has a vec table; global is still missing.
    storage::ensure_vec_table(&conn, &cid, 4).unwrap();
    assert!(storage::has_any_memories_without_vec_tables(&conn).unwrap());

    // Once global also has a vec table, all scopes are covered.
    storage::ensure_vec_table_for_scope(&conn, MemoryOwner::global(), 4).unwrap();
    assert!(!storage::has_any_memories_without_vec_tables(&conn).unwrap());

    // If global's _chunks shadow table is missing, it is detected as missing.
    conn.execute_batch("DROP TABLE ai_memory_vectors_global_chunks")
        .unwrap();
    assert!(storage::has_any_memories_without_vec_tables(&conn).unwrap());
}
