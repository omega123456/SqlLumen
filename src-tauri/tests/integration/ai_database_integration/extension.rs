use super::*;
use opensrv_mysql::ErrorKind;
use sqllumen_lib::ai::tools::database::execution::ReadLimits;

const MYSQL: &str = "mysql";
const MARIADB: &str = "mariaDb";
const SESSION_VERSION_COLUMN: usize = 2;
const DIFFERENT_BIND_VALUE: i64 = 2;

struct ServerReadTimeout {
    server: MockMySqlServer,
    response: MockQueryStep,
}

impl ServerReadTimeout {
    async fn start(engine: &str) -> Self {
        let fixture = data(READ_EXTENSION);
        let engine = &fixture[engine];
        let message = engine["message"].as_str().unwrap().to_owned().leak();
        let version = engine["version"].as_str().unwrap().to_owned().leak();
        let code = serde_json::from_value(engine["code"].clone()).unwrap();
        let mut script = script();
        script.steps[1].rows[0][SESSION_VERSION_COLUMN] = MockCell::Bytes(version.as_bytes());
        let read = mock_rows(EXECUTION, "data");
        let response =
            MockQueryStep::error(read.query, ErrorKind::ER_UNKNOWN_ERROR, message.as_bytes());
        script.steps.push(read);
        script.error_codes.insert(message.as_bytes(), code);
        let server = MockMySqlServer::start_with(script).await;
        Self { server, response }
    }

    fn next_read_times_out(&self) {
        self.server.reply_once_to_prepared(self.response.clone());
    }
}

fn retry_arguments() -> Value {
    let mut arguments = request();
    let reason = data(READ_EXTENSION)["extension"]["reason"].clone();
    arguments["longerLimit"] = serde_json::json!({"reason": reason});
    arguments
}

fn assert_timeout(read: &FinishedRead, notice: &str, seconds: &Value) {
    assert_eq!(
        read.outcome,
        ToolOutcome::ended(ToolStatus::TimedOut, fixture_text(READ_EXTENSION, notice))
    );
    assert_eq!(read.operation.terminal, OperationTerminal::TimedOut);
    assert_eq!(
        serde_json::json!(read.operation.details.time_limit_seconds),
        *seconds
    );
    assert_eq!(read.operation.metrics.rows, None);
}

fn approve(harness: &Harness, pending: &ApprovalSnapshot) {
    let approval = harness.decision(pending, ApprovalDecision::Approve);
    harness.state.assistant.decide_approval(&approval).unwrap();
}

async fn assert_retry_refused(harness: &Harness, arguments: Value) {
    let call = harness.call(READ, arguments);
    assert_eq!(
        harness.provider.execute(call).await,
        ToolOutcome::ended(
            ToolStatus::Denied,
            fixture_text(READ_EXTENSION, "retryRefused")
        )
    );
}

fn assert_read_executions(server: &MockMySqlServer, statements: &[&str]) {
    let schema = data(SCHEMA);
    let metadata = schema["metadata"]["sql"].as_str().unwrap();
    let executions: Vec<_> = server
        .prepared_executions()
        .into_iter()
        .filter(|execution| execution.sql != metadata)
        .collect();
    let actual_statements: Vec<_> = executions
        .iter()
        .map(|execution| execution.sql.as_str())
        .collect();
    assert_eq!(actual_statements, statements);
    let expected_bind = request()["filters"][0]["literal"]["value"]
        .as_i64()
        .unwrap();
    let bound: Vec<_> = executions
        .into_iter()
        .map(|execution| execution.binds)
        .collect();
    assert_eq!(
        bound,
        vec![vec![RecordedBind::Signed(expected_bind)]; statements.len()]
    );
}

#[tokio::test]
async fn timeout_allows_one_approved_retry_at_the_cap_in_auto_mode() {
    let mock = ServerReadTimeout::start(MYSQL).await;
    let harness = Harness::mock(&mock.server);
    harness.permissions(true, false);
    let fixture = data(READ_EXTENSION);
    let extension = &fixture["extension"];
    mock.next_read_times_out();
    let first = harness.start_watched().finish().await;
    assert_timeout(&first, "retryAllowed", &extension["timedOutAfterSeconds"]);
    let first_sql = first.operation.details.statement.as_deref().unwrap();

    let retry = harness.watch_read(retry_arguments());
    let pending = harness.pending().await;
    assert_eq!(
        serde_json::to_value(&pending.request.extension).unwrap(),
        *extension
    );
    assert_eq!(pending.request.limits, fixture["limits"]);
    assert_read_executions(&mock.server, &[first_sql]);
    approve(&harness, &pending);

    let finished = retry.finish().await;
    assert_eq!(output(finished.outcome), data(EXECUTION)["expected"]);
    assert_eq!(finished.operation.terminal, OperationTerminal::Completed);
    assert_eq!(
        serde_json::json!(finished.operation.details.time_limit_seconds),
        extension["requestedSeconds"]
    );
    assert_eq!(
        finished.operation.details.statement.as_deref(),
        Some(pending.request.statement.as_str())
    );

    assert_retry_refused(&harness, retry_arguments()).await;
    assert_read_executions(&mock.server, &[first_sql, &pending.request.statement]);
    assert_eq!(
        serde_json::json!(application_text(&mock.server)),
        fixture["retryControls"]
    );
}

#[tokio::test]
async fn longer_limit_without_a_timeout_never_runs_a_read() {
    let server = MockMySqlServer::start_with(script()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    assert_retry_refused(&harness, retry_arguments()).await;
    assert_read_executions(&server, &[]);
    assert_eq!(
        serde_json::json!(application_text(&server)),
        data(READ_EXTENSION)["retryRefusedBeforeTimeout"]
    );
}

#[tokio::test]
async fn longer_limit_refuses_a_read_with_a_different_bound_value() {
    let mock = ServerReadTimeout::start(MYSQL).await;
    let harness = Harness::mock(&mock.server);
    harness.permissions(true, false);
    mock.next_read_times_out();
    let first = harness.start_watched().finish().await;
    assert_eq!(first.outcome.status, ToolStatus::TimedOut);

    let mut arguments = retry_arguments();
    arguments["filters"][0]["literal"]["value"] = serde_json::json!(DIFFERENT_BIND_VALUE);
    assert_retry_refused(&harness, arguments).await;
    assert_read_executions(
        &mock.server,
        &[first.operation.details.statement.as_deref().unwrap()],
    );
}

#[tokio::test]
async fn replacing_the_pool_expires_unused_retries_in_the_same_chat() {
    let mock = ServerReadTimeout::start(MYSQL).await;
    let harness = Harness::mock(&mock.server);
    harness.permissions(true, false);
    mock.next_read_times_out();
    let first = harness.start_watched().finish().await;
    assert_eq!(first.outcome.status, ToolStatus::TimedOut);

    harness
        .state
        .registry
        .replace_pool(CONNECTION, mock_pool(mock.server.port));
    assert_retry_refused(&harness, retry_arguments()).await;
    assert_read_executions(
        &mock.server,
        &[first.operation.details.statement.as_deref().unwrap()],
    );
}

#[tokio::test]
async fn distinct_timeouts_in_one_chat_can_each_be_retried_once_in_a_later_turn() {
    let mock = ServerReadTimeout::start(MYSQL).await;
    let harness = Harness::mock(&mock.server);
    harness.permissions(true, false);
    let mut second = request();
    second["filters"][0]["literal"]["value"] = serde_json::json!(DIFFERENT_BIND_VALUE);
    for arguments in [request(), second.clone()] {
        mock.next_read_times_out();
        let read = harness.watch_read(arguments).finish().await;
        assert_eq!(read.outcome.status, ToolStatus::TimedOut);
    }

    let other_chat = harness
        .state
        .assistant
        .create_chat(&harness.session, None)
        .unwrap();
    let other_call = harness.read(&other_chat, retry_arguments());
    let outcome = harness.provider.execute(other_call).await;
    assert_eq!(outcome.status, ToolStatus::Denied);

    second["longerLimit"] = retry_arguments()["longerLimit"].clone();
    for arguments in [retry_arguments(), second] {
        let retry = harness.watch_read(arguments.clone());
        let pending = harness.pending().await;
        assert!(pending.request.extension.is_some());
        approve(&harness, &pending);
        assert_eq!(retry.finish().await.outcome.status, ToolStatus::Completed);
        assert_retry_refused(&harness, arguments).await;
    }
}

#[tokio::test]
async fn timeout_at_the_approved_cap_tells_the_model_not_to_retry() {
    let mock = ServerReadTimeout::start(MYSQL).await;
    let harness = Harness::mock(&mock.server);
    harness.permissions(true, false);
    mock.next_read_times_out();
    assert_eq!(
        harness.start_watched().finish().await.outcome.status,
        ToolStatus::TimedOut
    );

    mock.next_read_times_out();
    let retry = harness.watch_read(retry_arguments());
    approve(&harness, &harness.pending().await);
    let finished = retry.finish().await;
    assert_timeout(
        &finished,
        "timedOutAgain",
        &data(READ_EXTENSION)["extension"]["requestedSeconds"],
    );
}

#[tokio::test]
async fn timeout_with_an_equal_cap_tells_the_model_longer_reads_are_off() {
    let mock = ServerReadTimeout::start(MYSQL).await;
    let harness = Harness::mock(&mock.server);
    harness.permissions(true, false);
    let limits = ReadLimits::default();
    harness.provider.override_read_limits(ReadLimits {
        longest: limits.default,
        ..limits
    });
    mock.next_read_times_out();
    let finished = harness.start_watched().finish().await;
    assert_timeout(
        &finished,
        "requestsOff",
        &data(READ_EXTENSION)["extension"]["timedOutAfterSeconds"],
    );
    assert_retry_refused(&harness, retry_arguments()).await;
}

#[tokio::test]
async fn server_limits_precede_the_transaction_and_server_errors_report_timeout() {
    let fixture = data(READ_EXTENSION);
    for engine in [MYSQL, MARIADB] {
        let mock = ServerReadTimeout::start(engine).await;
        let harness = Harness::mock(&mock.server);
        harness.permissions(true, false);
        mock.next_read_times_out();
        let finished = harness.start_watched().finish().await;
        assert_timeout(
            &finished,
            "retryAllowed",
            &fixture["extension"]["timedOutAfterSeconds"],
        );
        assert_read_executions(
            &mock.server,
            &[finished.operation.details.statement.as_deref().unwrap()],
        );
        assert_eq!(
            serde_json::json!(application_text(&mock.server)),
            fixture[engine]["controls"]
        );
    }
}
