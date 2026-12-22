use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use sqllumen_lib::ai_memory::backfill::{BACKFILL_BATCH_SIZE, start_backfill};
use sqllumen_lib::ai_memory::embed::embed_single_memory;
use sqllumen_lib::ai_memory::read_embedding_config;
use sqllumen_lib::ai_memory::reembed::reembed_memories_impl;
use sqllumen_lib::ai_memory::storage;
use sqllumen_lib::ai_memory::types::{
    MemoryReembedProgress, MemoryScope, MemorySource, MemoryType, MemoryWrite,
};
use sqllumen_lib::commands::ai_memory::{
    MoveMemoryRequest, SaveMemoryRequest, SearchMemoriesRequest, UpdateMemoryRequest,
    list_connection_memories_impl, list_global_memories_impl, list_group_memories_impl,
    move_memory_full, reembed_all_scopes, save_memory_full, search_session_memories,
    update_memory_full,
};
use sqllumen_lib::db::connection_groups::insert_group;
use sqllumen_lib::db::connections::insert_connection;
use sqllumen_lib::state::AppState;

use crate::common;
use crate::common::mock_http::{
    CHAT_COMPLETIONS_PATH, EMBEDDINGS_PATH, mount_json, post_route, server_endpoint,
};
use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until};
use wiremock::{MockServer, Request, ResponseTemplate};

const SESSION_ID: &str = "session-1";
const EMBEDDING_STATUS_FAILURE: u16 = 500;

struct MemoryFixture {
    state: AppState,
    connection_id: String,
    group_id: String,
}

async fn embeddings_server() -> MockServer {
    let server = MockServer::start().await;
    mount_json(
        &server,
        EMBEDDINGS_PATH,
        json!({
            "data": [{ "embedding": [1.0, 0.0, 0.0, 0.0], "index": 0 }]
        }),
    )
    .await;
    server
}

async fn failing_embeddings_server() -> MockServer {
    let server = MockServer::start().await;
    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(EMBEDDING_STATUS_FAILURE).set_body_string("down"))
        .mount(&server)
        .await;
    server
}

fn memory_fixture(server: &MockServer) -> MemoryFixture {
    sqllumen_lib::init_sqlite_vec();
    let state = common::test_app_state();
    let conn = state.db.lock().expect("db lock");
    let group_id = insert_group(&conn, "Team").expect("group");
    let connection_id = insert_connection(
        &conn,
        &common::new_connection_data("Primary", Some(group_id.clone())),
    )
    .expect("connection");
    let endpoint = server_endpoint(server, CHAT_COMPLETIONS_PATH);
    common::configure_embedding(
        &conn,
        common::EmbeddingSettings {
            endpoint: &endpoint,
            model: "test-model",
        },
    );
    drop(conn);
    common::map_session(&state, SESSION_ID, &connection_id);
    MemoryFixture {
        state,
        connection_id,
        group_id,
    }
}

fn save_request(content: &str, scope: MemoryScope) -> SaveMemoryRequest {
    SaveMemoryRequest {
        session_id: Some(SESSION_ID.to_string()),
        connection_id: None,
        group_id: None,
        content: content.to_string(),
        scope,
        memory_type: None,
        summary: None,
    }
}

#[tokio::test]
async fn saving_embeds_each_scope_with_a_single_http_call() {
    let server = embeddings_server().await;
    let fixture = memory_fixture(&server);

    for scope in [
        MemoryScope::Connection,
        MemoryScope::Group,
        MemoryScope::Global,
    ] {
        save_memory_full(&fixture.state, &save_request("orders are archived", scope))
            .await
            .expect("save succeeds");
    }

    let requests = server.received_requests().await.expect("requests");
    assert_eq!(
        requests.len(),
        3,
        "each save must make exactly 1 embedding HTTP call (no extra dimension probe)"
    );

    let connection_memories =
        list_connection_memories_impl(&fixture.state, &fixture.connection_id).expect("list");
    let group_memories = list_group_memories_impl(&fixture.state, &fixture.group_id).expect("list");
    let global_memories = list_global_memories_impl(&fixture.state).expect("list");
    let contents = |memories: Vec<sqllumen_lib::ai_memory::types::AiMemory>| {
        memories
            .into_iter()
            .map(|memory| memory.content)
            .collect::<Vec<_>>()
    };
    assert_eq!(contents(connection_memories), vec!["orders are archived"]);
    assert_eq!(contents(group_memories), vec!["orders are archived"]);
    assert_eq!(contents(global_memories), vec!["orders are archived"]);
}

#[tokio::test]
async fn a_failed_or_missing_embedding_still_keeps_the_saved_row() {
    let server = failing_embeddings_server().await;
    let fixture = memory_fixture(&server);

    let saved = save_memory_full(
        &fixture.state,
        &save_request("keeps row on embed failure", MemoryScope::Connection),
    )
    .await
    .expect("save must succeed best-effort even when embedding endpoint fails");

    assert_eq!(saved.content, "keeps row on embed failure");
    let remaining =
        list_connection_memories_impl(&fixture.state, &fixture.connection_id).expect("list");
    assert_eq!(remaining, vec![saved]);
    assert_refresh_failure(&fixture, &refresh_data()["failed"]).await;
}

fn refresh_data() -> Value {
    serde_json::from_str(include_str!("../fixtures/assistant/memory-refresh.json")).unwrap()
}

async fn assert_refresh_failure(fixture: &MemoryFixture, expected: &Value) {
    let reports = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&reports);
    let error = reembed_memories_impl(&fixture.state, &fixture.connection_id, move |progress| {
        sink.lock().unwrap().push(progress);
    })
    .await
    .expect_err("refresh must report failure");
    assert_eq!(error, *expected);
    let mut events = refresh_data()["progress"].take();
    for event in events.as_array_mut().unwrap() {
        event["ownerKey"] = json!(fixture.connection_id);
    }
    events[1]["error"] = expected.clone();
    assert_eq!(json!(*reports.lock().unwrap()), events);
}

#[tokio::test]
async fn refresh_rejects_invalid_vectors_without_removing_the_note() {
    const CONTENT: &str = "Invoices are archived";
    let data = refresh_data();
    for case in [&data["empty"], &data["extra"]] {
        let server = MockServer::start().await;
        mount_json(&server, EMBEDDINGS_PATH, case["response"].clone()).await;
        let fixture = memory_fixture(&server);
        let state = &fixture.state;
        let request = save_request(CONTENT, MemoryScope::Connection);
        let saved = sqllumen_lib::commands::ai_memory::save_memory_impl(state, &request).unwrap();
        let config = read_embedding_config(&state.db.lock().unwrap()).unwrap();
        let error = embed_single_memory(state, &config, &saved)
            .await
            .unwrap_err();
        assert_eq!(error, case["saveError"]);
        assert_refresh_failure(&fixture, &case["refreshError"]).await;
        let remaining = list_connection_memories_impl(state, &fixture.connection_id).unwrap();
        assert_eq!(remaining, vec![saved]);
    }
}

#[tokio::test]
async fn refresh_reports_missing_configuration_before_contacting_the_server() {
    const CONTENT: &str = "Archived orders";
    let server = MockServer::start().await;
    let fixture = memory_fixture(&server);
    common::configure_embedding(
        &fixture.state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: "",
            model: "",
        },
    );
    let request = save_request(CONTENT, MemoryScope::Connection);
    save_memory_full(&fixture.state, &request).await.unwrap();
    assert_refresh_failure(&fixture, &refresh_data()["unconfigured"]).await;
    assert!(server.received_requests().await.unwrap().is_empty());
}

#[tokio::test]
async fn a_changed_embedding_dimension_keeps_the_note_until_the_index_is_rebuilt() {
    use sqllumen_lib::ai_memory::storage::ensure_vec_table;
    use sqllumen_lib::commands::ai_memory::save_memory_impl;

    const OLD_DIMENSION: usize = 2;
    const CONTENT: &str = "Archived invoices";
    let server = embeddings_server().await;
    let fixture = memory_fixture(&server);
    let state = &fixture.state;
    let request = save_request(CONTENT, MemoryScope::Connection);
    let saved = save_memory_impl(state, &request).unwrap();
    let config = {
        let connection = state.db.lock().unwrap();
        ensure_vec_table(&connection, &fixture.connection_id, OLD_DIMENSION).unwrap();
        read_embedding_config(&connection).unwrap()
    };
    assert!(embed_single_memory(state, &config, &saved).await.is_err());
    let remaining = list_connection_memories_impl(state, &fixture.connection_id).unwrap();
    assert_eq!(remaining, vec![saved.clone()]);
    reembed_memories_impl(state, &fixture.connection_id, |_| {})
        .await
        .unwrap();
    embed_single_memory(state, &config, &saved).await.unwrap();
}

#[tokio::test]
async fn updating_and_moving_preserve_id_and_reembed_at_target_scope() {
    let server = embeddings_server().await;
    let fixture = memory_fixture(&server);
    let saved = save_memory_full(
        &fixture.state,
        &save_request("move me", MemoryScope::Connection),
    )
    .await
    .expect("save succeeds");

    let edited = update_memory_full(
        &fixture.state,
        &UpdateMemoryRequest {
            memory_id: saved.id,
            scope: None,
            group_id: None,
            connection_id: None,
            memory_type: Some(MemoryType::Gotcha),
            summary: Some("Edited hook".to_string()),
            content: Some("Edited content".to_string()),
        },
    )
    .await
    .expect("update succeeds");
    assert_eq!(edited.id, saved.id);
    assert_eq!(edited.memory_type, MemoryType::Gotcha);
    assert_eq!(edited.summary, "Edited hook");

    let moved = move_memory_full(
        &fixture.state,
        &MoveMemoryRequest {
            memory_id: saved.id,
            from_scope: MemoryScope::Connection,
            to_scope: MemoryScope::Global,
            from_group_id: None,
            from_connection_id: Some(fixture.connection_id.clone()),
            to_group_id: None,
            to_connection_id: None,
        },
    )
    .await
    .expect("move succeeds");

    assert_eq!(moved.id, saved.id);
    assert_eq!(moved.content, "Edited content");
    assert_eq!(moved.scope, MemoryScope::Global);
    let left_behind =
        list_connection_memories_impl(&fixture.state, &fixture.connection_id).expect("list");
    assert!(left_behind.is_empty());
}

#[tokio::test]
async fn searching_returns_saved_memories_for_the_session() {
    let server = embeddings_server().await;
    let fixture = memory_fixture(&server);
    save_memory_full(
        &fixture.state,
        &save_request("invoices live in billing", MemoryScope::Group),
    )
    .await
    .expect("save succeeds");

    let found = search_session_memories(
        &fixture.state,
        &SearchMemoriesRequest {
            session_id: SESSION_ID.to_string(),
            query: "where are invoices".to_string(),
            limit: 5,
        },
    )
    .await
    .expect("search succeeds");

    let found_contents: Vec<_> = found.into_iter().map(|memory| memory.content).collect();
    assert_eq!(found_contents, vec!["invoices live in billing"]);
}

#[tokio::test]
async fn re_embedding_reports_progress_for_every_scope() {
    let server = embeddings_server().await;
    let fixture = memory_fixture(&server);
    save_memory_full(
        &fixture.state,
        &save_request("re-embed me", MemoryScope::Connection),
    )
    .await
    .expect("save succeeds");
    let reported: Arc<Mutex<Vec<MemoryReembedProgress>>> = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&reported);

    reembed_all_scopes(&fixture.state, move |progress| {
        sink.lock().expect("progress lock").push(progress);
    })
    .await
    .expect("re-embed succeeds");

    let reported = reported.lock().expect("progress lock");
    let reported_owners: Vec<&str> = reported
        .iter()
        .map(|progress| progress.owner_key.as_str())
        .collect();
    assert!(reported_owners.contains(&"global"));
    assert!(reported_owners.contains(&fixture.connection_id.as_str()));
}

fn embedding_inputs(request: &Request) -> usize {
    let body: Value = request.body_json().expect("embedding request body");
    body["input"].as_array().expect("input list").len()
}

async fn embeddings_server_for_any_batch() -> MockServer {
    let server = MockServer::start().await;
    post_route(EMBEDDINGS_PATH)
        .respond_with(|request: &Request| {
            let vectors: Vec<Value> = (0..embedding_inputs(request))
                .map(|index| json!({ "embedding": [1.0, 0.0, 0.0, 0.0], "index": index }))
                .collect();
            ResponseTemplate::new(200).set_body_json(json!({ "data": vectors }))
        })
        .mount(&server)
        .await;
    server
}

async fn batch_sizes(server: &MockServer) -> Vec<usize> {
    let requests = server.received_requests().await.expect("requests");
    requests.iter().map(embedding_inputs).collect()
}

fn save_without_vectors(fixture: &MemoryFixture, count: usize) {
    let conn = fixture.state.db.lock().expect("db lock");
    for index in 0..count {
        let content = format!("Offline note {index}");
        let write = MemoryWrite {
            owner: sqllumen_lib::ai_memory::types::MemoryOwner::connection(&fixture.connection_id),
            memory_type: MemoryType::Domain,
            summary: &content,
            content: &content,
            source: MemorySource::Manual,
        };
        storage::insert_memory(&conn, &write).expect("insert memory");
    }
}

fn missing_vectors(fixture: &MemoryFixture) -> Vec<i64> {
    let conn = fixture.state.db.lock().expect("db lock");
    storage::list_memory_ids_without_vectors(&conn).expect("missing vectors")
}

#[tokio::test]
async fn a_successful_write_embeds_older_memories_in_bounded_batches() {
    let server = embeddings_server_for_any_batch().await;
    let fixture = memory_fixture(&server);
    save_without_vectors(&fixture, BACKFILL_BATCH_SIZE + 1);

    let request = save_request("Endpoint is back", MemoryScope::Global);
    save_memory_full(&fixture.state, &request).await.unwrap();

    assert!(
        wait_until(BACKGROUND_WORK_DEADLINE, || missing_vectors(&fixture)
            .is_empty())
        .await
    );
    assert_eq!(batch_sizes(&server).await, [1, BACKFILL_BATCH_SIZE, 1]);
}

#[tokio::test]
async fn a_backfill_stops_at_the_first_failed_batch_and_a_failed_write_starts_none() {
    let server = MockServer::start().await;
    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(503).set_body_string("unavailable"))
        .mount(&server)
        .await;
    let fixture = memory_fixture(&server);
    save_without_vectors(&fixture, BACKFILL_BATCH_SIZE * 2);

    start_backfill(&fixture.state)
        .expect("vectors are missing")
        .await
        .unwrap();
    assert_eq!(batch_sizes(&server).await, [BACKFILL_BATCH_SIZE]);

    let request = save_request("Still offline", MemoryScope::Global);
    save_memory_full(&fixture.state, &request).await.unwrap();
    assert!(fixture.state.memory_vector_rebuild.try_lock().is_ok());
    assert_eq!(batch_sizes(&server).await, [BACKFILL_BATCH_SIZE, 1]);
}

#[tokio::test]
async fn overlapping_backfills_embed_each_memory_once() {
    let server = embeddings_server_for_any_batch().await;
    let fixture = memory_fixture(&server);
    save_without_vectors(&fixture, 2);

    let running = fixture.state.memory_vector_rebuild.lock().await;
    let skipped = start_backfill(&fixture.state).expect("vectors are missing");
    skipped.await.unwrap();
    assert_eq!(batch_sizes(&server).await, Vec::<usize>::new());
    drop(running);

    let first = start_backfill(&fixture.state).expect("vectors are missing");
    let second = start_backfill(&fixture.state);
    first.await.unwrap();
    if let Some(second) = second {
        second.await.unwrap();
    }
    assert_eq!(batch_sizes(&server).await, [2]);
    assert!(start_backfill(&fixture.state).is_none());
}

fn edit_request(memory_id: i64) -> UpdateMemoryRequest {
    UpdateMemoryRequest {
        memory_id,
        scope: None,
        group_id: None,
        connection_id: None,
        memory_type: None,
        summary: None,
        content: None,
    }
}

#[tokio::test]
async fn an_edit_that_cannot_be_embedded_drops_only_an_outdated_vector() {
    let server = embeddings_server().await;
    let fixture = memory_fixture(&server);
    let state = &fixture.state;
    let request = save_request("Refunds take 14 days", MemoryScope::Connection);
    let saved = save_memory_full(state, &request).await.unwrap();
    let config = read_embedding_config(&state.db.lock().unwrap()).unwrap();
    server.reset().await;

    let new_type = UpdateMemoryRequest {
        memory_type: Some(MemoryType::Gotcha),
        ..edit_request(saved.id)
    };
    update_memory_full(state, &new_type).await.unwrap();
    assert_eq!(missing_vectors(&fixture), Vec::<i64>::new());

    let new_content = UpdateMemoryRequest {
        content: Some("Refunds take 30 days".to_string()),
        ..edit_request(saved.id)
    };
    update_memory_full(state, &new_content).await.unwrap();
    assert_eq!(missing_vectors(&fixture), vec![saved.id]);

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        json!({ "data": [{ "embedding": [1.0, 0.0, 0.0, 0.0], "index": 0 }] }),
    )
    .await;
    embed_single_memory(state, &config, &saved).await.unwrap();
    assert_eq!(missing_vectors(&fixture), vec![saved.id]);
}
