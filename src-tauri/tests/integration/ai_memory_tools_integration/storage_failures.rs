use super::*;
use sqllumen_lib::ai::tools::ToolOutcome;
use sqllumen_lib::commands::ai_memory::{
    DeleteMemoryRequest, MoveMemoryRequest, UpdateMemoryRequest, delete_memory_impl,
    list_connection_memories_impl, move_memory_full, update_memory_impl,
};

const UNAVAILABLE_TABLE: &str = "DROP TABLE ai_memories";
const MISSING_TABLE: &str = "no such table: ai_memories";
const READ_ONLY: &str = "attempt to write a readonly database";
const SUMMARY: &str = "Invoices";
const CONTENT: &str = "Use invoice date";
const REPLACEMENT: &str = "Use posting date";
const MEMORY_ID: i64 = 1;

fn pending_writes(fixture: &ToolFixture, id: i64) -> Vec<ToolInvocation> {
    let save = json!({"type": "domain", "summary": SUMMARY, "content": CONTENT});
    let edit = json!({"id": id, "content": REPLACEMENT});
    vec![
        fixture.invocation(SAVE_MEMORY_TOOL, save),
        fixture.invocation(EDIT_MEMORY_TOOL, edit),
        fixture.invocation(DELETE_MEMORY_TOOL, json!({"id": id})),
    ]
}

#[tokio::test]
async fn unavailable_storage_reports_failures_instead_of_empty_results() {
    let fixture = ToolFixture::new();
    let mut requests = pending_writes(&fixture, MEMORY_ID);
    requests.push(fixture.invocation(READ_MEMORY_TOOL, json!({"ids": [MEMORY_ID]})));
    requests.push(fixture.invocation(SEARCH_MEMORIES_TOOL, json!({"query": SUMMARY})));
    fixture
        .state
        .db
        .lock()
        .unwrap()
        .execute_batch(UNAVAILABLE_TABLE)
        .unwrap();
    let expected = ToolOutcome::ended(ToolStatus::Failed, MISSING_TABLE);
    for request in requests {
        assert_eq!(fixture.provider.execute(request).await, expected);
    }
    let state = &fixture.state;
    let delete = DeleteMemoryRequest {
        memory_id: MEMORY_ID,
        scope: None,
    };
    let edit = UpdateMemoryRequest {
        memory_id: MEMORY_ID,
        content: Some(REPLACEMENT.to_string()),
        memory_type: None,
        scope: None,
        group_id: None,
        connection_id: None,
        summary: None,
    };
    let relocation = MoveMemoryRequest {
        memory_id: MEMORY_ID,
        from_scope: MemoryScope::Global,
        to_scope: MemoryScope::Connection,
        from_group_id: None,
        from_connection_id: None,
        to_group_id: None,
        to_connection_id: Some(fixture.connection_id.clone()),
    };
    assert_eq!(
        delete_memory_impl(state, &delete).unwrap_err(),
        MISSING_TABLE
    );
    assert_eq!(
        update_memory_impl(state, &edit).err().as_deref(),
        Some(MISSING_TABLE)
    );
    assert_eq!(
        move_memory_full(state, &relocation).await.unwrap_err(),
        MISSING_TABLE
    );
    assert_eq!(
        list_connection_memories_impl(state, &fixture.connection_id).unwrap_err(),
        MISSING_TABLE
    );
}

#[tokio::test]
async fn read_only_storage_rejects_all_writes_without_losing_the_original_note() {
    let fixture = ToolFixture::new();
    let state = &fixture.state;
    let saved = fixture
        .run_json(
            SAVE_MEMORY_TOOL,
            json!({
                "type": "domain", "summary": SUMMARY, "content": CONTENT
            }),
        )
        .await;
    let id = saved["id"].as_i64().unwrap();
    let list = || list_connection_memories_impl(state, &fixture.connection_id).unwrap();
    let original = list();
    state
        .db
        .lock()
        .unwrap()
        .pragma_update(None, "query_only", true)
        .unwrap();
    let expected = ToolOutcome::ended(ToolStatus::Failed, READ_ONLY);
    for request in pending_writes(&fixture, id) {
        assert_eq!(fixture.provider.execute(request).await, expected);
    }
    assert_eq!(list(), original);
    {
        const DIMENSION: usize = 4;
        let connection = state.db.lock().unwrap();
        connection.pragma_update(None, "query_only", false).unwrap();
        storage::ensure_vec_table(&connection, &fixture.connection_id, DIMENSION).unwrap();
        connection.pragma_update(None, "query_only", true).unwrap();
    }
    let delete = fixture.invocation(DELETE_MEMORY_TOOL, json!({"id": id}));
    assert_eq!(fixture.provider.execute(delete).await, expected);
    assert_eq!(list(), original);
}

#[tokio::test]
async fn explicit_search_falls_back_to_text_when_automatic_recall_is_offline() {
    let fixture = ToolFixture::new();
    let seeded = fixture.seed_scoped_memories();
    let server = wiremock::MockServer::start().await;
    let endpoint =
        common::mock_http::server_endpoint(&server, common::mock_http::CHAT_COMPLETIONS_PATH);
    common::configure_embedding(
        &fixture.state.db.lock().unwrap(),
        common::EmbeddingSettings {
            endpoint: &endpoint,
            model: "offline",
        },
    );
    const QUERY: &str = "bookings";
    let recall = MemoryRecallRequest {
        session: fixture.session.clone(),
        question: QUERY.to_string(),
        exclude_ids: Vec::new(),
    };
    assert!(fixture.provider.recall(recall).await.is_empty());
    let search = fixture.invocation(SEARCH_MEMORIES_TOOL, json!({"query": QUERY}));
    let found = fixture.provider.execute(search).await;
    assert_eq!(found.status, ToolStatus::Completed);
    assert_eq!(found.evidence, vec![format!("memory:{}", seeded.group_id)]);
}
