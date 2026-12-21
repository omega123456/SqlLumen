use super::*;
const APPROVAL: &str = include_str!("../../fixtures/assistant/approval.json");

#[tokio::test]
async fn exact_decision_consumed_once_and_transaction_is_isolated() {
    let mut script = script();
    script.steps.push(mock_rows(EXECUTION, "data"));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, true);
    let read = harness.start_watched();
    let pending = harness.pending().await;
    let sql = assert_review(&pending.request);
    let runtime = &harness.state.assistant;
    let approve = harness.decision(&pending, ApprovalDecision::Approve);
    let mut altered = approve.clone();
    altered.fingerprint = fixture_text(APPROVAL, "wrong").into();
    assert_eq!(
        runtime.decide_approval(&altered),
        Err(ApprovalError::ChangedRequest)
    );
    assert!(application_text(&server).is_empty());
    runtime.decide_approval(&approve).unwrap();
    assert_eq!(
        runtime.decide_approval(&approve),
        Err(ApprovalError::UnknownApproval)
    );
    let expected = data(EXECUTION)["expected"].clone();
    let finished = read.finish().await;
    assert_eq!(output(finished.outcome), expected);
    let metrics = finished.operation.metrics;
    let returned = expected["rows"].as_array().unwrap().len();
    assert_eq!(
        metrics.rows,
        Some(RowCount {
            returned,
            more: false
        })
    );
    assert!(metrics.elapsed_ms.is_some());
    assert_execution(&server, &sql);
    assert!(harness.state.editor_sessions.is_empty());
    let next = harness.start_watched();
    let reject = harness.decision(&harness.pending().await, ApprovalDecision::Reject);
    runtime.decide_approval(&reject).unwrap();
    let rejected = next.finish().await;
    assert_eq!(rejected.outcome.status, ToolStatus::Rejected);
    assert_eq!(rejected.operation.metrics, OperationMetrics::default());
    assert_eq!(
        serde_json::to_value(application_text(&server)).unwrap(),
        data(EXECUTION)["controls"]
    );
}

fn assert_review(review: &ApprovalRequest) -> String {
    let expected = data(APPROVAL);
    assert_eq!(review.target, expected["target"]);
    assert_eq!(review.limits, expected["limits"]);
    assert_eq!(review.extension, None);
    assert_eq!(
        serde_json::to_value(&review.bound_values).unwrap(),
        expected["binds"]
    );
    let marker = review.statement.split_whitespace().nth(3).unwrap();
    let sql = data(EXECUTION)["data"]["sql"]
        .as_str()
        .unwrap()
        .replace("{read}", marker);
    assert_eq!(review.statement, sql);
    sql
}

fn assert_execution(server: &MockMySqlServer, sql: &str) {
    assert_eq!(
        serde_json::to_value(application_text(server)).unwrap(),
        data(EXECUTION)["controls"]
    );
    let executed = server.prepared_executions();
    let [first, second, read] = executed.as_slice() else {
        panic!("{executed:?}")
    };
    assert_eq!(first.sql, data(SCHEMA)["metadata"]["sql"]);
    assert_eq!(second.sql, first.sql);
    assert_eq!(read.connection_id, second.connection_id);
    assert_eq!(read.sql, sql);
    assert_eq!(read.binds, vec![RecordedBind::Signed(1)]);
    assert!(
        server
            .recorded_queries()
            .iter()
            .filter(
                |query| query.kind == MockQueryKind::Text && query.sql != data(EXECUTION)["driver"]
            )
            .all(|query| query.connection_id == read.connection_id)
    );
}

#[tokio::test]
async fn replacement_retires_approval_not_chat_and_close_retires_owner() {
    let server = MockMySqlServer::start_with(script()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, true);
    let task = harness.start(&harness.chat);
    let stale = harness.decision(&harness.pending().await, ApprovalDecision::Approve);
    let state = &harness.state;
    let old = state.registry.lease(CONNECTION).unwrap();
    state
        .registry
        .replace_pool(CONNECTION, mock_pool(server.port));
    assert_eq!(task.await.unwrap().status, ToolStatus::Invalidated);
    let replacement = state.registry.current_generation(CONNECTION);
    assert_ne!(replacement, Some(old.generation));
    let disconnected = sqllumen_lib::mysql::registry::ConnectionStatus::Disconnected;
    assert!(!state.registry.update_lease_status(&old, disconnected));
    assert!(
        state
            .registry
            .install_pool(&old, mock_pool(server.port))
            .is_err()
    );
    assert_eq!(state.registry.current_generation(CONNECTION), replacement);
    assert_eq!(
        state.assistant.decide_approval(&stale),
        Err(ApprovalError::UnknownApproval)
    );
    let task = harness.start(&harness.chat);
    harness.pending().await;
    harness.permissions(false, false);
    assert_eq!(task.await.unwrap().status, ToolStatus::Invalidated);
    assert!(application_text(&server).is_empty());
    assert!(state.assistant.snapshot(&harness.session).is_ok());
    state.registry.remove(CONNECTION);
    assert!(state.assistant.snapshot(&harness.session).is_err());
}
