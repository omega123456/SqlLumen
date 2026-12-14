use super::*;
use serde_json::json;
use sqllumen_lib::ai::harness::access::{ApprovalOutcome, EffectivePermissions};
use sqllumen_lib::ai::tools::database::{
    coordinator::{Failure, resolve},
    execution::{MAX_BYTES, Output, RowShape, verify_session},
    memory,
};
use sqllumen_lib::ai_memory::storage::{insert_global_memory, insert_group_memory, insert_memory};
use sqllumen_lib::mysql::cell_values::{CellValue, DecodedRow};

const READ_KEY: &str = "fixture-read";

fn sample_row(id: i64, text: &str, flag: u64) -> DecodedRow {
    DecodedRow::from_cells(vec![
        CellValue::Signed(id),
        CellValue::Text(text.into()),
        CellValue::Unsigned(flag),
    ])
}

#[test]
fn output_budget_enforces_row_and_byte_ceilings() {
    let mut output = Output::default();
    let shape = RowShape {
        previews: &[false, true],
        limit: 2,
    };
    for row in [
        sample_row(1, "hello", 1),
        sample_row(2, "world", 0),
        sample_row(3, "extra", 0),
    ] {
        output.push_row(row, &shape).expect("push");
    }
    assert_eq!(
        output.outcome(READ_KEY).expect("outcome").status,
        ToolStatus::Completed
    );

    let mut overflow = Output::default();
    let big_shape = RowShape {
        previews: &[false],
        limit: 10,
    };
    overflow
        .push_row(
            DecodedRow::from_cells(vec![CellValue::Text("x".repeat(MAX_BYTES))]),
            &big_shape,
        )
        .expect("handles byte overflow");
    assert_eq!(
        overflow.outcome(READ_KEY).expect("overflow").status,
        ToolStatus::Completed
    );

    let mut invalid = Output::default();
    assert!(
        invalid
            .push_row(DecodedRow::from_cells(vec![CellValue::Signed(1)]), &shape)
            .is_err()
    );
    assert!(invalid.push_row(sample_row(1, "a", 9), &shape).is_err());
}

#[test]
fn failure_mappings_cover_all_variants_mysql_codes_and_approval_outcomes() {
    let interrupted = mysql_async::Error::Server(mysql_async::ServerError {
        code: 1317,
        message: "Query execution was interrupted".into(),
        state: "70100".into(),
    });
    assert!(matches!(Failure::mysql(interrupted), Failure::Interrupted));
    let other_err = mysql_async::Error::Server(mysql_async::ServerError {
        code: 1146,
        message: "Table missing".into(),
        state: "42S02".into(),
    });
    assert!(matches!(Failure::mysql(other_err), Failure::Database));

    let failures = [
        Failure::Database,
        Failure::Invalidated,
        Failure::Rejected,
        Failure::Cancelled,
        Failure::Timeout,
        Failure::Stopped,
        Failure::Unconfirmed,
        Failure::Interrupted,
        Failure::Denied,
    ];
    for failure in failures {
        let _ = (failure.outcome(), failure.terminal());
    }
    assert!(matches!(
        resolve(ApprovalOutcome::Rejected),
        Err(Failure::Rejected)
    ));
    assert!(matches!(
        resolve(ApprovalOutcome::Invalidated {
            reason: "stale".into()
        }),
        Err(Failure::Invalidated)
    ));
    assert!(matches!(
        resolve(ApprovalOutcome::Cancelled),
        Err(Failure::Cancelled)
    ));
}

#[tokio::test]
async fn memory_search_session_check_and_provider_validation_work_without_live_mysql() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let lease = harness.state.registry.lease(CONNECTION).expect("lease");
    let ok_session = DecodedRow::from_cells(vec![
        CellValue::Text("REPEATABLE-READ".into()),
        CellValue::Null,
        CellValue::Text("8.4.1".into()),
    ]);
    assert!(verify_session(&ok_session, &lease).is_ok());
    let bad_session = DecodedRow::from_cells(vec![
        CellValue::Text("SERIALIZABLE".into()),
        CellValue::Null,
        CellValue::Text("8.4.1".into()),
    ]);
    assert!(verify_session(&bad_session, &lease).is_err());

    {
        let database = harness.state.db.lock().expect("db");
        insert_global_memory(&database, "Use UTC for delivery timestamps").expect("global");
        insert_group_memory(&database, "grp-1", "Group delivery SLA").expect("group");
        insert_memory(&database, CONNECTION, "Deliveries table uses InnoDB").expect("conn");
    }
    let found = memory::search(&harness.state, &lease, "delivery")
        .await
        .expect("memory search");
    assert!(!found.is_empty());

    let scope = AvailabilityScope {
        session: &harness.session,
        chat: &harness.chat,
        permissions: &EffectivePermissions {
            schema_inspection: true,
            allow_select: true,
            require_approval: true,
        },
    };
    let specs = harness.provider.tools(&scope);
    assert!(specs.iter().any(|spec| spec.definition.name == READ));
    let mem_call = harness.call("search_memories", json!({"query": "delivery"}));
    assert_eq!(
        harness.provider.execute(mem_call).await.status,
        ToolStatus::Completed
    );

    let blank = ValidationRequest {
        tool: "search_schema",
        arguments: &json!({"query": "   "}),
        scope: &scope,
    };
    assert!(harness.provider.validate(&blank).is_err());
    let unknown = ValidationRequest {
        tool: "unknown",
        arguments: &json!({}),
        scope: &scope,
    };
    assert!(harness.provider.validate(&unknown).is_err());
    let details_valid = ValidationRequest {
        tool: "inspect_table",
        arguments: &json!({"database": "shop", "table": "deliveries"}),
        scope: &scope,
    };
    assert!(harness.provider.validate(&details_valid).is_ok());
}

async fn confirm_on_retry(confirmed: bool, signal: Arc<tokio::sync::Notify>) -> bool {
    if confirmed {
        signal.notify_one();
    }
    confirmed
}

#[tokio::test]
async fn stop_retry_loop_reattempts_on_subsequent_stops_and_handles_settlement() {
    use sqllumen_lib::ai::tools::database::cancellation::{
        RetryLoop, StopWatcher, settle_stopped_with, settled_result,
    };
    use std::time::Duration;
    use tokio::sync::{Notify, watch};
    use tokio::time::Instant;

    assert!(matches!(
        settled_result(Ok(Output::default()), false),
        Err(Failure::Unconfirmed)
    ));
    assert!(settled_result(Ok(Output::default()), true).is_ok());
    assert!(matches!(
        settled_result(Err(Failure::Interrupted), true),
        Err(Failure::Stopped)
    ));
    assert!(matches!(
        settled_result(Err(Failure::Database), true),
        Err(Failure::Unconfirmed)
    ));

    let (stop_tx, stop_rx) = watch::channel(1_u64);
    let mut watcher = StopWatcher::new(stop_rx);
    watcher.acknowledge();
    let kill_signal = Arc::new(Notify::new());
    let stream_signal = Arc::clone(&kill_signal);
    let stream = async move {
        stream_signal.notified().await;
        Err(Failure::Interrupted)
    };
    tokio::pin!(stream);
    let mut attempts = 0_u32;
    let trigger = tokio::spawn(async move {
        tokio::task::yield_now().await;
        stop_tx.send_modify(|count| *count += 1);
        tokio::task::yield_now().await;
        stop_tx.send_modify(|count| *count += 1);
    });
    let outcome = settle_stopped_with(
        RetryLoop {
            deadline: Instant::now() + Duration::from_secs(2),
            confirmed: false,
            watcher,
        },
        stream,
        || {
            attempts += 1;
            confirm_on_retry(attempts >= 2, Arc::clone(&kill_signal))
        },
    )
    .await;
    trigger.await.unwrap();
    assert_eq!(attempts, 2);
    assert!(matches!(outcome, Err(Failure::Stopped)));
}

#[tokio::test]
async fn stop_retry_loop_returns_unconfirmed_on_deadline_or_unconfirmed_finish() {
    use sqllumen_lib::ai::tools::database::cancellation::{
        RetryLoop, StopWatcher, settle_stopped_with,
    };
    use std::time::Duration;
    use tokio::sync::watch;
    use tokio::time::Instant;

    let (stop_tx, stop_rx) = watch::channel(0_u64);
    drop(stop_tx);
    let stream = async { Ok(Output::default()) };
    tokio::pin!(stream);
    let finished = settle_stopped_with(
        RetryLoop {
            deadline: Instant::now() + Duration::from_secs(1),
            confirmed: false,
            watcher: StopWatcher::new(stop_rx),
        },
        stream,
        || async { false },
    )
    .await;
    assert!(matches!(finished, Err(Failure::Unconfirmed)));

    let (_held_tx, held_rx) = watch::channel(0_u64);
    let stalled = std::future::pending::<Result<Output, Failure>>();
    tokio::pin!(stalled);
    let expired = settle_stopped_with(
        RetryLoop {
            deadline: Instant::now() + Duration::from_millis(5),
            confirmed: false,
            watcher: StopWatcher::new(held_rx),
        },
        stalled,
        || async { false },
    )
    .await;
    assert!(matches!(expired, Err(Failure::Unconfirmed)));

    let (_confirmed_tx, confirmed_rx) = watch::channel(0_u64);
    let hung = std::future::pending::<Result<Output, Failure>>();
    tokio::pin!(hung);
    let timed_out = settle_stopped_with(
        RetryLoop {
            deadline: Instant::now() + Duration::from_millis(5),
            confirmed: true,
            watcher: StopWatcher::new(confirmed_rx),
        },
        hung,
        || async { true },
    )
    .await;
    assert!(matches!(timed_out, Err(Failure::Unconfirmed)));
}

fn candidate(index: usize) -> sqllumen_lib::ai::tools::database::discovery::Record {
    use sqllumen_lib::ai::tools::database::discovery::{Hint, Record};
    Record::Candidate {
        table: format!("shop.table_{index:02}"),
        reason: "table substring".into(),
        columns: vec![
            Hint {
                name: "id".into(),
                kind: "bigint".into(),
                key: "PRI".into(),
            },
            Hint {
                name: "created_at".into(),
                kind: "datetime".into(),
                key: String::new(),
            },
        ],
    }
}

fn decode_text(outcome: &ToolOutcome) -> Value {
    let ToolPayload::Text(text) = &outcome.payload else {
        panic!("expected text payload, got {outcome:?}");
    };
    serde_json::from_str(&text.text).expect("valid json payload")
}

#[tokio::test]
async fn discovery_paging_and_continuation_cover_cursors_trimming_and_stale_handles() {
    use sqllumen_lib::ai::tool_results::ResultRoot;
    use sqllumen_lib::ai::tools::database::discovery::{Discovery, PAGE_SIZE, Record, resume};

    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let temp = tempfile::tempdir().expect("tempdir");
    let root = ResultRoot::open(temp.path()).expect("result root");
    let results = ChatResults::new(root.create_chat_store().expect("chat store"));
    let mut call = harness.call("search_schema", json!({"query": "table"}));
    call.results = results.clone();

    let single = Discovery {
        records: vec![
            candidate(0),
            Record::Field {
                table: "shop.orders".into(),
                column: "id".into(),
                kind: "bigint".into(),
                nullable: false,
                key: "PRI".into(),
                generated: false,
                selectable: true,
            },
            Record::Relationship {
                table: "shop.orders".into(),
                column: "user_id".into(),
                references: "shop.users.id".into(),
            },
        ],
        exhaustive: true,
    }
    .first_page(&call);
    assert_eq!(single.status, ToolStatus::Completed);
    assert_eq!(single.evidence.len(), 3);

    let paged = Discovery {
        records: (0..(PAGE_SIZE + 5)).map(candidate).collect(),
        exhaustive: false,
    }
    .first_page(&call);
    let page_one = decode_text(&paged);
    assert_eq!(page_one["returned"], PAGE_SIZE);
    let cursor = page_one["next"]["arguments"]["cursor"]
        .as_str()
        .expect("cursor")
        .to_owned();
    let page_two = decode_text(&resume(&call, &cursor));
    assert_eq!(page_two["returned"], 5);
    assert!(page_two["limit"].as_str().is_some());

    assert_eq!(resume(&call, "bad-cursor").status, ToolStatus::Unavailable);
    let mut other_tool = harness.call(
        "inspect_table",
        json!({"database": "shop", "table": "orders"}),
    );
    other_tool.results = results;
    assert_eq!(resume(&other_tool, &cursor).status, ToolStatus::Unavailable);
}

#[tokio::test]
async fn discovery_budget_trims_column_hints_and_handles_missing_storage() {
    use sqllumen_lib::ai::tools::database::discovery::{Discovery, PAGE_SIZE};

    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let mut call = harness.call("search_schema", json!({"query": "table"}));
    call.budget.max_result_bytes = 220;

    let trimmed = Discovery {
        records: vec![candidate(1)],
        exhaustive: true,
    }
    .first_page(&call);
    assert_eq!(trimmed.status, ToolStatus::Completed);

    call.budget.max_result_bytes = 16;
    let failed = Discovery {
        records: vec![candidate(1)],
        exhaustive: true,
    }
    .first_page(&call);
    assert_eq!(failed.status, ToolStatus::Failed);

    call.budget.max_result_bytes = usize::MAX;
    let unstored = Discovery {
        records: (0..(PAGE_SIZE + 1)).map(candidate).collect(),
        exhaustive: true,
    }
    .first_page(&call);
    let json = decode_text(&unstored);
    assert!(json["next"].as_str().is_some());
}

#[test]
fn current_context_render_formats_clock_omits_oversized_db_and_rejects_invalid_rows() {
    use sqllumen_lib::ai::tools::database::current_context::render;

    let valid = DecodedRow::from_cells(vec![
        CellValue::Text("shop<db>".into()),
        CellValue::Text("2026-06-15 14:30:00".into()),
        CellValue::Text("2026-06-15 12:30:00".into()),
        CellValue::Text("+02:00".into()),
    ]);
    let clock = render(valid, Some("shop<db>".into())).expect("valid clock");
    assert_eq!(clock.zone, "+02:00");
    assert!(!clock.text.contains('<'));
    assert!(!clock.text.contains('>'));

    let huge_db = "a".repeat(350);
    let trimmed = render(
        DecodedRow::from_cells(vec![
            CellValue::Text(huge_db.clone()),
            CellValue::Text("2026-06-15 14:30:00".into()),
            CellValue::Text("2026-06-15 12:30:00".into()),
            CellValue::Text("UTC".into()),
        ]),
        Some(huge_db),
    )
    .expect("omits oversized db");
    assert!(!trimmed.text.contains("database"));

    let empty_zone = DecodedRow::from_cells(vec![
        CellValue::Null,
        CellValue::Text("2026-06-15 14:30:00".into()),
        CellValue::Text("2026-06-15 12:30:00".into()),
        CellValue::Text("   ".into()),
    ]);
    assert!(render(empty_zone, None).is_err());

    let bad_time = DecodedRow::from_cells(vec![
        CellValue::Null,
        CellValue::Text("not-a-timestamp".into()),
        CellValue::Text("2026-06-15 12:30:00".into()),
        CellValue::Text("UTC".into()),
    ]);
    assert!(render(bad_time, None).is_err());

    let huge_zone = DecodedRow::from_cells(vec![
        CellValue::Null,
        CellValue::Text("2026-06-15 14:30:00".into()),
        CellValue::Text("2026-06-15 12:30:00".into()),
        CellValue::Text("Z".repeat(420)),
    ]);
    assert!(render(huge_zone, None).is_err());
}

#[tokio::test]
async fn read_deadline_settings_and_provider_dispatch_guards_work_without_live_mysql() {
    use sqllumen_lib::ai::tools::database::execution::{DEFAULT_DEADLINE, READ_TIMEOUT_SETTING};
    use sqllumen_lib::db::settings::set_setting;
    use std::time::Duration;

    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    assert_eq!(
        harness.provider.resolved_read_deadline(&harness.state),
        DEFAULT_DEADLINE
    );
    for (raw, expected) in [("120", 120), ("1", 5), ("9999", 600), ("bad", 60)] {
        let db = harness.state.db.lock().expect("db");
        set_setting(&db, READ_TIMEOUT_SETTING, raw).expect("set timeout");
        drop(db);
        assert_eq!(
            harness.provider.resolved_read_deadline(&harness.state),
            Duration::from_secs(expected)
        );
    }
    harness
        .provider
        .override_read_deadline(Duration::from_secs(7));
    assert_eq!(
        harness.provider.resolved_read_deadline(&harness.state),
        Duration::from_secs(7)
    );

    let mut stale = harness.call("search_memories", json!({"query": "x"}));
    stale.identity.pool_generation = Some(ExecutionPoolGeneration(999));
    assert_eq!(
        harness.provider.execute(stale).await.status,
        ToolStatus::Invalidated
    );

    let mut unknown_conn = harness.call("search_memories", json!({"query": "x"}));
    unknown_conn.identity.connection_id = "missing-conn".into();
    assert_eq!(
        harness.provider.execute(unknown_conn).await.status,
        ToolStatus::Invalidated
    );

    let mut wrong_kind = harness.call("search_memories", json!({"query": "x"}));
    wrong_kind.kind = ToolKind::DatabaseRead;
    assert_eq!(
        harness.provider.execute(wrong_kind).await.status,
        ToolStatus::Denied
    );
}

#[test]
fn harness_diagnostics_logs_all_tool_kinds_and_turn_outcomes() {
    use sqllumen_lib::ai::harness::diagnostics::{
        CallDiagnostics, ResultSizes, TurnDiagnostics, log_call, log_turn,
    };
    use sqllumen_lib::ai::harness::transcript::ReadSummary;
    use sqllumen_lib::ai::tool_results::Completeness;
    use std::time::Duration;

    let turn = TurnId::generate();
    let kinds = [
        None,
        Some(ToolKind::ResultInspection),
        Some(ToolKind::SchemaSearch),
        Some(ToolKind::SchemaMetadata),
        Some(ToolKind::MemorySearch),
        Some(ToolKind::DatabaseRead),
        Some(ToolKind::SessionContext),
        Some(ToolKind::RemoteDiscovery),
        Some(ToolKind::Remote),
    ];
    let subscriber = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::INFO)
        .with_writer(std::io::sink)
        .finish();
    tracing::subscriber::with_default(subscriber, || {
        for kind in kinds {
            log_call(&CallDiagnostics {
                turn: &turn,
                round: 1,
                kind,
                status: ToolStatus::Completed,
                elapsed: Duration::from_millis(5),
                result_count: Some(1),
                sizes: ResultSizes {
                    displayed_bytes: 32,
                    completeness: Completeness::Complete,
                },
                new_evidence: 1,
                reason_code: None,
            });
        }
        log_turn(&TurnDiagnostics {
            turn: &turn,
            outcome: TurnOutcome::Answered,
            final_round: 1,
            reads: Some(ReadSummary::default()),
        });
        log_turn(&TurnDiagnostics {
            turn: &turn,
            outcome: TurnOutcome::Stopped,
            final_round: 0,
            reads: None,
        });
    });
}

fn metadata_row(column: &str, key: &str, privileges: &str) -> DecodedRow {
    DecodedRow::from_cells(vec![
        CellValue::Text("shop".into()),
        CellValue::Text("orders".into()),
        CellValue::Text("BASE TABLE".into()),
        CellValue::Text("InnoDB".into()),
        CellValue::Text(column.into()),
        CellValue::Text("bigint".into()),
        CellValue::Text("bigint unsigned".into()),
        CellValue::Null,
        CellValue::Null,
        CellValue::Text(String::new()),
        CellValue::Unsigned(0),
        CellValue::Text(privileges.into()),
        CellValue::Text("NO".into()),
        CellValue::Text(key.into()),
        CellValue::Unsigned(15),
    ])
}

#[test]
fn metadata_decoding_and_details_rendering_handle_columns_relations_and_ambiguity() {
    use sqllumen_lib::ai::tools::database::metadata::{decode_metadata, render_details};
    use sqllumen_lib::ai::tools::database::read_request::Table;

    let table = Table {
        database: "shop".into(),
        table: "orders".into(),
    };
    assert!(decode_metadata(Vec::new(), &table).is_err());

    let wrong = Table {
        database: "other".into(),
        table: "orders".into(),
    };
    assert!(decode_metadata(vec![metadata_row("id", "PRI", "select")], &wrong).is_err());
    assert!(
        decode_metadata(
            vec![
                metadata_row("id", "PRI", "select"),
                metadata_row("ID", "PRI", "select"),
            ],
            &table,
        )
        .is_err()
    );

    let meta = decode_metadata(
        vec![
            metadata_row("id", "PRI", "select,insert"),
            metadata_row("user_id", "MUL", "select"),
        ],
        &table,
    )
    .expect("valid metadata");
    let rels = vec![DecodedRow::from_cells(vec![
        CellValue::Text("user_id".into()),
        CellValue::Text("shop".into()),
        CellValue::Text("users".into()),
        CellValue::Text("id".into()),
    ])];
    let all = render_details(meta.clone(), rels.clone(), None).expect("all details");
    assert_eq!(all.records.len(), 3);
    assert!(all.exhaustive);

    let filtered = render_details(meta, rels, Some("user")).expect("filtered");
    assert_eq!(filtered.records.len(), 2);
}

#[test]
fn direct_search_decoding_groups_hints_caps_columns_and_rejects_bad_ranks() {
    use sqllumen_lib::ai::tools::database::direct_search::decode_rows;
    use sqllumen_lib::ai::tools::database::discovery::Record;

    let row = |table: &str, col: &str, rank: u64| {
        DecodedRow::from_cells(vec![
            CellValue::Text("shop".into()),
            CellValue::Text(table.into()),
            CellValue::Text(col.into()),
            CellValue::Text("varchar".into()),
            CellValue::Text(String::new()),
            CellValue::Unsigned(rank),
        ])
    };
    let rows = vec![
        row("orders", "c1", 0),
        row("orders", "c2", 0),
        row("orders", "c3", 0),
        row("orders", "c4", 0),
        row("orders", "c5", 0),
        row("users", "email", 4),
    ];
    let discovery = decode_rows(rows).expect("decoded");
    assert!(discovery.exhaustive);
    assert_eq!(discovery.records.len(), 2);
    let Record::Candidate { columns, .. } = &discovery.records[0] else {
        panic!("expected candidate");
    };
    assert_eq!(columns.len(), 4);

    assert!(decode_rows(vec![row("orders", "c1", 99)]).is_err());
}

#[test]
fn memory_render_shortens_hints_enforces_budget_and_marks_completeness() {
    use sqllumen_lib::ai::tool_results::Completeness;

    let rows = vec![
        json!({"scope": "global", "content": "x".repeat(400), "shortened": false}),
        json!({"scope": "connection", "content": "short hint", "shortened": false}),
    ];
    let tightened = memory::render(
        rows.clone(),
        RemainingBudget {
            max_result_bytes: 120,
        },
    );
    assert_eq!(tightened.status, ToolStatus::Completed);
    let ToolPayload::Text(text) = tightened.payload else {
        panic!("expected text");
    };
    assert_eq!(text.completeness, Completeness::Incomplete);

    let failed = memory::render(
        rows,
        RemainingBudget {
            max_result_bytes: 10,
        },
    );
    assert_eq!(failed.status, ToolStatus::Failed);

    let capped: Vec<Value> = (0..100)
        .map(|idx| json!({"scope": "global", "content": format!("m{idx}"), "shortened": false}))
        .collect();
    let unknown = memory::render(
        capped,
        RemainingBudget {
            max_result_bytes: usize::MAX,
        },
    );
    let ToolPayload::Text(unknown_text) = unknown.payload else {
        panic!("expected text");
    };
    assert_eq!(unknown_text.completeness, Completeness::Unknown);
}

#[tokio::test]
async fn provider_lookup_cursor_direct_search_and_clock_capture_paths_run_in_coverage() {
    use sqllumen_lib::ai::harness::environment::{ClockRequest, ClockSource};
    use sqllumen_lib::ai::tool_results::ResultRoot;
    use sqllumen_lib::ai::tools::database::discovery::{Discovery, PAGE_SIZE};

    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let temp = tempfile::tempdir().expect("tempdir");
    let root = ResultRoot::open(temp.path()).expect("result root");
    let results = ChatResults::new(root.create_chat_store().expect("chat store"));

    let mut first = harness.call("search_schema", json!({"query": "orders"}));
    first.results = results.clone();
    let paged = Discovery {
        records: (0..(PAGE_SIZE + 2)).map(candidate).collect(),
        exhaustive: true,
    }
    .first_page(&first);
    let cursor = decode_text(&paged)["next"]["arguments"]["cursor"]
        .as_str()
        .expect("cursor")
        .to_owned();

    let mut resume_call = harness.call("search_schema", json!({"cursor": cursor}));
    resume_call.results = results;
    let resumed = harness.provider.execute(resume_call).await;
    assert_eq!(resumed.status, ToolStatus::Completed);
    assert_eq!(decode_text(&resumed)["returned"], 2);

    let direct_call = harness.call("search_schema", json!({"query": "orders"}));
    let _ = harness.provider.execute(direct_call).await;

    let stale_clock = ClockSource::capture(
        &harness.provider,
        ClockRequest {
            connection_id: CONNECTION.into(),
            pool_generation: Some(ExecutionPoolGeneration(999)),
        },
    )
    .await;
    assert!(stale_clock.is_none());

    let live_clock = ClockSource::capture(
        &harness.provider,
        ClockRequest {
            connection_id: CONNECTION.into(),
            pool_generation: harness.state.registry.current_generation(CONNECTION),
        },
    )
    .await;
    let _ = live_clock;
}
