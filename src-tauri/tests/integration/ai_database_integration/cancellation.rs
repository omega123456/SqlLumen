use super::*;
use sqllumen_lib::mysql::{
    logged_query::{self, LoggedStatement},
    pool::{connection_thread_id, kill_query_sql},
};
use std::time::Duration;

#[tokio::test]
async fn cached_execution_after_interrupt_reuses_same_thread_without_late_kill() {
    let server = MockMySqlServer::start_with(streams()).await;
    let pool = mock_pool(server.port);
    let mut connection = pool.checkout().await.unwrap();
    let thread = connection_thread_id(&connection);
    let mut control = pool.checkout().await.unwrap();
    let sql = mock_rows(EXECUTION, "data")
        .query
        .replace("{read}", fixture_text(EXECUTION, "alias"));
    let statement = |value: i64| LoggedStatement::bound(&sql, vec![value.into()]);
    let mut stream = logged_query::stream(&mut connection, statement(1))
        .await
        .unwrap();
    stream.next_decoded().await.unwrap().unwrap();
    logged_query::execute(&mut control, LoggedStatement::text(&kill_query_sql(thread)))
        .await
        .unwrap();
    let error = loop {
        match stream.next_decoded().await {
            Ok(Some(_)) => continue,
            Ok(None) => panic!("stream was not interrupted"),
            Err(error) => break error,
        }
    };
    stream.finish();
    let mysql_async::Error::Server(error) = error else {
        panic!("expected interruption")
    };
    assert_eq!(
        error.code,
        opensrv_mysql::ErrorKind::ER_QUERY_INTERRUPTED as u16
    );
    let rows = logged_query::fetch_decoded(&mut connection, statement(0))
        .await
        .unwrap();
    let values = rows
        .iter()
        .map(|row| serde_json::json!({"id": row.signed(0).unwrap()}))
        .collect::<Vec<_>>();
    assert_eq!(serde_json::json!(values), data(EXPECTED)["rows"]);
    let executions = server.prepared_executions();
    let first = &executions[0];
    let expected = [1, 0].map(|value| PreparedExecution {
        connection_id: thread.try_into().unwrap(),
        statement_id: first.statement_id,
        sql: sql.clone(),
        binds: vec![RecordedBind::Signed(value)],
    });
    assert_eq!(executions, expected);
}

#[tokio::test]
async fn stop_waiting_for_control_checkout_never_moves_to_replacement() {
    let server = MockMySqlServer::start_with(streams()).await;
    let pool = mock_pool(server.port);
    let harness = Harness::new(pool.clone());
    harness.permissions(true, false);
    let task = harness.start(&harness.chat);
    active(&server, 1).await;
    let thread = *server.active_streams().keys().next().unwrap();
    let blocker = pool.checkout().await.unwrap();
    let operation = harness.operations.list().pop().unwrap();
    harness
        .operations
        .request_stop(&operation.operation_id)
        .unwrap();
    tokio::task::yield_now().await;
    let replacement = MockMySqlServer::start_with(streams()).await;
    harness
        .state
        .registry
        .replace_pool(CONNECTION, mock_pool(replacement.port));
    drop(blocker);
    assert_eq!(task.await.unwrap().status, ToolStatus::Cancelled);
    assert_eq!(server.killed_thread_ids(), vec![thread]);
    assert!(replacement.recorded_queries().is_empty());
    let disconnected = harness.start(&harness.chat);
    active(&replacement, 1).await;
    harness.state.registry.remove(CONNECTION);
    assert_eq!(disconnected.await.unwrap().status, ToolStatus::Cancelled);
    assert!(harness.operations.list().is_empty());
}
const EXPECTED: &str = include_str!("../../fixtures/assistant/cancellation.json");
const APPROVAL: &str = include_str!("../../fixtures/assistant/approval.json");
const PAUSE: Duration = Duration::from_millis(20);
const RETRY_PAUSE: Duration = Duration::from_millis(250);
const RETRY_DEADLINE: Duration = Duration::from_secs(3);
fn rows(index: usize) -> Vec<MockCell> {
    vec![MockCell::I64(index.try_into().unwrap())]
}
fn streams() -> MockScript {
    streams_with_pause(PAUSE)
}
fn streams_with_pause(pause: Duration) -> MockScript {
    let mut script = script();
    let data_step = mock_rows(EXECUTION, "data");
    let count = data(EXPECTED)["rows"].as_array().unwrap().len();
    let mut stream = MockStreamStep::new(
        data_step.query,
        data_step.columns,
        MockStreamRows {
            count,
            make_row: rows,
        },
    );
    stream.stops_on_kill = true;
    stream.throttle = Some(StreamThrottle::after_every_row(pause));
    script.stream_steps.push(stream);
    script
}
async fn active(server: &MockMySqlServer, count: usize) {
    assert!(
        wait_until(BACKGROUND_WORK_DEADLINE, || server.active_streams().len()
            == count)
        .await
    );
}

#[tokio::test]
async fn targeted_stop_does_not_hit_peer_reuse_or_replacement() {
    let server = MockMySqlServer::start_with(streams()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let target = harness.start(&harness.chat);
    active(&server, 1).await;
    let operation = harness.operations.list().pop().unwrap();
    let thread = *server.active_streams().keys().next().unwrap();
    let peer = harness
        .state
        .assistant
        .create_chat(&harness.session, None)
        .unwrap();
    let other = harness.start(&peer);
    active(&server, 2).await;
    let queued = harness.start(&harness.chat);
    assert!(
        wait_until(BACKGROUND_WORK_DEADLINE, || harness
            .operations
            .list()
            .iter()
            .any(|entry| matches!(entry.state, OperationState::Queued { .. })))
        .await
    );
    let replacement = MockMySqlServer::start_with(streams()).await;
    harness
        .state
        .registry
        .replace_pool(CONNECTION, mock_pool(replacement.port));
    assert_eq!(queued.await.unwrap().status, ToolStatus::Invalidated);
    assert!(replacement.recorded_queries().is_empty());
    let fresh = harness
        .state
        .assistant
        .create_chat(&harness.session, None)
        .unwrap();
    let fresh_read = harness.start(&fresh);
    active(&replacement, 1).await;
    assert!(replacement.active_streams().contains_key(&thread));
    harness
        .operations
        .request_stop(&operation.operation_id)
        .unwrap();
    assert_eq!(target.await.unwrap().status, ToolStatus::Cancelled);
    assert_eq!(server.killed_thread_ids(), vec![thread]);
    assert_eq!(output(other.await.unwrap()), data(EXPECTED));
    assert_eq!(output(fresh_read.await.unwrap()), data(EXPECTED));
    assert!(replacement.killed_thread_ids().is_empty());
    assert_eq!(
        output(harness.start(&harness.chat).await.unwrap()),
        data(EXPECTED)
    );
}

#[tokio::test]
async fn caps_and_cancellable_queue_survive_access_change() {
    let server = MockMySqlServer::start_with(streams()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let first = harness.start(&harness.chat);
    active(&server, 1).await;
    let duplicate = harness.start(&harness.chat);
    let queued = || {
        harness
            .operations
            .list()
            .into_iter()
            .find(|operation| matches!(operation.state, OperationState::Queued { .. }))
    };
    assert!(wait_until(BACKGROUND_WORK_DEADLINE, || queued().is_some()).await);
    harness
        .operations
        .request_stop(&queued().unwrap().operation_id)
        .unwrap();
    assert_eq!(duplicate.await.unwrap().status, ToolStatus::Cancelled);
    let another_chat = || {
        harness
            .state
            .assistant
            .create_chat(&harness.session, None)
            .unwrap()
    };
    let second = harness.start(&another_chat());
    let third = harness.start(&another_chat());
    active(&server, 3).await;
    let queued_chat = another_chat();
    let fourth = harness.start(&queued_chat);
    assert!(wait_until(BACKGROUND_WORK_DEADLINE, || queued().is_some()).await);
    let approval_required = AccessOverrides {
        allow_select: AccessSetting::Inherit,
        require_approval: AccessSetting::On,
    };
    harness.override_access(&queued_chat, approval_required);
    assert_eq!(fourth.await.unwrap().status, ToolStatus::Invalidated);
    harness.permissions(false, true);
    for task in [first, second, third] {
        assert_eq!(output(task.await.unwrap()), data(EXPECTED));
    }
    assert!(harness.operations.list().is_empty());
}

#[tokio::test]
async fn failed_stop_remains_visible_until_original_stream_settles() {
    let mut script = streams();
    let verify = fixture_text(EXECUTION, "verify");
    script.steps.push(MockQueryStep::with_rows(
        verify,
        vec![integer_column("ID")],
        vec![],
    ));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let task = harness.start(&harness.chat);
    active(&server, 1).await;
    let operation = harness.operations.list().pop().unwrap();
    harness
        .operations
        .request_stop(&operation.operation_id)
        .unwrap();
    assert!(
        wait_until(BACKGROUND_WORK_DEADLINE, || harness
            .operations
            .list()
            .iter()
            .any(|entry| matches!(
                entry.state,
                OperationState::StopFailed { .. }
            )))
        .await
    );
    assert!(server.killed_thread_ids().is_empty());
    assert_eq!(task.await.unwrap().status, ToolStatus::Failed);
    assert!(harness.operations.list().is_empty());
}

#[tokio::test]
async fn failed_stop_can_be_retried_and_exposes_bound_values_on_running_reads() {
    let server = MockMySqlServer::start_with(streams_with_pause(RETRY_PAUSE)).await;
    let pool = mock_pool(server.port);
    let harness = Harness::new(pool.clone());
    harness.permissions(true, false);
    let task = harness.start(&harness.chat);
    active(&server, 1).await;
    let thread = *server.active_streams().keys().next().unwrap();
    let operation = harness.operations.list().pop().unwrap();
    assert_eq!(
        serde_json::to_value(&operation.details.bound_values).unwrap(),
        data(APPROVAL)["binds"]
    );
    assert!(!operation.details.label.starts_with('['));
    let blocker = pool.checkout().await.unwrap();
    let first_stop = harness
        .operations
        .request_stop(&operation.operation_id)
        .unwrap();
    assert_eq!(first_stop.state, OperationState::Stopping);
    assert!(
        harness
            .operations
            .request_stop(&operation.operation_id)
            .is_none()
    );
    assert!(
        wait_until(RETRY_DEADLINE, || harness.operations.list().iter().any(
            |entry| matches!(entry.state, OperationState::StopFailed { .. })
        ))
        .await
    );
    assert!(server.killed_thread_ids().is_empty());
    drop(blocker);
    let retry_stop = harness
        .operations
        .request_stop(&operation.operation_id)
        .unwrap();
    assert_eq!(retry_stop.state, OperationState::Stopping);
    assert_eq!(task.await.unwrap().status, ToolStatus::Cancelled);
    assert_eq!(server.killed_thread_ids(), vec![thread]);
    assert!(harness.operations.list().is_empty());
}

#[tokio::test]
async fn virtual_deadline_stops_original_read() {
    let server = MockMySqlServer::start_with(streams()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let task = harness.start(&harness.chat);
    active(&server, 1).await;
    tokio::time::pause();
    let limits = harness.provider.resolved_read_limits(&harness.state);
    tokio::time::advance(limits.default).await;
    tokio::time::resume();
    assert_eq!(task.await.unwrap().status, ToolStatus::TimedOut);
    assert!(harness.operations.list().is_empty());
}
