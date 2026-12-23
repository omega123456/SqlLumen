use super::*;
use crate::common::log_capture::LogCaptureGuard;
use opensrv_mysql::ErrorKind;

#[derive(serde::Deserialize)]
struct RollbackFailure {
    query: String,
    error: String,
    outcome: String,
    log: String,
}

#[tokio::test]
async fn a_failed_rollback_discards_the_checkout_and_returns_no_rows() {
    let failure: RollbackFailure =
        serde_json::from_value(data(EXECUTION)["rollbackFailure"].clone())
            .expect("rollback failure fixture");
    let mut script = script();
    script.steps.push(mock_rows(EXECUTION, "data"));
    let server = MockMySqlServer::start_with(script).await;
    let rollback_error = failure.error.into_bytes().leak();
    server.reply_once_to_text(MockQueryStep::error(
        failure.query.clone().leak(),
        ErrorKind::ER_UNKNOWN_ERROR,
        rollback_error,
    ));
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let diagnostics = LogCaptureGuard::start();

    let failed = harness.start_watched().finish().await;

    assert_eq!(
        failed.outcome,
        ToolOutcome::ended(ToolStatus::Failed, &failure.outcome)
    );
    assert_eq!(
        failed.operation.terminal,
        OperationTerminal::Failed {
            message: failure.outcome
        }
    );
    assert_eq!(failed.operation.metrics.rows, None);
    assert!(diagnostics.contents().contains(&failure.log));
    assert_eq!(
        serde_json::json!(application_text(&server)),
        data(EXECUTION)["controls"]
    );
    let discarded = server
        .connection_that_sent(&failure.query)
        .expect("rollback was sent");

    let completed = harness
        .start(&harness.chat)
        .await
        .expect("the next read finishes");

    assert_eq!(output(completed), data(EXECUTION)["expected"]);
    let executions = server.prepared_executions();
    let resumed = executions
        .last()
        .expect("the next read reaches the database");
    assert_ne!(resumed.connection_id, discarded);
}

#[tokio::test]
async fn an_approved_read_is_invalidated_when_its_column_declaration_changes() {
    let server = MockMySqlServer::start_with(script()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, true);
    let task = harness.start_watched();
    let pending = harness.pending().await;
    let fixture = data(EXECUTION);
    let change = &fixture["metadataChange"];
    let declaration: usize = serde_json::from_value(change["declarationColumn"].clone()).unwrap();
    let message = change["outcome"].as_str().unwrap();
    let mut changed_metadata = mock_rows(SCHEMA, "metadata");
    changed_metadata.rows[0][declaration] = mock_cell(&change["widenedDeclaration"]);
    let metadata_sql = changed_metadata.query;
    server.reply_once_to_prepared(changed_metadata);

    let approve = harness.decision(&pending, ApprovalDecision::Approve);
    harness.state.assistant.decide_approval(&approve).unwrap();
    let finished = task.finish().await;

    assert_eq!(
        finished.outcome,
        ToolOutcome::ended(ToolStatus::Invalidated, message)
    );
    assert_eq!(
        finished.operation.terminal,
        OperationTerminal::Invalidated {
            reason: message.to_string()
        }
    );
    assert_eq!(finished.operation.metrics.rows, None);
    let recorded = server.prepared_executions();
    let statements: Vec<_> = recorded.iter().map(|call| call.sql.as_str()).collect();
    let expected_metadata_lookups = [metadata_sql; 2];
    assert_eq!(statements, expected_metadata_lookups);
}
