use std::sync::Arc;

use futures::future::BoxFuture;
use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::{AccessWatch, ApprovalDesk, EffectivePermissions};
use sqllumen_lib::ai::harness::budget::estimate_tokens;
use sqllumen_lib::ai::harness::events::{
    AssistantEventPayload, EventPublisher, OperationBoard, SilentEventSink, ToolEventParts,
    ToolEventPublisher, TurnOutcome,
};
use sqllumen_lib::ai::harness::hooks::{
    MAX_MEMORY_WRITES_PER_TURN,
    database_safety::{AllowedOperation, SafetyRequest, SafetyVerdict, evaluate},
};
use sqllumen_lib::ai::harness::memory_recall::{
    MemoryRecallRequest, MemoryRecallSource, RecalledMemory,
};
use sqllumen_lib::ai::harness::session::{
    CallId, CallIdentity, ConnectedSessionId, ConnectedSessionInfo, TurnId,
};
use sqllumen_lib::ai::provider::NativeToolCall;
use sqllumen_lib::ai::tool_results::{ChatResults, INLINE_LIMIT_BYTES};
use sqllumen_lib::ai::tools::memory::{
    DELETE_MEMORY_TOOL, EDIT_MEMORY_TOOL, MemoryProvider, READ_MEMORY_TOOL, SAVE_MEMORY_TOOL,
    SEARCH_MEMORIES_TOOL,
};
use sqllumen_lib::ai::tools::{
    AvailabilityScope, CapabilityProvider, RemainingBudget, ToolInvocation, ToolKind, ToolPayload,
    ToolStatus, ValidationRequest,
};
use sqllumen_lib::ai_instructions::resolve_owners;
use sqllumen_lib::ai_memory::index::compose_memory_index;
use sqllumen_lib::ai_memory::storage;
use sqllumen_lib::ai_memory::types::{
    MemoryOwner, MemoryScope, MemorySource, MemoryType, MemoryVector, MemoryWrite,
};
use sqllumen_lib::db::connection_groups::insert_group;
use sqllumen_lib::db::connections::insert_connection;
use sqllumen_lib::state::AppState;

use crate::common;
use crate::common::ai_fixtures::{AssistantHarness, probe_round, text_round, tool_round};
use crate::common::insert_memory_vector_or_panic;

struct ToolFixture {
    state: Arc<AppState>,
    provider: MemoryProvider,
    session: ConnectedSessionId,
    chat: sqllumen_lib::ai::harness::session::ChatId,
    connection_id: String,
    other_connection_id: String,
    group_id: String,
}

impl ToolFixture {
    fn new() -> Self {
        sqllumen_lib::init_sqlite_vec();
        let state = Arc::new(common::test_app_state());
        let (group_id, connection_id, other_connection_id) = {
            let conn = state.db.lock().unwrap();
            let gid = insert_group(&conn, "Core Team").unwrap();
            let cid = insert_connection(
                &conn,
                &common::new_connection_data("Production", Some(gid.clone())),
            )
            .unwrap();
            let other =
                insert_connection(&conn, &common::new_connection_data("Staging", None)).unwrap();
            (gid, cid, other)
        };
        let session = state.assistant.open_session(ConnectedSessionInfo {
            connection_id: connection_id.clone(),
            profile_id: connection_id.clone(),
            label: "Production".to_string(),
        });
        let chat = state.assistant.create_chat(&session, None).unwrap();
        let provider = MemoryProvider::shared(&state);
        Self {
            state,
            provider,
            session,
            chat,
            connection_id,
            other_connection_id,
            group_id,
        }
    }

    fn invocation(&self, tool: &str, arguments: Value) -> ToolInvocation {
        let permissions = self
            .state
            .assistant
            .access_board()
            .permissions(&self.chat)
            .unwrap();
        let scope = AvailabilityScope {
            session: &self.session,
            chat: &self.chat,
            permissions: &permissions.effective,
        };
        let input = self
            .provider
            .validate(&ValidationRequest {
                tool,
                arguments: &arguments,
                scope: &scope,
            })
            .expect("valid memory tool input");
        let spec = self
            .provider
            .tools(&scope)
            .into_iter()
            .find(|candidate| candidate.definition.name == tool)
            .expect("tool spec");
        let identity = CallIdentity {
            session: self.session.clone(),
            connection_id: self.connection_id.clone(),
            chat: self.chat.clone(),
            turn: TurnId::generate(),
            call: CallId::generate(),
            pool_generation: None,
        };
        let publisher = EventPublisher::new(Arc::new(SilentEventSink));
        ToolInvocation {
            identity: identity.clone(),
            tool: tool.to_string(),
            kind: spec.kind,
            input,
            permissions,
            access: AccessWatch::new(
                Arc::clone(self.state.assistant.access_board()),
                self.chat.clone(),
            ),
            cancellation: tokio_util::sync::CancellationToken::new(),
            budget: RemainingBudget {
                max_result_bytes: INLINE_LIMIT_BYTES,
            },
            events: ToolEventPublisher::new(ToolEventParts {
                publisher: publisher.clone(),
                operations: Arc::new(OperationBoard::default()),
                identity,
                environment: None,
            }),
            results: ChatResults::unavailable(),
            approvals: ApprovalDesk::new(publisher),
        }
    }
}

fn outcome_json(outcome: sqllumen_lib::ai::tools::ToolOutcome) -> Value {
    let ToolPayload::Text(text) = outcome.payload else {
        panic!("expected text payload, got {:?}", outcome.status);
    };
    serde_json::from_str(&text.text).expect("valid JSON output")
}

struct ScopedMemoryIds {
    global_id: i64,
    group_id: i64,
    other_conn_id: i64,
}

impl ToolFixture {
    fn seed_scoped_memories(&self) -> ScopedMemoryIds {
        let conn = self.state.db.lock().unwrap();
        let global_id = storage::insert_memory(
            &conn,
            &MemoryWrite {
                owner: MemoryOwner::global(),
                memory_type: MemoryType::Preference,
                summary: "Prefer CTEs",
                content: "Always use CTEs",
                source: MemorySource::Manual,
            },
        )
        .unwrap();
        let group_id = storage::insert_memory(
            &conn,
            &MemoryWrite {
                owner: MemoryOwner::group(&self.group_id),
                memory_type: MemoryType::Domain,
                summary: "Valid bookings",
                content: "Exclude cancelled bookings",
                source: MemorySource::Manual,
            },
        )
        .unwrap();
        let other_conn_id = storage::insert_memory(
            &conn,
            &MemoryWrite {
                owner: MemoryOwner::connection(&self.other_connection_id),
                memory_type: MemoryType::Gotcha,
                summary: "Staging secret",
                content: "Must never be visible to Production",
                source: MemorySource::Manual,
            },
        )
        .unwrap();
        ScopedMemoryIds {
            global_id,
            group_id,
            other_conn_id,
        }
    }

    async fn run_json(&self, tool: &str, args: Value) -> Value {
        outcome_json(self.provider.execute(self.invocation(tool, args)).await)
    }
}

#[tokio::test]
async fn memory_provider_saves_reads_edits_searches_and_deletes_connection_memories() {
    let fixture = ToolFixture::new();
    let seeded = fixture.seed_scoped_memories();

    let saved = fixture
        .run_json(
            SAVE_MEMORY_TOOL,
            json!({
                "type": "gotcha",
                "summary": "Event timestamps are Europe/London",
                "content": "events.created_at is stored in Europe/London, not UTC."
            }),
        )
        .await;
    let saved_id = saved["id"].as_i64().unwrap();
    assert_eq!(saved["scope"], json!("connection"));

    let stored = storage::get_memory(&fixture.state.db.lock().unwrap(), saved_id)
        .unwrap()
        .unwrap();
    assert_eq!(stored.source, MemorySource::Assistant);
    assert_eq!(stored.connection_id.as_deref(), Some(fixture.connection_id.as_str()));

    let read_rows = fixture
        .run_json(
            READ_MEMORY_TOOL,
            json!({ "ids": [seeded.global_id, seeded.group_id, saved_id, seeded.other_conn_id] }),
        )
        .await;
    let returned_ids: Vec<i64> = read_rows
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_i64().unwrap())
        .collect();
    assert_eq!(returned_ids, vec![seeded.global_id, seeded.group_id, saved_id]);

    let edited = fixture
        .run_json(
            EDIT_MEMORY_TOOL,
            json!({
                "id": saved_id,
                "summary": "Event timestamps use London TZ",
                "content": "events.created_at is Europe/London; convert before comparing."
            }),
        )
        .await;
    assert_eq!(edited["updated"], json!(true));

    let searched = fixture
        .run_json(SEARCH_MEMORIES_TOOL, json!({ "query": "London" }))
        .await;
    assert_eq!(searched.as_array().unwrap().len(), 1);
    assert_eq!(searched[0]["id"], json!(saved_id));

    let deleted = fixture
        .run_json(DELETE_MEMORY_TOOL, json!({ "id": saved_id }))
        .await;
    assert_eq!(deleted["deleted"], json!(true));
}

#[tokio::test]
async fn memory_provider_denies_edits_and_deletes_outside_own_connection() {
    let fixture = ToolFixture::new();
    let seeded = fixture.seed_scoped_memories();
    for protected_id in [seeded.global_id, seeded.group_id, seeded.other_conn_id] {
        let edit_outcome = fixture
            .provider
            .execute(fixture.invocation(
                EDIT_MEMORY_TOOL,
                json!({ "id": protected_id, "summary": "hijack" }),
            ))
            .await;
        assert_eq!(edit_outcome.status, ToolStatus::Denied);

        let delete_outcome = fixture
            .provider
            .execute(fixture.invocation(DELETE_MEMORY_TOOL, json!({ "id": protected_id })))
            .await;
        assert_eq!(delete_outcome.status, ToolStatus::Denied);
    }
}

#[test]
fn memory_index_formats_scopes_and_tool_descriptions_fit_token_budget() {
    let fixture = ToolFixture::new();
    let index = {
        let conn = fixture.state.db.lock().unwrap();
        let writes = [
            MemoryWrite {
                owner: MemoryOwner::global(),
                memory_type: MemoryType::Preference,
                summary: "Prefer CTEs",
                content: "Use CTEs",
                source: MemorySource::Manual,
            },
            MemoryWrite {
                owner: MemoryOwner::connection(&fixture.connection_id),
                memory_type: MemoryType::Domain,
                summary: "Active orders exclude drafts",
                content: "Filter status <> 'draft'",
                source: MemorySource::Assistant,
            },
        ];
        for write in &writes {
            storage::insert_memory(&conn, write).unwrap();
        }
        let owners = resolve_owners(&conn, &fixture.connection_id).unwrap();
        compose_memory_index(&conn, &owners).unwrap().unwrap()
    };

    for expected in [
        "SAVED MEMORIES INDEX",
        "group and global memories are read-only",
        "[Global]",
        "(preference) Prefer CTEs",
        "[Connection: Production]",
        "(domain) Active orders exclude drafts",
    ] {
        assert!(index.contains(expected), "missing {expected} in index");
    }

    let permissions = EffectivePermissions {
        schema_inspection: true,
        allow_select: false,
        require_approval: true,
    };
    let scope = AvailabilityScope {
        session: &fixture.session,
        chat: &fixture.chat,
        permissions: &permissions,
    };
    for spec in fixture.provider.tools(&scope) {
        let tokens = estimate_tokens(&spec.definition.description);
        assert!(tokens <= 80, "{} uses {tokens} tokens", spec.definition.name);
    }
    for (tool, kind, args) in [
        (EDIT_MEMORY_TOOL, ToolKind::MemoryWrite, json!({ "id": 1, "content": "update" })),
        (READ_MEMORY_TOOL, ToolKind::MemoryRead, json!({ "ids": [1] })),
    ] {
        assert_eq!(
            evaluate(&SafetyRequest { tool, kind: Some(kind), arguments: &args }),
            SafetyVerdict::Allowed(AllowedOperation::NotDatabase)
        );
    }
}

fn seed_recall_state(endpoint: &str) -> (Arc<AppState>, ConnectedSessionId) {
    let state = Arc::new(common::test_app_state());
    let connection_id = {
        let conn = state.db.lock().unwrap();
        let cid =
            insert_connection(&conn, &common::new_connection_data("Analytics", None)).unwrap();
        common::configure_embedding(
            &conn,
            common::EmbeddingSettings { endpoint, model: "embed-v1" },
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
            MemoryVector { memory_id: mem_id, embedding: &[1.0, 0.0, 0.0, 0.0] },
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
    let endpoint = common::mock_http::server_endpoint(
        &embed_server,
        common::mock_http::CHAT_COMPLETIONS_PATH,
    );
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
    harness
        .model
        .push_all(vec![probe_round(), tool_round(write_calls), text_round("Done.")]);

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

struct StubRecallSource {
    items: Vec<RecalledMemory>,
}

impl MemoryRecallSource for StubRecallSource {
    fn recall(&self, request: MemoryRecallRequest) -> BoxFuture<'static, Vec<RecalledMemory>> {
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
        .filter(|event| matches!(&event.payload, AssistantEventPayload::MemoriesRecalled { .. }))
        .count()
}

#[tokio::test]
async fn turn_runner_emits_memories_recalled_and_deduplicates_surfaced_memories_across_turns() {
    let harness = AssistantHarness::new();
    let stub = Arc::new(StubRecallSource {
        items: vec![RecalledMemory {
            id: 42,
            scope: MemoryScope::Connection,
            memory_type: MemoryType::Gotcha,
            summary: "Timestamps use Europe/London".to_string(),
            content: "events.created_at is stored in Europe/London".to_string(),
            updated_at: 1_745_107_200,
        }],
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
    assert!(snap_two.chats[0].transcript.exchanges()[1].recalled_memories.is_none());
}
