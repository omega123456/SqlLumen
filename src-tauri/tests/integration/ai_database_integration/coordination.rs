use super::*;
use serde_json::json;
use sqllumen_lib::ai::tools::database::{
    coordinator::{Context, Coordinator, Failure, Permit},
    execution::{DEFAULT_DEADLINE, Read},
    memory,
    metadata::{Field, Metadata},
    read_policy::Verified,
    read_request::ReadRequest,
    statement::{Statement, StatementInput},
};
use sqllumen_lib::ai_memory::storage::insert_memory;
use sqllumen_lib::mysql::registry::PoolLease;

fn verified_deliveries() -> Verified {
    Verified(vec![Metadata {
        database: "shop".into(),
        table: "deliveries".into(),
        object_type: "BASE TABLE".into(),
        engine: Some("InnoDB".into()),
        columns: vec![Field {
            name: "id".into(),
            kind: "bigint".into(),
            declaration: "bigint".into(),
            charset: None,
            collation: None,
            extra: String::new(),
            generated: false,
            selectable: true,
            nullable: "NO".into(),
            key: "PRI".into(),
            complete: true,
        }],
    }])
}

fn simple_request() -> ReadRequest {
    ReadRequest::parse(&json!({
        "sources": [{"database": "shop", "table": "deliveries"}],
        "projections": [{"column": {"source": 0, "name": "id"}}],
        "limit": 10
    }))
    .expect("simple request")
}

fn make_read<'a>(
    invocation: &'a ToolInvocation,
    lease: &'a PoolLease,
    operation: &'a OperationHandle,
) -> Read<'a> {
    let parsed = simple_request();
    let verified = verified_deliveries();
    let statement = Statement::build(&StatementInput {
        request: &parsed,
        verified: &verified,
        identity: &invocation.identity,
        deadline: DEFAULT_DEADLINE,
    })
    .expect("statement");
    Read {
        invocation,
        lease,
        request: parsed,
        verified,
        statement,
        operation,
        deadline: DEFAULT_DEADLINE,
        barrier: None,
    }
}

fn begin_op(invocation: &ToolInvocation) -> OperationHandle {
    invocation.events.begin_operation(OperationDetails {
        kind: OperationKind::Query,
        label: "Read shop.deliveries".into(),
        target: Some("shop.deliveries".into()),
        statement: Some("SELECT id FROM shop.deliveries".into()),
        bound_values: Vec::new(),
    })
}

#[tokio::test]
async fn coordinator_queue_serializes_same_chat_and_caps_concurrency() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let lease = harness.state.registry.lease(CONNECTION).expect("lease");
    let chat_b = harness
        .state
        .assistant
        .create_chat(&harness.session, None)
        .unwrap();
    let chat_c = harness
        .state
        .assistant
        .create_chat(&harness.session, None)
        .unwrap();
    let chat_d = harness
        .state
        .assistant
        .create_chat(&harness.session, None)
        .unwrap();

    let call_a1 = harness.read(&harness.chat, request());
    let call_a2 = harness.read(&harness.chat, request());
    let call_b = harness.read(&chat_b, request());
    let call_c = harness.read(&chat_c, request());
    let call_d = harness.read(&chat_d, request());
    let op_a1 = begin_op(&call_a1);
    let op_a2 = begin_op(&call_a2);
    let op_b = begin_op(&call_b);
    let op_c = begin_op(&call_c);
    let op_d = begin_op(&call_d);

    let read_a1 = make_read(&call_a1, &lease, &op_a1);
    let read_a2 = make_read(&call_a2, &lease, &op_a2);
    let read_b = make_read(&call_b, &lease, &op_b);
    let read_c = make_read(&call_c, &lease, &op_c);
    let read_d = make_read(&call_d, &lease, &op_d);

    let coordinator = Coordinator::default();
    let ticket_a1 = coordinator.enqueue(&read_a1);
    let ticket_a2 = coordinator.enqueue(&read_a2);
    let ticket_b = coordinator.enqueue(&read_b);
    let ticket_c = coordinator.enqueue(&read_c);
    let ticket_d = coordinator.enqueue(&read_d);

    assert_eq!(coordinator.reserve(&read_a1), None);
    assert!(coordinator.reserve(&read_a2).is_some());
    assert_eq!(coordinator.reserve(&read_b), None);
    assert_eq!(coordinator.reserve(&read_c), None);
    assert!(coordinator.reserve(&read_d).is_some());

    drop(ticket_a1);
    coordinator
        .wait(&read_a2)
        .await
        .expect("chat a2 acquires slot");
    drop(ticket_b);
    coordinator
        .wait(&read_d)
        .await
        .expect("chat d acquires slot");
    drop((ticket_a2, ticket_c, ticket_d));
}

fn make_ctx<'a>(
    harness: &'a Harness,
    lease: &'a PoolLease,
    invocation: &'a ToolInvocation,
) -> Context<'a> {
    Context {
        registry: &harness.state.registry,
        lease,
        invocation,
        deadline: DEFAULT_DEADLINE,
    }
}

fn spawn_approver(harness: &Harness) -> tokio::task::JoinHandle<()> {
    let runtime = harness.state.assistant.clone();
    let session = harness.session.clone();
    let chat = harness.chat.clone();
    tokio::spawn(async move {
        let desk = runtime.approvals();
        assert!(wait_until(BACKGROUND_WORK_DEADLINE, || !desk.pending().is_empty()).await);
        let snap = desk.pending().pop().unwrap();
        let input = ApprovalDecisionInput {
            approval_id: snap.approval_id,
            session,
            chat,
            fingerprint: snap.fingerprint,
            decision: ApprovalDecision::Approve,
        };
        runtime.decide_approval(&input).unwrap();
    })
}

#[tokio::test]
async fn coordinator_approval_and_permit_enforce_single_use_and_invalidation() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let lease = harness.state.registry.lease(CONNECTION).expect("lease");

    harness.permissions(true, false);
    let open_call = harness.read(&harness.chat, request());
    let open_op = begin_op(&open_call);
    let open_read = make_read(&open_call, &lease, &open_op);
    let open_ctx = make_ctx(&harness, &lease, &open_call);
    assert!(open_ctx.approval(&open_read).await.unwrap().is_none());
    assert!(
        Permit::new(&harness.state.registry, None)
            .authorize(&open_read)
            .is_ok()
    );

    harness.permissions(true, true);
    let gated_call = harness.read(&harness.chat, request());
    let gated_op = begin_op(&gated_call);
    let gated_read = make_read(&gated_call, &lease, &gated_op);
    let gated_ctx = make_ctx(&harness, &lease, &gated_call);
    assert!(matches!(
        Permit::new(&harness.state.registry, None).authorize(&gated_read),
        Err(Failure::Denied)
    ));

    let approver = spawn_approver(&harness);
    let grant = gated_ctx
        .approval(&gated_read)
        .await
        .expect("approved")
        .expect("grant");
    approver.await.unwrap();
    assert!(
        Permit::new(&harness.state.registry, Some(grant))
            .authorize(&gated_read)
            .is_ok()
    );

    gated_op.stop_signal().cancel();
    assert!(matches!(
        Permit::new(&harness.state.registry, None).authorize(&gated_read),
        Err(Failure::Cancelled)
    ));
}

#[tokio::test]
async fn coordinator_approval_handles_stop_and_invalidation_signals() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, true);
    let lease = harness.state.registry.lease(CONNECTION).expect("lease");

    let stop_call = harness.read(&harness.chat, request());
    let stop_op = begin_op(&stop_call);
    let stop_read = make_read(&stop_call, &lease, &stop_op);
    let stop_ctx = make_ctx(&harness, &lease, &stop_call);
    stop_op.stop_signal().cancel();
    assert!(matches!(
        stop_ctx.approval(&stop_read).await,
        Err(Failure::Cancelled)
    ));

    let perm_call = harness.read(&harness.chat, request());
    let perm_op = begin_op(&perm_call);
    let perm_read = make_read(&perm_call, &lease, &perm_op);
    let perm_ctx = make_ctx(&harness, &lease, &perm_call);
    harness.permissions(false, true);
    assert!(matches!(
        perm_ctx.approval(&perm_read).await,
        Err(Failure::Invalidated)
    ));
    assert!(matches!(
        Permit::new(&harness.state.registry, None).authorize(&perm_read),
        Err(Failure::Invalidated)
    ));

    let coordinator = Coordinator::default();
    assert!(matches!(
        coordinator.run(perm_ctx, simple_request()).await,
        Err(Failure::Invalidated)
    ));

    let cancel_call = harness.read(&harness.chat, request());
    let cancel_ctx = make_ctx(&harness, &lease, &cancel_call);
    cancel_call.cancellation.cancel();
    assert!(matches!(cancel_ctx.invalidated().await, Failure::Cancelled));

    let retire_call = harness.read(&harness.chat, request());
    let retire_ctx = make_ctx(&harness, &lease, &retire_call);
    lease.retired.cancel();
    assert!(matches!(
        retire_ctx.invalidated().await,
        Failure::Invalidated
    ));
}

#[tokio::test]
async fn provider_dispatch_and_memory_fallback_handle_invalidation_and_substrings() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);

    let mut stale_gen = harness.read(&harness.chat, request());
    stale_gen.identity.pool_generation = Some(ExecutionPoolGeneration(999));
    assert_eq!(
        harness.provider.execute(stale_gen).await.status,
        ToolStatus::Invalidated
    );

    let mut unknown_conn = harness.read(&harness.chat, request());
    unknown_conn.identity.connection_id = "missing-conn".into();
    assert_eq!(
        harness.provider.execute(unknown_conn).await.status,
        ToolStatus::Invalidated
    );

    let mut bad_kind = harness.read(&harness.chat, request());
    bad_kind.kind = ToolKind::MemorySearch;
    assert_eq!(
        harness.provider.execute(bad_kind).await.status,
        ToolStatus::Denied
    );

    let cancelled = harness.call("search_memories", json!({"query": "anything"}));
    cancelled.cancellation.cancel();
    assert_eq!(
        harness.provider.execute(cancelled).await.status,
        ToolStatus::Cancelled
    );

    {
        let database = harness.state.db.lock().expect("db");
        insert_memory(&database, CONNECTION, "Deliveries archive uses InnoDB").expect("memory");
        let unreachable = common::mock_http::unreachable_endpoint(common::mock_http::API_BASE_PATH);
        common::configure_embedding(
            &database,
            common::EmbeddingSettings {
                endpoint: &unreachable,
                model: "m",
            },
        );
    }
    let lease = harness.state.registry.lease(CONNECTION).expect("lease");
    let fallback = memory::search(&harness.state, &lease, "iveries arch")
        .await
        .expect("substring fallback");
    assert_eq!(fallback.len(), 1);
    assert_eq!(fallback[0]["shortened"], json!(false));

    let deleted_chat_call = harness.read(&harness.chat, request());
    harness
        .state
        .assistant
        .delete_chat(&ChatKey {
            session: harness.session.clone(),
            chat: harness.chat.clone(),
        })
        .unwrap();
    assert_eq!(
        harness.provider.execute(deleted_chat_call).await.status,
        ToolStatus::Invalidated
    );
}

#[test]
fn database_safety_describes_every_denied_operation_and_screens_requests() {
    use sqllumen_lib::ai::harness::hooks::{
        PreToolDecision,
        database_safety::{DatabaseSafetyHook, DeniedOperation, SafetyRequest, denial_message},
    };
    let all = [
        DeniedOperation::UnknownTool,
        DeniedOperation::MalformedRequest,
        DeniedOperation::RawSql,
        DeniedOperation::Write,
        DeniedOperation::SchemaChange,
        DeniedOperation::TableLock,
        DeniedOperation::LockingRead,
        DeniedOperation::AdvisoryLock,
        DeniedOperation::TransactionStart,
        DeniedOperation::Savepoint,
        DeniedOperation::Commit,
        DeniedOperation::Rollback,
        DeniedOperation::Autocommit,
        DeniedOperation::SessionChange,
        DeniedOperation::Procedure,
        DeniedOperation::UnknownOperation,
        DeniedOperation::AmbiguousOperation,
    ];
    for denied in all {
        assert!(denial_message(denied).contains(denied.description()));
    }
    let hook = DatabaseSafetyHook;
    let non_object = json!("raw");
    let bad = SafetyRequest {
        tool: READ,
        kind: Some(ToolKind::DatabaseRead),
        arguments: &non_object,
    };
    assert!(matches!(hook.screen(&bad), PreToolDecision::Deny(_)));
    let ambiguous = json!({"operation": "read"});
    let mismatch = SafetyRequest {
        tool: "search_schema",
        kind: Some(ToolKind::SchemaSearch),
        arguments: &ambiguous,
    };
    assert!(matches!(hook.screen(&mismatch), PreToolDecision::Deny(_)));
    let ok_args = json!({"operation": "search", "query": "orders"});
    let allowed = SafetyRequest {
        tool: "search_schema",
        kind: Some(ToolKind::SchemaSearch),
        arguments: &ok_args,
    };
    assert!(matches!(hook.screen(&allowed), PreToolDecision::Allow));
}

#[tokio::test]
async fn context_tool_takes_no_arguments_and_reports_a_missing_snapshot() {
    use sqllumen_lib::ai::harness::environment::{CURRENT_CONTEXT_TOOL, CurrentContextProvider};
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let call = harness.read(&harness.chat, json!({}));
    let scope = AvailabilityScope {
        session: &harness.session,
        chat: &harness.chat,
        permissions: &call.permissions.effective,
    };
    let validate = |arguments: Value| {
        CurrentContextProvider.validate(&ValidationRequest {
            tool: CURRENT_CONTEXT_TOOL,
            arguments: &arguments,
            scope: &scope,
        })
    };

    let accepted = validate(json!({}));
    let rejected = validate(json!({ "zone": "UTC" }));
    let missing = CurrentContextProvider.execute(call).await;

    assert_eq!(accepted.map(|input| input.canonical), Ok(json!({})));
    assert_eq!(
        rejected,
        Err("current_context takes no arguments.".to_string())
    );
    assert_eq!(
        missing,
        ToolOutcome::ended(
            ToolStatus::Unavailable,
            "The database context for this message is unavailable."
        )
    );
}
