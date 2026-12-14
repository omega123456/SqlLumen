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
