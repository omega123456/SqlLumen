use super::*;

fn seed_recall_state(endpoint: &str) -> (Arc<AppState>, ConnectedSessionId) {
    let state = Arc::new(common::test_app_state());
    let connection_id = {
        let conn = state.db.lock().unwrap();
        let cid =
            insert_connection(&conn, &common::new_connection_data("Analytics", None)).unwrap();
        common::configure_embedding(
            &conn,
            common::EmbeddingSettings {
                endpoint,
                model: "embed-v1",
            },
        );
        let mem_id = storage::insert_memory(
            &conn,
            &MemoryWrite {
                owner: MemoryOwner::connection(&cid),
                memory_type: MemoryType::Domain,
                summary: "Valid bookings rule",
                content: "Exclude cancelled bookings",
                source: MemorySource::Manual,
            },
        )
        .unwrap();
        let table = storage::ensure_vec_table(&conn, &cid, 4).unwrap();
        insert_memory_vector_or_panic(
            &conn,
            &table,
            MemoryVector {
                memory_id: mem_id,
                embedding: &[1.0, 0.0, 0.0, 0.0],
            },
        );
        cid
    };
    let session = state.assistant.open_session(ConnectedSessionInfo {
        connection_id: connection_id.clone(),
        profile_id: connection_id,
        label: "Analytics".to_string(),
    });
    (state, session)
}

#[tokio::test]
async fn memory_provider_recall_deduplicates_excluded_ids() {
    sqllumen_lib::init_sqlite_vec();
    let embed_server = wiremock::MockServer::start().await;
    common::mock_http::mount_json(
        &embed_server,
        common::mock_http::EMBEDDINGS_PATH,
        json!({ "data": [{ "embedding": [1.0, 0.0, 0.0, 0.0], "index": 0 }] }),
    )
    .await;
    let endpoint =
        common::mock_http::server_endpoint(&embed_server, common::mock_http::CHAT_COMPLETIONS_PATH);
    let (state, session) = seed_recall_state(&endpoint);
    let memory_provider = MemoryProvider::shared(&state);

    let first = memory_provider
        .recall(MemoryRecallRequest {
            session: session.clone(),
            question: "How many bookings yesterday?".to_string(),
            exclude_ids: vec![],
        })
        .await;
    assert_eq!(first.len(), 1);
    let second = memory_provider
        .recall(MemoryRecallRequest {
            session,
            question: "How many bookings yesterday?".to_string(),
            exclude_ids: vec![first[0].id],
        })
        .await;
    assert!(second.is_empty());
}

#[tokio::test]
async fn memory_write_cap_hook_denies_fourth_write_in_single_turn() {
    let harness = AssistantHarness::new();
    let state = Arc::new(common::test_app_state());
    let memory_provider = Arc::new(MemoryProvider::shared(&state));
    harness
        .runtime
        .register_provider(memory_provider as Arc<dyn CapabilityProvider>);

    let key = harness.open_chat();
    let write_calls: Vec<NativeToolCall> = (1..=MAX_MEMORY_WRITES_PER_TURN + 1)
        .map(|index| NativeToolCall {
            id: format!("save-{index}"),
            name: SAVE_MEMORY_TOOL.to_string(),
            arguments: json!({
                "type": "domain",
                "summary": format!("Rule {index}"),
                "content": format!("Detailed rule {index}")
            }),
        })
        .collect();
    harness.model.push_all(vec![
        probe_round(),
        tool_round(write_calls),
        text_round("Done."),
    ]);

    let summary = harness.ask(&key, "Save these rules").await;
    assert_eq!(summary.outcome, TurnOutcome::Answered);

    let denied_count = harness
        .events
        .events()
        .into_iter()
        .filter(|event| {
            matches!(
                &event.payload,
                AssistantEventPayload::ToolCallDenied { tool, reason, .. }
                    if tool == SAVE_MEMORY_TOOL && reason.contains("At most 3 memory changes")
            )
        })
        .count();
    assert_eq!(denied_count, 1);
}

#[derive(Default)]
struct StubRecallSource {
    items: Vec<RecalledMemory>,
    excluded: std::sync::Mutex<Vec<Vec<i64>>>,
}

fn stub_memory(id: i64) -> RecalledMemory {
    RecalledMemory {
        id,
        scope: MemoryScope::Connection,
        memory_type: MemoryType::Gotcha,
        summary: "Timestamps use Europe/London".to_string(),
        content: "events.created_at is stored in Europe/London".to_string(),
        updated_at: 1_745_107_200,
    }
}

impl MemoryRecallSource for StubRecallSource {
    fn recall(&self, request: MemoryRecallRequest) -> BoxFuture<'static, Vec<RecalledMemory>> {
        self.excluded
            .lock()
            .unwrap()
            .push(request.exclude_ids.clone());
        let matched: Vec<RecalledMemory> = self
            .items
            .iter()
            .filter(|item| !request.exclude_ids.contains(&item.id))
            .cloned()
            .collect();
        Box::pin(async move { matched })
    }
}

fn count_recalled_events(harness: &AssistantHarness) -> usize {
    harness
        .events
        .events()
        .into_iter()
        .filter(|event| {
            matches!(
                &event.payload,
                AssistantEventPayload::MemoriesRecalled { .. }
            )
        })
        .count()
}

#[tokio::test]
async fn turn_runner_emits_memories_recalled_and_deduplicates_surfaced_memories_across_turns() {
    let harness = AssistantHarness::new();
    let stub = Arc::new(StubRecallSource {
        items: vec![stub_memory(42)],
        ..StubRecallSource::default()
    });
    harness
        .runtime
        .set_memory_recall_source(stub as Arc<dyn MemoryRecallSource>);

    let key = harness.open_chat();
    harness
        .model
        .push_all(vec![probe_round(), text_round("First answer.")]);
    assert_eq!(
        harness.ask(&key, "Check event timestamps").await.outcome,
        TurnOutcome::Answered
    );
    assert_eq!(count_recalled_events(&harness), 1);

    let snap_one = harness.runtime.snapshot(&key.session).unwrap();
    let reading = snap_one.chats[0].transcript.exchanges()[0]
        .recalled_memories
        .as_ref()
        .expect("recalled memories persisted on exchange 1");
    assert_eq!(reading.memories.len(), 1);
    assert_eq!(reading.memories[0].id, 42);

    harness
        .model
        .push_all(vec![probe_round(), text_round("Second answer.")]);
    assert_eq!(
        harness.ask(&key, "Check timestamps again").await.outcome,
        TurnOutcome::Answered
    );
    assert_eq!(count_recalled_events(&harness), 1);
    let snap_two = harness.runtime.snapshot(&key.session).unwrap();
    assert!(
        snap_two.chats[0].transcript.exchanges()[1]
            .recalled_memories
            .is_none()
    );
}

fn memory_tool(name: &str, evidence: &str) -> FakeTool {
    let reply = ToolOutcome::completed_text("{}").evidenced(vec![evidence.to_string()]);
    FakeTool::new(
        name,
        ToolKind::MemoryWrite,
        FakeBehaviour::Reply(Box::new(reply)),
    )
}

#[tokio::test]
async fn a_discarded_turn_only_keeps_earlier_surfaced_memories_that_still_exist() {
    const KEPT_ID: i64 = 41;
    const DELETED_ID: i64 = 42;
    const LATE_ID: i64 = 43;
    let harness = AssistantHarness::new();
    let tools = FakeCapabilityProvider::new(
        ProviderOrigin::BuiltIn,
        vec![
            memory_tool(DELETE_MEMORY_TOOL, "memory-deleted:42"),
            memory_tool(SAVE_MEMORY_TOOL, "memory:43"),
        ],
    );
    harness.runtime.register_provider(tools);
    let recall = Arc::new(StubRecallSource {
        items: vec![stub_memory(KEPT_ID), stub_memory(DELETED_ID)],
        ..StubRecallSource::default()
    });
    harness.runtime.set_memory_recall_source(recall.clone());
    let key = harness.open_chat();
    harness.model.push_all(vec![
        probe_round(),
        text_round("First answer."),
        tool_round(vec![
            native_call("delete", DELETE_MEMORY_TOOL, json!({ "id": DELETED_ID })),
            native_call("save", SAVE_MEMORY_TOOL, json!({ "id": LATE_ID })),
        ]),
        ScriptedRound::Fail(ProviderError::new(ProviderErrorKind::Server, "HTTP 503")),
        text_round("Second answer."),
    ]);

    let first = harness.ask(&key, "Check event timestamps").await;
    let failed = harness.ask(&key, "Clean up the memories").await;
    let third = harness.ask(&key, "Check them again").await;

    assert_eq!(
        [first.outcome, failed.outcome, third.outcome],
        [
            TurnOutcome::Answered,
            TurnOutcome::Failed,
            TurnOutcome::Answered
        ]
    );
    assert_eq!(
        *recall.excluded.lock().unwrap(),
        vec![vec![], vec![KEPT_ID, DELETED_ID], vec![KEPT_ID]]
    );
}

#[tokio::test]
async fn keyword_matches_without_vectors_lead_a_search_but_stay_out_of_automatic_recall() {
    sqllumen_lib::init_sqlite_vec();
    let embed_server = wiremock::MockServer::start().await;
    common::mock_http::mount_json(
        &embed_server,
        common::mock_http::EMBEDDINGS_PATH,
        json!({ "data": [{ "embedding": [1.0, 0.0, 0.0, 0.0], "index": 0 }] }),
    )
    .await;
    let endpoint =
        common::mock_http::server_endpoint(&embed_server, common::mock_http::CHAT_COMPLETIONS_PATH);
    let (state, session) = seed_recall_state(&endpoint);
    let fixture = ToolFixture::with_session(state, session);
    let write = |summary| MemoryWrite {
        owner: MemoryOwner::global(),
        memory_type: MemoryType::Domain,
        summary,
        content: "Saved while the embedding model was offline",
        source: MemorySource::Manual,
    };
    let (indexed, unindexed) = {
        let conn = fixture.state.db.lock().unwrap();
        let indexed = storage::list_memories_scoped(
            &conn,
            MemoryScope::Connection,
            Some(&fixture.connection_id),
        )
        .unwrap()[0]
            .id;
        let unindexed = storage::insert_memory(&conn, &write("Refund window")).unwrap();
        storage::insert_memory(&conn, &write("Unrelated")).unwrap();
        (indexed, unindexed)
    };

    let found = fixture
        .run_json(SEARCH_MEMORIES_TOOL, json!({ "query": "refund" }))
        .await;
    let recalled = fixture
        .provider
        .recall(MemoryRecallRequest {
            session: fixture.session.clone(),
            question: "refund".to_string(),
            exclude_ids: Vec::new(),
        })
        .await;

    let found_ids: Vec<Option<i64>> = found
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_i64())
        .collect();
    let recalled_ids: Vec<i64> = recalled.iter().map(|memory| memory.id).collect();
    assert_eq!(found_ids, [Some(unindexed), Some(indexed)]);
    assert_eq!(recalled_ids, [indexed]);
}
