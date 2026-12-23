use mysql_async::Value;
use sqllumen_lib::mysql::logged_query::{BoundStatement, ExecuteOutcome, LoggedStatement};

use crate::common::mock_session::unreachable_pool;

#[test]
fn statements_are_text_unless_values_are_bound() {
    assert_eq!(
        LoggedStatement::text("SELECT 1"),
        LoggedStatement::Text("SELECT 1")
    );
    let bound = LoggedStatement::bound("SELECT ?", vec![Value::Int(1)]);
    let expected = LoggedStatement::Bound(BoundStatement {
        sql: "SELECT ?",
        values: vec![Value::Int(1)],
    });
    assert_eq!(bound, expected);
    let outcome = ExecuteOutcome {
        affected_rows: 1,
        last_insert_id: None,
    };
    assert_eq!(outcome.affected_rows, 1);
}

mod against_the_fake_server {
    use super::*;
    use crate::common::log_capture::LogCaptureGuard;
    use crate::common::mock_mysql_server::{
        MockCell, MockMySqlServer, MockQueryStep, MockScript, MockStreamRows, MockStreamStep,
    };
    use crate::common::mock_session::{integer_column, mock_connection_input, mock_pool};
    use futures::TryStreamExt;
    use mysql_async::prelude::Protocol;
    use opensrv_mysql::ErrorKind;
    use sqllumen_lib::mysql::cell_values::DecodedRow;
    use sqllumen_lib::mysql::connection_options::{connect_within_timeout, mysql_opts};
    use sqllumen_lib::mysql::logged_query::{
        LoggedRowStream, decoded_row_stream, execute, execute_pooled, fetch_all, fetch_all_pooled,
        fetch_first, fetch_first_pooled, query_multi_result, stream, stream_bound, stream_text,
    };
    use std::time::Duration;

    const CONNECT_TIMEOUT: Duration = Duration::from_secs(1);
    const SELECT_ROWS: &str = "SELECT n FROM numbers";
    const SELECT_BOUND: &str = "SELECT n FROM numbers WHERE n > ?";
    const UPDATE_ROWS: &str = "UPDATE numbers SET n = n + 1";
    const DELETE_BOUND: &str = "DELETE FROM numbers WHERE n = ?";
    const MISSING_TABLE: &str = "SELECT n FROM missing";
    const STREAMED: &str = "SELECT n FROM streamed";
    const MISSING_TABLE_MESSAGE: &[u8] = b"Table 'missing' doesn't exist";
    const TERMINAL_STYLING_PATTERN: &str = "\x1b\\[[0-9;]*m";

    fn numbers_row(index: usize) -> Vec<MockCell> {
        vec![MockCell::I64(
            i64::try_from(index).expect("small index") + 1,
        )]
    }

    fn script() -> MockScript {
        let rows = vec![vec![MockCell::I64(1)], vec![MockCell::I64(2)]];
        MockScript {
            steps: vec![
                MockQueryStep::with_rows(SELECT_ROWS, vec![integer_column("n")], rows.clone()),
                MockQueryStep::with_rows(SELECT_BOUND, vec![integer_column("n")], rows),
                MockQueryStep::ok_affected(UPDATE_ROWS, 3),
                MockQueryStep::ok_affected(DELETE_BOUND, 1),
                MockQueryStep::error(
                    MISSING_TABLE,
                    ErrorKind::ER_NO_SUCH_TABLE,
                    MISSING_TABLE_MESSAGE,
                ),
            ],
            stream_steps: vec![MockStreamStep::new(
                STREAMED,
                vec![integer_column("n")],
                MockStreamRows {
                    count: 3,
                    make_row: numbers_row,
                },
            )],
            ..MockScript::default()
        }
    }

    async fn connect(server: &MockMySqlServer) -> mysql_async::Conn {
        let opts = mysql_opts(&mock_connection_input(server.port)).expect("options should build");
        connect_within_timeout(opts, CONNECT_TIMEOUT)
            .await
            .expect("should connect to the fake server")
    }

    async fn streamed_numbers<P: Protocol>(rows: &mut LoggedRowStream<'_, P>) -> Vec<i64> {
        let mut numbers = Vec::new();
        while let Some(row) = rows.next_row().await.expect("rows should stream") {
            numbers.push(DecodedRow::from_row(row).signed("n").expect("integer n"));
        }
        numbers
    }

    fn plain_logs(logs: &LogCaptureGuard) -> String {
        let terminal_styling = regex::Regex::new(TERMINAL_STYLING_PATTERN).expect("valid pattern");
        terminal_styling
            .replace_all(&logs.contents(), "")
            .into_owned()
    }

    fn first_numbers(rows: &[mysql_async::Row]) -> Vec<i64> {
        rows.iter()
            .map(|row| {
                DecodedRow::from_row(row.clone())
                    .signed(0)
                    .expect("n should be an integer")
            })
            .collect()
    }

    #[tokio::test]
    async fn fetch_all_logs_the_text_sql_and_every_row() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let rows = fetch_all(&mut conn, LoggedStatement::text(SELECT_ROWS))
            .await
            .expect("rows should be fetched");

        assert_eq!(first_numbers(&rows), vec![1, 2]);
        let captured = plain_logs(&logs);
        assert!(captured.contains("mysql outgoing query"), "{captured}");
        assert!(captured.contains(SELECT_ROWS), "{captured}");
        assert!(captured.contains("n=Some(1)"), "{captured}");
        assert!(captured.contains("n=Some(2)"), "{captured}");
        assert!(captured.contains("row_count=2"), "{captured}");
    }

    #[tokio::test]
    async fn fetch_all_bound_logs_the_bind_values() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let statement = LoggedStatement::bound(SELECT_BOUND, vec![Value::Int(0)]);
        let rows = fetch_all(&mut conn, statement).await.expect("bound rows");

        assert_eq!(first_numbers(&rows), vec![1, 2]);
        let captured = plain_logs(&logs);
        assert!(
            captured.contains("mysql outgoing query (bound)"),
            "{captured}"
        );
        assert!(captured.contains("binds=[\"0\"]"), "{captured}");
        assert!(captured.contains("n=Some(2)"), "{captured}");
    }

    #[tokio::test]
    async fn fetch_first_returns_and_logs_one_row_in_both_protocols() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let text_row = fetch_first(&mut conn, LoggedStatement::text(SELECT_ROWS))
            .await
            .expect("first text row");
        let statement = LoggedStatement::bound(SELECT_BOUND, vec![Value::Int(0)]);
        let bound_row = fetch_first(&mut conn, statement)
            .await
            .expect("first bound row");

        assert_eq!(first_numbers(text_row.as_slice()), vec![1]);
        assert_eq!(first_numbers(bound_row.as_slice()), vec![1]);
        let captured = plain_logs(&logs);
        assert!(captured.contains("row_count=1"), "{captured}");
        assert!(captured.contains("n=Some(1)"), "{captured}");
    }

    #[tokio::test]
    async fn execute_reports_and_logs_affected_rows_in_both_protocols() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let updated = execute(&mut conn, LoggedStatement::text(UPDATE_ROWS))
            .await
            .expect("update should run");
        let statement = LoggedStatement::bound(DELETE_BOUND, vec![Value::Int(4)]);
        let deleted = execute(&mut conn, statement)
            .await
            .expect("delete should run");

        assert_eq!(updated.affected_rows, 3);
        assert_eq!(deleted.affected_rows, 1);
        let captured = plain_logs(&logs);
        assert!(captured.contains("mysql execute result"), "{captured}");
        assert!(captured.contains("rows_affected=3"), "{captured}");
        assert!(captured.contains("binds=[\"4\"]"), "{captured}");
    }

    #[tokio::test]
    async fn server_errors_are_returned_and_logged() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let error = fetch_all(&mut conn, LoggedStatement::text(MISSING_TABLE))
            .await
            .expect_err("a missing table is a server error");

        assert!(!error.is_fatal(), "{error}");
        let captured = plain_logs(&logs);
        assert!(captured.contains("mysql execute error"), "{captured}");
        assert!(captured.contains("doesn't exist"), "{captured}");
    }

    #[tokio::test]
    async fn multi_result_queries_log_their_sql_and_server_errors() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let error = query_multi_result(&mut conn, MISSING_TABLE)
            .await
            .expect_err("a missing table is a server error");

        assert!(!error.is_fatal(), "{error}");
        let captured = plain_logs(&logs);
        assert!(captured.contains(MISSING_TABLE), "{captured}");
        assert!(captured.contains("mysql execute error"), "{captured}");
        assert!(captured.contains("doesn't exist"), "{captured}");
    }

    #[tokio::test]
    async fn text_streams_log_each_row_and_the_final_count() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let mut rows = stream_text(&mut conn, STREAMED)
            .await
            .expect("stream should start");
        let column_names: Vec<_> = rows
            .columns()
            .iter()
            .map(|column| column.name_str().into_owned())
            .collect();
        assert_eq!(column_names, vec!["n"]);
        let numbers = streamed_numbers(&mut rows).await;
        assert_eq!(rows.rows_read(), 3);
        assert_eq!(rows.finish(), 3);

        assert_eq!(numbers, vec![1, 2, 3]);
        let captured = plain_logs(&logs);
        assert!(captured.contains(STREAMED), "{captured}");
        assert!(captured.contains("n=Some(3)"), "{captured}");
        assert!(captured.contains("row_count=3"), "{captured}");
    }

    #[tokio::test]
    async fn bound_streams_log_binds_and_rows() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let statement = BoundStatement {
            sql: SELECT_BOUND,
            values: vec![Value::Int(0)],
        };
        let mut rows = stream_bound(&mut conn, statement)
            .await
            .expect("bound stream");
        let numbers = streamed_numbers(&mut rows).await;
        rows.finish();

        assert_eq!(numbers, vec![1, 2]);
        let captured = plain_logs(&logs);
        assert!(captured.contains("binds=[\"0\"]"), "{captured}");
        assert!(captured.contains("row_count=2"), "{captured}");
    }

    #[tokio::test]
    async fn decoded_stream_preserves_columns_and_rows_in_both_protocols() {
        const BOUND_MINIMUM: i64 = 0;
        const EXPECTED: &str = include_str!("../fixtures/logged_query/decoded-stream.json");
        let expected: Vec<DecodedStream> = serde_json::from_str(EXPECTED).unwrap();
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let bound = LoggedStatement::bound(SELECT_BOUND, vec![Value::Int(BOUND_MINIMUM)]);
        let text = LoggedStatement::text(STREAMED);

        let bound_result = read_decoded_stream(&mut conn, bound).await;
        let text_result = read_decoded_stream(&mut conn, text).await;

        let results = [bound_result, text_result];
        assert_eq!(results.as_slice(), expected.as_slice());
    }

    #[derive(Debug, PartialEq, serde::Deserialize)]
    struct DecodedStream {
        columns: Vec<String>,
        numbers: Vec<i64>,
    }

    async fn read_decoded_stream(
        conn: &mut mysql_async::Conn,
        statement: LoggedStatement<'_>,
    ) -> DecodedStream {
        let rows = stream(conn, statement).await.expect("stream starts");
        let columns = rows
            .columns()
            .iter()
            .map(|column| column.name_str().into_owned())
            .collect();
        let numbers = decoded_row_stream(rows)
            .map_ok(|row| row.signed(0).expect("number column"))
            .try_collect()
            .await
            .expect("all rows decode");
        DecodedStream { columns, numbers }
    }

    #[tokio::test]
    async fn stream_start_errors_are_returned_and_logged() {
        let server = MockMySqlServer::start_with(script()).await;
        let mut conn = connect(&server).await;
        let logs = LogCaptureGuard::start();

        let started = stream_text(&mut conn, MISSING_TABLE).await;

        assert!(started.is_err());
        assert!(plain_logs(&logs).contains("mysql execute error"));
    }

    #[tokio::test]
    async fn pooled_helpers_check_out_and_log() {
        let server = MockMySqlServer::start_with(script()).await;
        let pool = mock_pool(server.port);
        let logs = LogCaptureGuard::start();

        let rows = fetch_all_pooled(&pool, LoggedStatement::text(SELECT_ROWS)).await;
        let first = fetch_first_pooled(&pool, LoggedStatement::text(SELECT_ROWS)).await;
        let updated = execute_pooled(&pool, LoggedStatement::text(UPDATE_ROWS)).await;

        assert_eq!(first_numbers(&rows.expect("pooled rows")), vec![1, 2]);
        assert_eq!(
            first_numbers(first.expect("pooled first").as_slice()),
            vec![1]
        );
        assert_eq!(updated.expect("pooled update").affected_rows, 3);
        assert!(plain_logs(&logs).contains("rows_affected=3"));
        pool.disconnect().await.expect("pool should disconnect");
    }

    #[tokio::test]
    async fn pool_checkout_failures_are_returned_and_logged() {
        let logs = LogCaptureGuard::start();

        let error = fetch_all_pooled(&unreachable_pool(), LoggedStatement::text(SELECT_ROWS))
            .await
            .expect_err("nothing listens on the unreachable port");

        let captured = plain_logs(&logs);
        assert!(captured.contains("mysql execute error"), "{captured}");
        assert!(captured.contains(&error.to_string()), "{captured}");
    }
}
