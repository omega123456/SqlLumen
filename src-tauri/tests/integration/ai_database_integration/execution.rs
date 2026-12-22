use super::*;
use opensrv_mysql::ErrorKind;
use sqllumen_lib::ai::tool_results::{Completeness, KIB};
use sqllumen_lib::ai::tools::database::{
    ReadBarrier,
    execution::{DEFAULT_READ_LIMIT_SETTING, ReadLimits},
    server_support::UNSUPPORTED_SERVER,
};
use std::time::Duration;

#[tokio::test]
async fn escaped_multibyte_previews_are_complete_rows_before_storage() {
    const MAX_BYTES: usize = 64 * KIB;
    const PREVIEW: usize = 512;
    const LIMIT: usize = 100;
    let mut script = script();
    let value = fixture_text(EXECUTION, "escaped")
        .chars()
        .cycle()
        .take(PREVIEW)
        .collect::<String>();
    let row = vec![
        MockCell::Bytes(value.clone().leak().as_bytes()),
        MockCell::I64(1),
    ];
    let sql = fixture_text(EXECUTION, "textSql");
    script.steps.push(MockQueryStep::with_rows(
        sql,
        vec![text_column("value"), integer_column("flag")],
        vec![row; LIMIT],
    ));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let mut arguments = request();
    arguments["projections"][0]["column"]["name"] = data(POLICY)["text"].clone();
    let outcome = harness
        .provider
        .execute(harness.call(READ, arguments))
        .await;
    let ToolPayload::Text(text) = outcome.payload else {
        panic!("{outcome:?}")
    };
    assert_eq!(text.completeness, Completeness::Incomplete);
    assert!(text.text.len() <= MAX_BYTES);
    let mut expected = data(EXECUTION)["expected"].clone();
    expected["omittedRows"] = true.into();
    let count = serde_json::from_value(data(EXECUTION)["escapedRows"].clone()).unwrap();
    let label = data(POLICY)["text"].clone();
    expected["rows"] = serde_json::json!(vec![
        serde_json::json!({label.as_str().unwrap(): &value});
        count
    ]);
    expected["shortenedFields"] = (0..count)
        .map(|row| serde_json::json!({"row": row, "columns": [&label]}))
        .collect();
    assert_eq!(serde_json::from_str::<Value>(&text.text).unwrap(), expected);
}

struct BoundaryRead {
    stored_rows: Vec<Vec<String>>,
    outcome: ToolOutcome,
    evidence_key: String,
    binds: Vec<Vec<RecordedBind>>,
}

async fn read_boundary_rows(rows_after_limit: usize) -> BoundaryRead {
    const LIMIT: usize = 100;
    let boundary = &data(EXECUTION)["boundary"];
    let full = boundary["repeat"]
        .as_str()
        .unwrap()
        .repeat(serde_json::from_value(boundary["width"].clone()).unwrap());
    let tail = boundary["tail"]
        .as_str()
        .unwrap()
        .repeat(serde_json::from_value(boundary["tailWidth"].clone()).unwrap());
    let mut stored_rows = vec![vec![full]; LIMIT - 1];
    stored_rows.push(vec![tail.clone()]);
    let mut returned_rows = stored_rows.clone();
    returned_rows.extend(vec![vec![tail]; rows_after_limit]);
    let cells = returned_rows
        .iter()
        .map(|row| {
            vec![
                MockCell::Bytes(row[0].clone().leak().as_bytes()),
                MockCell::I64(0),
            ]
        })
        .collect();
    let mut script = script();
    script.steps.push(MockQueryStep::with_rows(
        fixture_text(EXECUTION, "textSql"),
        vec![text_column("value"), integer_column("flag")],
        cells,
    ));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let mut arguments = request();
    arguments["projections"][0]["column"]["name"] = data(POLICY)["text"].clone();
    let call = harness.call(READ, arguments);
    let evidence_key = format!("read:{}", call.input.canonical_key);
    let outcome = harness.provider.execute(call).await;
    let binds = server
        .prepared_executions()
        .into_iter()
        .filter(|record| record.sql != data(SCHEMA)["metadata"]["sql"])
        .map(|record| record.binds)
        .collect();
    BoundaryRead {
        stored_rows,
        outcome,
        evidence_key,
        binds,
    }
}

fn boundary_expectation(read: &BoundaryRead, more_rows: bool) -> Value {
    let mut expected = data(EXECUTION)["expected"].clone();
    let label = data(POLICY)["text"].as_str().unwrap().to_string();
    expected["rows"] = read
        .stored_rows
        .iter()
        .map(|row| serde_json::json!({label.as_str(): row[0]}))
        .collect();
    expected["moreRows"] = more_rows.into();
    expected
}

#[tokio::test]
async fn exact_byte_and_row_ceiling_is_complete_and_a_probe_row_marks_more_rows() {
    const MAX_BYTES: usize = 64 * KIB;
    let exact = read_boundary_rows(0).await;
    let ToolPayload::Text(text) = &exact.outcome.payload else {
        panic!("{:?}", exact.outcome)
    };
    assert_eq!(text.completeness, Completeness::Complete);
    assert_eq!(text.text.len(), MAX_BYTES);
    assert_eq!(
        serde_json::from_str::<Value>(&text.text).unwrap(),
        boundary_expectation(&exact, false)
    );
    assert_eq!(exact.outcome.evidence, vec![exact.evidence_key.clone()]);
    assert_eq!(
        exact.outcome.row_count,
        Some(RowCount {
            returned: exact.stored_rows.len(),
            more: false
        })
    );
    assert_eq!(exact.binds, vec![vec![RecordedBind::Signed(1)]]);

    let probed = read_boundary_rows(1).await;
    let ToolPayload::Text(text) = &probed.outcome.payload else {
        panic!("{:?}", probed.outcome)
    };
    assert_eq!(text.completeness, Completeness::Incomplete);
    assert_eq!(
        serde_json::from_str::<Value>(&text.text).unwrap(),
        boundary_expectation(&probed, true)
    );
    assert_ne!(probed.outcome.evidence, vec![probed.evidence_key.clone()]);
    assert_eq!(probed.outcome.evidence.len(), 1);
    assert_eq!(
        probed.outcome.row_count,
        Some(RowCount {
            returned: probed.stored_rows.len(),
            more: true
        })
    );
}

#[tokio::test]
async fn count_with_limit_one_is_a_complete_measurement() {
    let mut script = script();
    script.steps.push(MockQueryStep::with_rows(
        fixture_text(EXECUTION, "countSql"),
        vec![integer_column("count")],
        vec![vec![MockCell::I64(0)]],
    ));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let mut arguments = request();
    arguments["projections"][0]["aggregate"] = "count".into();
    arguments["limit"] = 1.into();
    let call = harness.call(READ, arguments);
    let evidence_key = format!("read:{}", call.input.canonical_key);
    let outcome = harness.provider.execute(call).await;
    assert_eq!(outcome.evidence, vec![evidence_key]);
    let ToolPayload::Text(text) = outcome.payload else {
        panic!("{outcome:?}")
    };
    assert_eq!(text.completeness, Completeness::Complete);
    assert_eq!(
        serde_json::from_str::<Value>(&text.text).unwrap(),
        data(EXECUTION)["countExpected"]
    );
}

#[tokio::test]
async fn refuses_serializable_failed_setup_and_ddl_error_without_replay() {
    let mut serializable = script();
    serializable.steps[1].rows[0][0] =
        MockCell::Bytes(fixture_text(EXECUTION, "unsupported").as_bytes());
    let mut failed = script();
    let error = fixture_text(EXECUTION, "error").as_bytes();
    failed.steps.push(MockQueryStep::error(
        fixture_text(EXECUTION, "start"),
        ErrorKind::ER_UNKNOWN_ERROR,
        error,
    ));
    let mut changed = script();
    changed.steps.push(MockQueryStep::error(
        mock_rows(EXECUTION, "data").query,
        ErrorKind::ER_TABLE_DEF_CHANGED,
        error,
    ));
    for (scenario, status, reads, controls) in [
        (
            serializable,
            ToolStatus::Invalidated,
            false,
            "isolationRefusal",
        ),
        (failed, ToolStatus::Failed, false, "controls"),
        (changed, ToolStatus::Failed, true, "controls"),
    ] {
        let server = MockMySqlServer::start_with(scenario).await;
        let harness = Harness::mock(&server);
        harness.permissions(true, false);
        assert_eq!(harness.start(&harness.chat).await.unwrap().status, status);
        let metadata = mock_rows(SCHEMA, "metadata").query;
        let bound = server
            .prepared_executions()
            .into_iter()
            .filter(|record| record.sql != metadata)
            .map(|record| record.binds)
            .collect::<Vec<_>>();
        let expected = reads
            .then_some(vec![RecordedBind::Signed(1)])
            .into_iter()
            .collect::<Vec<_>>();
        assert_eq!(bound, expected);
        assert_eq!(
            serde_json::json!(application_text(&server)),
            data(EXECUTION)[controls]
        );
    }
}

#[tokio::test]
async fn a_server_found_to_be_unsupported_during_the_read_is_named_as_the_reason() {
    let mut old_version = script();
    old_version.steps[1].rows[0][2] = MockCell::Bytes(b"5.7.44");
    let mut missing_variable = script();
    missing_variable.steps[1] = MockQueryStep::error(
        mock_rows(EXECUTION, "session").query,
        ErrorKind::ER_UNKNOWN_SYSTEM_VARIABLE,
        b"Unknown system variable 'transaction_isolation'",
    );
    for scenario in [old_version, missing_variable] {
        let server = MockMySqlServer::start_with(scenario).await;
        let harness = Harness::mock(&server);
        harness.permissions(true, false);
        let finished = harness.start_watched().finish().await;
        assert_eq!(
            finished.outcome,
            ToolOutcome::ended(ToolStatus::Denied, UNSUPPORTED_SERVER)
        );
        assert_eq!(
            finished.operation.terminal,
            OperationTerminal::Failed {
                message: UNSUPPORTED_SERVER.into()
            }
        );
    }
}

#[tokio::test]
async fn configured_read_timeout_reaches_approval_limits_and_deadline_enforces_timeout() {
    const APPROVAL: &str = include_str!("../../fixtures/assistant/approval.json");
    const TEST_DEADLINE: Duration = Duration::from_millis(250);
    const TEST_CAP: Duration = Duration::from_millis(750);

    let mut script_ok = script();
    script_ok.steps.push(mock_rows(EXECUTION, "data"));
    let server_ok = MockMySqlServer::start_with(script_ok).await;
    let harness_ok = Harness::mock(&server_ok);
    {
        let conn = harness_ok.state.db.lock().expect("db lock");
        sqllumen_lib::db::settings::set_setting(
            &conn,
            DEFAULT_READ_LIMIT_SETTING,
            fixture_text(READ_EXTENSION, "customDefault"),
        )
        .expect("timeout setting saved");
    }
    harness_ok.permissions(true, true);
    let task = harness_ok.start_watched();
    let pending = harness_ok.pending().await;
    let expected = data(APPROVAL);
    assert_eq!(pending.request.limits, expected["longerDeadlineLimits"]);
    let reject = harness_ok.decision(&pending, ApprovalDecision::Reject);
    harness_ok
        .state
        .assistant
        .decide_approval(&reject)
        .expect("reject approval");
    let finished = task.finish().await;
    assert_eq!(finished.outcome.status, ToolStatus::Rejected);
    assert_eq!(
        serde_json::json!(finished.operation.details.time_limit_seconds),
        expected["longerDeadlineSeconds"]
    );

    let mut script_timeout = script();
    script_timeout.steps.push(mock_rows(EXECUTION, "data"));
    let server_timeout = MockMySqlServer::start_with(script_timeout).await;
    let harness_timeout = Harness::mock(&server_timeout);
    harness_timeout.permissions(true, false);
    harness_timeout.provider.override_read_limits(ReadLimits {
        default: TEST_DEADLINE,
        longest: TEST_CAP,
    });
    let barrier = ReadBarrier::default();
    harness_timeout.provider.hold_after_read(barrier.clone());
    let task = harness_timeout.start_watched();
    tokio::time::timeout(TEST_CAP, barrier.ready.notified())
        .await
        .expect("read reached the barrier");
    let finished = task.finish().await;
    assert_eq!(finished.outcome.status, ToolStatus::TimedOut);
    assert_eq!(finished.operation.terminal, OperationTerminal::TimedOut);
}
