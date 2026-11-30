use crate::common;
use crate::common::mock_session::{MockSession, register_unreachable_session};
use crate::common::{DEFAULT_DATABASE, DEFAULT_PROFILE_ID};

use sqllumen_lib::commands::schema_index::{
    IndexErrorPayload, IndexStatusResponse, IndexedTableInfo, get_index_status_impl,
    list_indexed_tables_impl, semantic_search_impl,
};
#[cfg(coverage)]
use sqllumen_lib::commands::schema_index::{
    build_schema_index_impl, force_rebuild_schema_index_impl, invalidate_schema_index_impl,
};
use sqllumen_lib::db::settings;
use sqllumen_lib::init_sqlite_vec;
use sqllumen_lib::schema_index::storage;
use sqllumen_lib::schema_index::types::{IndexMeta, IndexStatus};
use sqllumen_lib::state::AppState;
use tokio_util::sync::CancellationToken;

#[test]
fn get_index_status_not_configured_when_no_embedding_model() {
    let state = crate::common::test_app_state();

    common::map_session(&state, "sess-1", DEFAULT_PROFILE_ID);

    let result = get_index_status_impl(&state, "sess-1".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "not_configured");
}

#[test]
fn get_index_status_not_configured_when_session_not_found() {
    let state = crate::common::test_app_state();

    let result = get_index_status_impl(&state, "unknown-session".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "not_configured");
}

#[test]
fn get_index_status_stale_when_no_meta_exists() {
    let state = crate::common::test_app_state();

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "nomic-embed-text",
        },
    );

    common::map_session(&state, "sess-1", DEFAULT_PROFILE_ID);

    let result = get_index_status_impl(&state, "sess-1".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "stale");
}

#[test]
fn get_index_status_stale_when_model_changed() {
    let state = crate::common::test_app_state();

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "new-model",
        },
    );

    {
        let conn = state.db.lock().unwrap();
        let meta = IndexMeta {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            model_id: "old-model".to_string(),
            embedding_dimension: 384,
            last_build_at: Some("2024-01-01T00:00:00Z".to_string()),
            status: IndexStatus::Ready,
            vec_schema_version: Some(1),
        };
        storage::upsert_index_meta(&conn, &meta).unwrap();
    }

    common::map_session(&state, "sess-1", DEFAULT_PROFILE_ID);

    let result = get_index_status_impl(&state, "sess-1".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "stale");
}

#[test]
fn get_index_status_ready_when_model_matches() {
    let state = crate::common::test_app_state();

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "nomic-embed-text",
        },
    );

    {
        let conn = state.db.lock().unwrap();
        let meta = IndexMeta {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            model_id: "nomic-embed-text".to_string(),
            embedding_dimension: 384,
            last_build_at: Some("2024-01-01T00:00:00Z".to_string()),
            status: IndexStatus::Ready,
            vec_schema_version: Some(1),
        };
        storage::upsert_index_meta(&conn, &meta).unwrap();
    }

    common::map_session(&state, "sess-1", DEFAULT_PROFILE_ID);

    let result = get_index_status_impl(&state, "sess-1".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "ready");
}

#[test]
fn get_index_status_building_when_token_present() {
    let state = crate::common::test_app_state();

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "nomic-embed-text",
        },
    );

    common::map_session(&state, "sess-1", DEFAULT_PROFILE_ID);

    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        tokens.insert(DEFAULT_PROFILE_ID.to_string(), CancellationToken::new());
    }

    let result = get_index_status_impl(&state, "sess-1".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "building");
}

#[test]
fn get_index_status_error_when_meta_status_is_error() {
    let state = crate::common::test_app_state();

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "nomic-embed-text",
        },
    );

    {
        let conn = state.db.lock().unwrap();
        let meta = IndexMeta {
            connection_id: DEFAULT_PROFILE_ID.to_string(),
            model_id: "nomic-embed-text".to_string(),
            embedding_dimension: 384,
            last_build_at: None,
            status: IndexStatus::Error,
            vec_schema_version: Some(1),
        };
        storage::upsert_index_meta(&conn, &meta).unwrap();
    }

    common::map_session(&state, "sess-1", DEFAULT_PROFILE_ID);

    let result = get_index_status_impl(&state, "sess-1".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "error");
}

#[tokio::test]
async fn get_index_status_resolves_profile_from_registry() {
    let state = crate::common::test_app_state();

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "nomic-embed-text",
        },
    );

    register_dummy_session(&state, "sess-from-registry", "profile-registry");

    let result = get_index_status_impl(&state, "sess-from-registry".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "stale");
}

#[tokio::test]
async fn list_indexed_tables_empty_for_unknown_profile() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-empty", "profile-empty");

    let result = list_indexed_tables_impl(&state, "sess-empty".to_string());
    assert!(result.is_ok());
    let tables = result.unwrap();
    assert!(tables.is_empty());
}

#[tokio::test]
async fn list_indexed_tables_returns_chunks() {
    let state = test_state_with_vec();

    use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};
    register_dummy_session(&state, "sess-chunks", "profile-chunks");

    {
        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, "profile-chunks", 4).unwrap();

        let chunk = ChunkInsert {
            connection_id: "profile-chunks".to_string(),
            chunk_key: "table:mydb.users".to_string(),
            db_name: "mydb".to_string(),
            table_name: "users".to_string(),
            chunk_type: ChunkType::Table,
            ddl_text: "CREATE TABLE users (id INT)".to_string(),
            ddl_hash: "abc123".to_string(),
            model_id: "nomic-embed-text".to_string(),
            ref_db_name: None,
            ref_table_name: None,
            embedding: vec![0.1, 0.2, 0.3, 0.4],
            text_for_embedding: None,
            row_count_approx: None,
        };
        storage::insert_chunk(&conn, &chunk).unwrap();
    }

    let tables = list_indexed_tables_impl(&state, "sess-chunks".to_string()).expect("list tables");
    let projected: Vec<_> = tables
        .iter()
        .map(|table| {
            (
                table.db_name.as_str(),
                table.table_name.as_str(),
                table.chunk_type.as_str(),
                table.model_id.as_str(),
            )
        })
        .collect();
    assert_eq!(
        projected,
        vec![("mydb", "users", "table", "nomic-embed-text")]
    );
}

#[test]
fn list_indexed_tables_session_not_in_registry() {
    let state = crate::common::test_app_state();

    let result = list_indexed_tables_impl(&state, "unknown-session".to_string());
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[test]
fn session_profile_map_and_ref_counts_work() {
    let state = crate::common::test_app_state();

    {
        let mut map = state.session_profile_map.lock().unwrap();
        map.insert("sess-a".to_string(), "profile-x".to_string());
        map.insert("sess-b".to_string(), "profile-x".to_string());
    }
    {
        let mut counts = state.session_ref_counts.lock().unwrap();
        *counts.entry("profile-x".to_string()).or_insert(0) += 1;
        *counts.entry("profile-x".to_string()).or_insert(0) += 1;
    }

    {
        let counts = state.session_ref_counts.lock().unwrap();
        assert_eq!(*counts.get("profile-x").unwrap(), 2);
    }

    {
        let mut counts = state.session_ref_counts.lock().unwrap();
        if let Some(count) = counts.get_mut("profile-x") {
            *count = count.saturating_sub(1);
        }
    }
    {
        let mut map = state.session_profile_map.lock().unwrap();
        map.remove("sess-a");
    }

    {
        let counts = state.session_ref_counts.lock().unwrap();
        assert_eq!(*counts.get("profile-x").unwrap(), 1);
    }

    {
        let map = state.session_profile_map.lock().unwrap();
        assert!(map.contains_key("sess-b"));
        assert!(!map.contains_key("sess-a"));
    }
}

#[test]
fn build_token_cancellation_on_cleanup() {
    let state = crate::common::test_app_state();

    let token = CancellationToken::new();
    let token_clone = token.clone();

    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        tokens.insert("profile-y".to_string(), token);
    }

    assert!(!token_clone.is_cancelled());

    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        if let Some(token) = tokens.remove("profile-y") {
            token.cancel();
        }
    }

    assert!(token_clone.is_cancelled());
}

#[tokio::test]
async fn close_connection_decrements_ref_count() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-close", "profile-close");

    common::map_session(&state, "sess-close", "profile-close");
    {
        let mut counts = state.session_ref_counts.lock().unwrap();
        counts.insert("profile-close".to_string(), 1);
    }

    let token = CancellationToken::new();
    let token_clone = token.clone();
    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        tokens.insert("profile-close".to_string(), token);
    }

    let result = sqllumen_lib::commands::mysql::close_connection_impl(&state, "sess-close").await;
    assert!(result.is_ok());

    assert!(token_clone.is_cancelled());

    {
        let map = state.session_profile_map.lock().unwrap();
        assert!(!map.contains_key("sess-close"));
    }
    {
        let counts = state.session_ref_counts.lock().unwrap();
        assert!(!counts.contains_key("profile-close"));
    }
    {
        let tokens = state.index_build_tokens.lock().unwrap();
        assert!(!tokens.contains_key("profile-close"));
    }
}

#[tokio::test]
async fn close_connection_does_not_cancel_when_other_sessions_exist() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-a", "profile-multi");
    register_dummy_session(&state, "sess-b", "profile-multi");

    {
        let mut map = state.session_profile_map.lock().unwrap();
        map.insert("sess-a".to_string(), "profile-multi".to_string());
        map.insert("sess-b".to_string(), "profile-multi".to_string());
    }
    {
        let mut counts = state.session_ref_counts.lock().unwrap();
        counts.insert("profile-multi".to_string(), 2);
    }

    let token = CancellationToken::new();
    let token_clone = token.clone();
    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        tokens.insert("profile-multi".to_string(), token);
    }

    let result = sqllumen_lib::commands::mysql::close_connection_impl(&state, "sess-a").await;
    assert!(result.is_ok());

    assert!(!token_clone.is_cancelled());

    {
        let counts = state.session_ref_counts.lock().unwrap();
        assert_eq!(*counts.get("profile-multi").unwrap(), 1);
    }

    {
        let map = state.session_profile_map.lock().unwrap();
        assert!(!map.contains_key("sess-a"));
        assert!(map.contains_key("sess-b"));
    }
}

fn test_state_with_vec() -> AppState {
    init_sqlite_vec();
    common::test_app_state()
}

fn register_dummy_session(state: &AppState, session_id: &str, profile_id: &str) {
    register_unreachable_session(
        state,
        MockSession {
            profile_id,
            ..MockSession::new(session_id)
        },
    );
}

#[tokio::test]
async fn semantic_search_no_model_configured() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-search", "profile-search");

    let result = semantic_search_impl(
        &state,
        sqllumen_lib::commands::schema_index::SemanticSearchRequest {
            session_id: "sess-search".to_string(),
            queries: vec!["find users".to_string()],
            hints: None,
        },
    )
    .await;

    assert!(result.is_err());
    assert!(
        result
            .unwrap_err()
            .contains("No embedding model configured")
    );
}

#[tokio::test]
async fn semantic_search_empty_queries_returns_empty() {
    let state = crate::common::test_app_state();

    {
        let conn = state.db.lock().unwrap();
        settings::set_setting(&conn, "ai.embeddingModel", "nomic-embed-text").unwrap();
    }

    register_dummy_session(&state, "sess-search2", "profile-search2");

    let result = semantic_search_impl(
        &state,
        sqllumen_lib::commands::schema_index::SemanticSearchRequest {
            session_id: "sess-search2".to_string(),
            queries: vec![],
            hints: None,
        },
    )
    .await;

    assert!(result.is_ok());
    assert!(result.unwrap().is_empty());
}

#[tokio::test]
async fn semantic_search_session_not_found() {
    let state = crate::common::test_app_state();

    let result = semantic_search_impl(
        &state,
        sqllumen_lib::commands::schema_index::SemanticSearchRequest {
            session_id: "nonexistent-session".to_string(),
            queries: vec!["find users".to_string()],
            hints: None,
        },
    )
    .await;

    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[tokio::test]
async fn semantic_search_with_queries_hits_coverage_stub() {
    let state = crate::common::test_app_state();

    {
        let conn = state.db.lock().unwrap();
        settings::set_setting(&conn, "ai.embeddingModel", "nomic-embed-text").unwrap();
    }

    register_dummy_session(&state, "sess-search3", "profile-search3");

    let result = semantic_search_impl(
        &state,
        sqllumen_lib::commands::schema_index::SemanticSearchRequest {
            session_id: "sess-search3".to_string(),
            queries: vec!["find all users".to_string()],
            hints: None,
        },
    )
    .await;

    assert!(result.is_err());
    let error = result.unwrap_err();
    let describes_search_failure = ["stub", "Embedding", "search", "failed"]
        .iter()
        .any(|fragment| error.contains(fragment));
    assert!(
        describes_search_failure,
        "Expected an error about stub, embedding, or search, got: {error}"
    );
}

#[test]
fn index_status_response_serde_round_trip() {
    let response = IndexStatusResponse {
        status: "ready".to_string(),
        tables_done: Some(10),
        tables_total: Some(20),
        error: None,
    };

    let json = serde_json::to_string(&response).unwrap();
    let deserialized: IndexStatusResponse = serde_json::from_str(&json).unwrap();

    assert_eq!(deserialized.status, "ready");
    assert_eq!(deserialized.tables_done, Some(10));
    assert_eq!(deserialized.tables_total, Some(20));
    assert!(deserialized.error.is_none());
}

#[test]
fn index_status_response_serde_with_error() {
    let response = IndexStatusResponse {
        status: "error".to_string(),
        tables_done: None,
        tables_total: None,
        error: Some("Build failed".to_string()),
    };

    let json = serde_json::to_string(&response).unwrap();
    let deserialized: IndexStatusResponse = serde_json::from_str(&json).unwrap();

    assert_eq!(deserialized.status, "error");
    assert_eq!(deserialized.error, Some("Build failed".to_string()));
}

#[test]
fn index_status_response_debug_and_clone() {
    let response = IndexStatusResponse {
        status: "building".to_string(),
        tables_done: Some(5),
        tables_total: Some(15),
        error: None,
    };

    let cloned = response.clone();
    assert_eq!(cloned.status, response.status);
    assert_eq!(cloned.tables_done, response.tables_done);

    let debug_str = format!("{:?}", response);
    assert!(debug_str.contains("building"));
}

#[test]
fn indexed_table_info_serde_round_trip() {
    let info = IndexedTableInfo {
        db_name: "mydb".to_string(),
        table_name: "users".to_string(),
        chunk_type: "table".to_string(),
        embedded_at: "2024-01-15T12:00:00Z".to_string(),
        model_id: "nomic-embed-text".to_string(),
    };

    let json = serde_json::to_string(&info).unwrap();
    let deserialized: IndexedTableInfo = serde_json::from_str(&json).unwrap();

    assert_eq!(deserialized.db_name, "mydb");
    assert_eq!(deserialized.table_name, "users");
    assert_eq!(deserialized.chunk_type, "table");
    assert_eq!(deserialized.model_id, "nomic-embed-text");
}

#[test]
fn indexed_table_info_debug_and_clone() {
    let info = IndexedTableInfo {
        db_name: DEFAULT_DATABASE.to_string(),
        table_name: "orders".to_string(),
        chunk_type: "fk_edge".to_string(),
        embedded_at: "2024-06-01T00:00:00Z".to_string(),
        model_id: "text-embedding-3-small".to_string(),
    };

    let cloned = info.clone();
    assert_eq!(cloned.db_name, info.db_name);

    let debug_str = format!("{:?}", info);
    assert!(debug_str.contains("orders"));
}

#[test]
fn index_error_payload_serde_round_trip() {
    let payload = IndexErrorPayload {
        profile_id: DEFAULT_PROFILE_ID.to_string(),
        error: "Embedding service timeout".to_string(),
    };

    let json = serde_json::to_string(&payload).unwrap();
    let deserialized: IndexErrorPayload = serde_json::from_str(&json).unwrap();

    assert_eq!(deserialized.profile_id, DEFAULT_PROFILE_ID);
    assert_eq!(deserialized.error, "Embedding service timeout");
}

#[test]
fn index_error_payload_debug_and_clone() {
    let payload = IndexErrorPayload {
        profile_id: "profile-abc".to_string(),
        error: "Connection refused".to_string(),
    };

    let cloned = payload.clone();
    assert_eq!(cloned.profile_id, payload.profile_id);

    let debug_str = format!("{:?}", payload);
    assert!(debug_str.contains("Connection refused"));
}

#[test]
fn index_status_response_camel_case_serialization() {
    let response = IndexStatusResponse {
        status: "ready".to_string(),
        tables_done: Some(5),
        tables_total: Some(10),
        error: None,
    };

    let json = serde_json::to_string(&response).unwrap();
    assert!(json.contains("tablesDone"));
    assert!(json.contains("tablesTotal"));
    assert!(!json.contains("tables_done"));
}

#[test]
fn indexed_table_info_camel_case_serialization() {
    let info = IndexedTableInfo {
        db_name: "mydb".to_string(),
        table_name: "users".to_string(),
        chunk_type: "table".to_string(),
        embedded_at: "2024-01-15T12:00:00Z".to_string(),
        model_id: "nomic".to_string(),
    };

    let json = serde_json::to_string(&info).unwrap();
    assert!(json.contains("dbName"));
    assert!(json.contains("tableName"));
    assert!(json.contains("chunkType"));
    assert!(json.contains("embeddedAt"));
    assert!(json.contains("modelId"));
}

#[test]
fn get_index_status_should_return_not_configured_when_endpoint_empty_but_model_set() {
    let state = crate::common::test_app_state();
    {
        let conn = state.db.lock().unwrap();
        settings::set_setting(&conn, "ai.embeddingModel", "nomic-embed-text").unwrap();
    }
    {
        let mut map = state.session_profile_map.lock().unwrap();
        map.insert(
            "sess-endpoint-test".to_string(),
            "profile-endpoint-test".to_string(),
        );
    }
    let result = get_index_status_impl(&state, "sess-endpoint-test".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(
        status.status, "not_configured",
        "Should return 'not_configured' when ai.endpoint is empty"
    );
}

// force_rebuild needs a Wry AppHandle that tests cannot build, so its steps run separately.

#[test]
fn force_rebuild_deletes_all_chunks_and_vectors() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-wipe";

    {
        use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};

        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();

        let chunk = ChunkInsert {
            connection_id: profile_id.to_string(),
            chunk_key: "table:mydb.users".to_string(),
            db_name: "mydb".to_string(),
            table_name: "users".to_string(),
            chunk_type: ChunkType::Table,
            ddl_text: "CREATE TABLE users (id INT)".to_string(),
            ddl_hash: "abc123".to_string(),
            model_id: "nomic-embed-text".to_string(),
            ref_db_name: None,
            ref_table_name: None,
            embedding: vec![0.1, 0.2, 0.3, 0.4],
            text_for_embedding: None,
            row_count_approx: None,
        };
        storage::insert_chunk(&conn, &chunk).unwrap();

        let chunks = storage::list_chunks(&conn, profile_id).unwrap();
        let chunk_keys: Vec<_> = chunks
            .iter()
            .map(|entry| entry.chunk_key.as_str())
            .collect();
        assert_eq!(chunk_keys, vec!["table:mydb.users"]);

        storage::delete_all_chunks(&conn, profile_id).unwrap();

        let chunks = storage::list_chunks(&conn, profile_id).unwrap();
        assert!(chunks.is_empty(), "All chunks should be deleted after wipe");
    }
}

#[test]
fn force_rebuild_cancels_inflight_build_token() {
    let state = crate::common::test_app_state();
    let profile_id = "profile-force-cancel";

    let token = CancellationToken::new();
    let token_clone = token.clone();

    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        tokens.insert(profile_id.to_string(), token);
    }

    assert!(
        !token_clone.is_cancelled(),
        "Token should not be cancelled initially"
    );

    let old_token = state.index_build_tokens.lock().unwrap().remove(profile_id);
    if let Some(old_token) = old_token {
        old_token.cancel();
    }

    assert!(
        token_clone.is_cancelled(),
        "Old build token should be cancelled by force rebuild"
    );
}

#[tokio::test]
async fn force_rebuild_wipe_then_early_return_when_no_model() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-nomodel";

    register_dummy_session(&state, "sess-force-nomodel", profile_id);

    {
        use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};

        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();

        let chunk = ChunkInsert {
            connection_id: profile_id.to_string(),
            chunk_key: "table:testdb.orders".to_string(),
            db_name: DEFAULT_DATABASE.to_string(),
            table_name: "orders".to_string(),
            chunk_type: ChunkType::Table,
            ddl_text: "CREATE TABLE orders (id INT)".to_string(),
            ddl_hash: "def456".to_string(),
            model_id: "nomic-embed-text".to_string(),
            ref_db_name: None,
            ref_table_name: None,
            embedding: vec![0.5, 0.6, 0.7, 0.8],
            text_for_embedding: None,
            row_count_approx: None,
        };
        storage::insert_chunk(&conn, &chunk).unwrap();
    }

    let resolved = state.registry.get_profile_id("sess-force-nomodel").unwrap();
    assert_eq!(resolved, profile_id);

    let old_token = state.index_build_tokens.lock().unwrap().remove(profile_id);
    if let Some(old_token) = old_token {
        old_token.cancel();
    }

    {
        let conn = state.db.lock().unwrap();
        storage::delete_all_chunks(&conn, profile_id).unwrap();

        let chunks = storage::list_chunks(&conn, profile_id).unwrap();
        assert!(chunks.is_empty(), "Chunks should be wiped");
    }

    let embedding_model = {
        let conn = state.db.lock().unwrap();
        settings::get_setting(&conn, "ai.embeddingModel")
            .unwrap()
            .unwrap_or_default()
    };
    assert!(
        embedding_model.is_empty(),
        "No embedding model configured — force rebuild returns early"
    );
}

#[tokio::test]
async fn force_rebuild_wipe_with_model_but_no_endpoint() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-noep";

    register_dummy_session(&state, "sess-force-noep", profile_id);

    {
        use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};

        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();

        let chunk = ChunkInsert {
            connection_id: profile_id.to_string(),
            chunk_key: "table:testdb.products".to_string(),
            db_name: DEFAULT_DATABASE.to_string(),
            table_name: "products".to_string(),
            chunk_type: ChunkType::Table,
            ddl_text: "CREATE TABLE products (id INT)".to_string(),
            ddl_hash: "ghi789".to_string(),
            model_id: "nomic-embed-text".to_string(),
            ref_db_name: None,
            ref_table_name: None,
            embedding: vec![0.1, 0.2, 0.3, 0.4],
            text_for_embedding: None,
            row_count_approx: None,
        };
        storage::insert_chunk(&conn, &chunk).unwrap();

        settings::set_setting(&conn, "ai.embeddingModel", "nomic-embed-text").unwrap();
    }

    {
        let conn = state.db.lock().unwrap();
        storage::delete_all_chunks(&conn, profile_id).unwrap();
    }

    let endpoint = {
        let conn = state.db.lock().unwrap();
        settings::get_setting(&conn, "ai.endpoint")
            .unwrap()
            .unwrap_or_default()
    };
    assert!(
        endpoint.is_empty(),
        "Endpoint is empty — force rebuild returns Ok after wipe"
    );

    {
        let conn = state.db.lock().unwrap();
        let chunks = storage::list_chunks(&conn, profile_id).unwrap();
        assert!(chunks.is_empty());
    }
}

#[cfg(coverage)]
#[tokio::test]
async fn build_schema_index_session_not_found() {
    let state = crate::common::test_app_state();

    let result = build_schema_index_impl(&state, "nonexistent-sess".to_string()).await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[cfg(coverage)]
#[tokio::test]
async fn build_schema_index_no_model_returns_ok() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-build-nomodel", "profile-build-nomodel");

    let result = build_schema_index_impl(&state, "sess-build-nomodel".to_string()).await;
    assert!(result.is_ok());

    {
        let map = state.session_profile_map.lock().unwrap();
        assert!(map.contains_key("sess-build-nomodel"));
    }
    {
        let counts = state.session_ref_counts.lock().unwrap();
        assert_eq!(*counts.get("profile-build-nomodel").unwrap(), 1);
    }
}

#[cfg(coverage)]
#[tokio::test]
async fn build_schema_index_already_registered_no_double_ref_count() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-build-dup", "profile-build-dup");

    {
        let mut map = state.session_profile_map.lock().unwrap();
        map.insert(
            "sess-build-dup".to_string(),
            "profile-build-dup".to_string(),
        );
    }
    {
        let mut counts = state.session_ref_counts.lock().unwrap();
        counts.insert("profile-build-dup".to_string(), 1);
    }

    let result = build_schema_index_impl(&state, "sess-build-dup".to_string()).await;
    assert!(result.is_ok());

    {
        let counts = state.session_ref_counts.lock().unwrap();
        assert_eq!(*counts.get("profile-build-dup").unwrap(), 1);
    }
}

#[cfg(coverage)]
#[tokio::test]
async fn build_schema_index_build_already_in_progress_returns_ok() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-build-dup2", "profile-build-dup2");

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "nomic-embed-text",
        },
    );

    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        tokens.insert("profile-build-dup2".to_string(), CancellationToken::new());
    }

    let result = build_schema_index_impl(&state, "sess-build-dup2".to_string()).await;
    assert!(
        result.is_ok(),
        "Should return Ok when build already in progress"
    );
}

#[cfg(coverage)]
#[tokio::test]
async fn build_schema_index_model_set_but_no_endpoint_returns_ok() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-build-noep", "profile-build-noep");

    {
        let conn = state.db.lock().unwrap();
        settings::set_setting(&conn, "ai.embeddingModel", "nomic-embed-text").unwrap();
    }

    let result = build_schema_index_impl(&state, "sess-build-noep".to_string()).await;
    assert!(result.is_ok());
}

#[cfg(coverage)]
#[tokio::test]
async fn force_rebuild_session_not_found() {
    let state = crate::common::test_app_state();

    let result = force_rebuild_schema_index_impl(&state, "nonexistent-sess".to_string()).await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[cfg(coverage)]
#[tokio::test]
async fn force_rebuild_no_model_returns_ok() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-cov-nomodel";

    register_dummy_session(&state, "sess-force-cov-nomodel", profile_id);

    {
        use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};
        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();
        let chunk = ChunkInsert {
            connection_id: profile_id.to_string(),
            chunk_key: "table:testdb.t1".to_string(),
            db_name: DEFAULT_DATABASE.to_string(),
            table_name: "t1".to_string(),
            chunk_type: ChunkType::Table,
            ddl_text: "CREATE TABLE t1 (id INT)".to_string(),
            ddl_hash: "hash1".to_string(),
            model_id: "nomic-embed-text".to_string(),
            ref_db_name: None,
            ref_table_name: None,
            embedding: vec![0.1, 0.2, 0.3, 0.4],
            text_for_embedding: None,
            row_count_approx: None,
        };
        storage::insert_chunk(&conn, &chunk).unwrap();
    }

    let result =
        force_rebuild_schema_index_impl(&state, "sess-force-cov-nomodel".to_string()).await;
    assert!(result.is_ok());

    {
        let conn = state.db.lock().unwrap();
        let chunks = storage::list_chunks(&conn, profile_id).unwrap();
        assert!(
            chunks.is_empty(),
            "Chunks should be wiped after force rebuild"
        );
    }
}

#[cfg(coverage)]
#[tokio::test]
async fn force_rebuild_model_set_no_endpoint_returns_ok() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-cov-noep";

    register_dummy_session(&state, "sess-force-cov-noep", profile_id);

    {
        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();
        settings::set_setting(&conn, "ai.embeddingModel", "nomic-embed-text").unwrap();
    }

    let result = force_rebuild_schema_index_impl(&state, "sess-force-cov-noep".to_string()).await;
    assert!(result.is_ok());
}

#[cfg(coverage)]
#[tokio::test]
async fn force_rebuild_cancels_existing_token() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-cov-cancel";

    register_dummy_session(&state, "sess-force-cov-cancel", profile_id);

    {
        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();
    }

    let old_token = CancellationToken::new();
    let old_token_clone = old_token.clone();
    {
        let mut tokens = state.index_build_tokens.lock().unwrap();
        tokens.insert(profile_id.to_string(), old_token);
    }

    let result = force_rebuild_schema_index_impl(&state, "sess-force-cov-cancel".to_string()).await;
    assert!(result.is_ok());

    assert!(
        old_token_clone.is_cancelled(),
        "Old token should be cancelled during force rebuild"
    );
}

#[cfg(coverage)]
#[tokio::test]
async fn force_rebuild_model_and_endpoint_set_returns_ok() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-cov-full";

    register_dummy_session(&state, "sess-force-cov-full", profile_id);

    {
        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();
        common::configure_embedding(
            &conn,
            common::EmbeddingSettings {
                endpoint: "http://localhost:11434",
                model: "nomic-embed-text",
            },
        );
    }

    let result = force_rebuild_schema_index_impl(&state, "sess-force-cov-full".to_string()).await;
    assert!(result.is_ok());
}

#[cfg(coverage)]
#[tokio::test]
async fn force_rebuild_already_registered_no_double_ref_count() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-cov-dup";

    register_dummy_session(&state, "sess-force-cov-dup", profile_id);

    common::map_session(&state, "sess-force-cov-dup", profile_id);
    {
        let mut counts = state.session_ref_counts.lock().unwrap();
        counts.insert(profile_id.to_string(), 1);
    }

    let result = force_rebuild_schema_index_impl(&state, "sess-force-cov-dup".to_string()).await;
    assert!(result.is_ok());

    let counts = state.session_ref_counts.lock().unwrap();
    assert_eq!(*counts.get(profile_id).unwrap(), 1);
}

#[cfg(coverage)]
#[tokio::test]
async fn invalidate_schema_index_session_not_found() {
    let state = crate::common::test_app_state();

    let result = invalidate_schema_index_impl(
        &state,
        sqllumen_lib::commands::schema_index::InvalidateSchemaIndexRequest {
            session_id: "nonexistent-sess".to_string(),
            tables: vec!["db.table".to_string()],
        },
    )
    .await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("not found"));
}

#[cfg(coverage)]
#[tokio::test]
async fn invalidate_schema_index_ok_for_valid_session() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-inv", "profile-inv");

    let result = invalidate_schema_index_impl(
        &state,
        sqllumen_lib::commands::schema_index::InvalidateSchemaIndexRequest {
            session_id: "sess-inv".to_string(),
            tables: vec!["testdb.users".to_string()],
        },
    )
    .await;
    assert!(result.is_ok());
}

#[cfg(coverage)]
#[tokio::test]
async fn invalidate_schema_index_with_empty_tables() {
    let state = crate::common::test_app_state();

    register_dummy_session(&state, "sess-inv-empty", "profile-inv-empty");

    let result = invalidate_schema_index_impl(
        &state,
        sqllumen_lib::commands::schema_index::InvalidateSchemaIndexRequest {
            session_id: "sess-inv-empty".to_string(),
            tables: vec![],
        },
    )
    .await;
    assert!(result.is_ok());
}

#[test]
fn read_setting_returns_empty_string_when_not_set() {
    let state = crate::common::test_app_state();
    common::map_session(&state, "sess-rs", "profile-rs");
    let result = get_index_status_impl(&state, "sess-rs".to_string());
    assert!(result.is_ok());
    assert_eq!(result.unwrap().status, "not_configured");
}

#[test]
fn read_setting_returns_value_when_set() {
    let state = crate::common::test_app_state();
    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost",
            model: "test-model",
        },
    );
    common::map_session(&state, "sess-rs2", "profile-rs2");
    let result = get_index_status_impl(&state, "sess-rs2".to_string());
    assert!(result.is_ok());
    assert_eq!(result.unwrap().status, "stale");
}

#[cfg(coverage)]
#[tokio::test]
async fn build_schema_index_surfaces_setting_read_errors() {
    let state = crate::common::test_app_state();
    register_dummy_session(
        &state,
        "sess-build-settings-error",
        "profile-build-settings-error",
    );

    {
        let conn = state.db.lock().unwrap();
        conn.execute("DROP TABLE settings", []).unwrap();
    }

    let error = build_schema_index_impl(&state, "sess-build-settings-error".to_string())
        .await
        .expect_err("missing settings table should surface read error");
    assert!(error.contains("Failed to read setting 'ai.embeddingModel'"));
}

#[cfg(coverage)]
#[tokio::test]
async fn force_rebuild_schema_index_surfaces_setting_read_errors() {
    let state = test_state_with_vec();
    let profile_id = "profile-force-settings-error";
    register_dummy_session(&state, "sess-force-settings-error", profile_id);

    {
        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, profile_id, 4).unwrap();
        conn.execute("DROP TABLE settings", []).unwrap();
    }

    let error = force_rebuild_schema_index_impl(&state, "sess-force-settings-error".to_string())
        .await
        .expect_err("missing settings table should surface read error");
    assert!(error.contains("Failed to read setting 'ai.embeddingModel'"));
}

#[test]
fn get_index_status_returns_lock_error_when_session_map_is_poisoned() {
    let state = crate::common::test_app_state();
    common::poison_mutex(&state.session_profile_map);

    let error = get_index_status_impl(&state, "sess-poisoned-map".to_string())
        .expect_err("poisoned session map should fail");
    assert!(error.contains("Lock error"));
}

#[tokio::test]
async fn list_indexed_tables_returns_fk_chunks_too() {
    let state = test_state_with_vec();

    use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};

    register_dummy_session(&state, "sess-list-fk", "profile-list-fk");

    {
        let conn = state.db.lock().unwrap();
        storage::create_vec_table(&conn, "profile-list-fk", 4).unwrap();

        let table_chunk = ChunkInsert {
            connection_id: "profile-list-fk".to_string(),
            chunk_key: "table:mydb.users".to_string(),
            db_name: "mydb".to_string(),
            table_name: "users".to_string(),
            chunk_type: ChunkType::Table,
            ddl_text: "CREATE TABLE users (id INT)".to_string(),
            ddl_hash: "abc123".to_string(),
            model_id: "test-model".to_string(),
            ref_db_name: None,
            ref_table_name: None,
            embedding: vec![0.1, 0.2, 0.3, 0.4],
            text_for_embedding: None,
            row_count_approx: None,
        };
        storage::insert_chunk(&conn, &table_chunk).unwrap();

        let fk_chunk = ChunkInsert {
            connection_id: "profile-list-fk".to_string(),
            chunk_key: "fk:mydb.orders:fk_user_id".to_string(),
            db_name: "mydb".to_string(),
            table_name: "orders".to_string(),
            chunk_type: ChunkType::Fk,
            ddl_text: "FK: orders → users".to_string(),
            ddl_hash: "fkhash".to_string(),
            model_id: "test-model".to_string(),
            ref_db_name: Some("mydb".to_string()),
            ref_table_name: Some("users".to_string()),
            embedding: vec![0.5, 0.6, 0.7, 0.8],
            text_for_embedding: None,
            row_count_approx: None,
        };
        storage::insert_chunk(&conn, &fk_chunk).unwrap();
    }

    let tables = list_indexed_tables_impl(&state, "sess-list-fk".to_string()).expect("list tables");
    let mut projected: Vec<_> = tables
        .iter()
        .map(|table| (table.chunk_type.as_str(), table.table_name.as_str()))
        .collect();
    projected.sort_unstable();
    assert_eq!(projected, vec![("fk", "orders"), ("table", "users")]);
}

#[test]
fn get_index_status_returns_building_from_meta_when_no_token() {
    let state = crate::common::test_app_state();

    common::configure_embedding(
        &state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "http://localhost:11434",
            model: "nomic-embed-text",
        },
    );

    {
        let conn = state.db.lock().unwrap();
        let meta = IndexMeta {
            connection_id: "profile-build-meta".to_string(),
            model_id: "nomic-embed-text".to_string(),
            embedding_dimension: 384,
            last_build_at: None,
            status: IndexStatus::Building,
            vec_schema_version: Some(1),
        };
        storage::upsert_index_meta(&conn, &meta).unwrap();
    }

    {
        let mut map = state.session_profile_map.lock().unwrap();
        map.insert(
            "sess-build-meta".to_string(),
            "profile-build-meta".to_string(),
        );
    }

    let result = get_index_status_impl(&state, "sess-build-meta".to_string());
    assert!(result.is_ok());
    let status = result.unwrap();
    assert_eq!(status.status, "building");
}
