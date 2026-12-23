use std::time::{Duration, Instant};

use opensrv_mysql::ErrorKind;
use sqllumen_lib::commands::sql_dump::{
    StartImportInput, get_import_progress_impl, start_sql_import_impl,
};
use sqllumen_lib::export::sql_import::{SqlImportJob, execute_sql_import};
use sqllumen_lib::state::{ImportJobProgress, ImportJobStatus};

use crate::common;
use crate::common::job_polling::wait_for_import;
use crate::common::log_capture::LogCaptureGuard;
use crate::common::mock_mysql_server::{MockMySqlServer, MockQueryStep};
use crate::common::mock_session::{mock_connection, mock_pool};

const TIMEOUT_DEADLINE: Duration = Duration::from_millis(1500);
const HELD_JOB_ID: &str = "job-held";
const IMPORT_DIAGNOSTICS: &str = include_str!("../fixtures/sql_import/execution-diagnostics.json");
const FAILING_FIRST_SCRIPT: &str = "INSERT INTO broken VALUES (2);\nINSERT INTO t VALUES (3);\n";
const FAILING_ONLY_SCRIPT: &str = "INSERT INTO broken VALUES (2);\n";
const IMPORT_SCRIPT: &str =
    "INSERT INTO t VALUES (1);\nINSERT INTO broken VALUES (2);\nINSERT INTO t VALUES (3);\n";

fn failed_statements(progress: &ImportJobProgress) -> Vec<(usize, &str)> {
    progress
        .errors
        .iter()
        .map(|error| (error.statement_index, error.sql_preview.as_str()))
        .collect()
}

fn import_steps() -> Vec<MockQueryStep> {
    vec![
        MockQueryStep::ok_affected("INSERT INTO t VALUES (1)", 1),
        MockQueryStep::error(
            "INSERT INTO broken VALUES (2)",
            ErrorKind::ER_NO_SUCH_TABLE,
            b"Table 'broken' doesn't exist",
        ),
        MockQueryStep::ok_affected("INSERT INTO t VALUES (3)", 2),
    ]
}

fn write_script(dir: &tempfile::TempDir, content: &str) -> String {
    let path = dir.path().join("import.sql");
    std::fs::write(&path, content).expect("write import script");
    path.to_string_lossy().into_owned()
}

fn import_input(file_path: String, stop_on_error: bool) -> StartImportInput {
    StartImportInput {
        connection_id: "conn-import".to_string(),
        file_path,
        stop_on_error,
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_missing_script_fails_the_job() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let state = common::test_app_state();
    let dir = tempfile::tempdir().expect("temp dir");
    let missing = dir
        .path()
        .join("missing.sql")
        .to_string_lossy()
        .into_owned();

    let job_id =
        start_sql_import_impl(&state, import_input(missing, false), mock_pool(server.port))
            .await
            .expect("import starts");
    let progress = wait_for_import(&state, &job_id).await;

    assert_eq!(progress.status, ImportJobStatus::Failed);
}

fn cancelled_progress(job_id: &str) -> ImportJobProgress {
    ImportJobProgress {
        job_id: job_id.to_string(),
        status: ImportJobStatus::Running,
        statements_total: 0,
        statements_done: 0,
        errors: Vec::new(),
        stop_on_error: false,
        cancel_requested: true,
        completed_at: None,
    }
}

fn assert_import_diagnostic(logs: &LogCaptureGuard, outcome: &str) {
    let expected: serde_json::Value = serde_json::from_str(IMPORT_DIAGNOSTICS).unwrap();
    let message = expected[outcome].as_str().expect("expected diagnostic");
    let captured = logs.contents();
    assert!(captured.contains(message), "{captured}");
}

struct HeldImport {
    script: &'static str,
    stop_on_error: bool,
    cancel_requested: bool,
}

fn held_progress(import: &HeldImport) -> ImportJobProgress {
    ImportJobProgress {
        stop_on_error: import.stop_on_error,
        cancel_requested: import.cancel_requested,
        ..cancelled_progress(HELD_JOB_ID)
    }
}

async fn run_held_import(import: HeldImport) -> ImportJobProgress {
    let server = MockMySqlServer::start_script(import_steps()).await;
    let mut conn = mock_connection(server.port).await;
    let state = common::test_app_state();
    let dir = tempfile::tempdir().expect("temp dir");
    let file_path = write_script(&dir, import.script);
    state
        .import_jobs
        .write()
        .expect("import jobs lock")
        .insert(HELD_JOB_ID.to_string(), held_progress(&import));
    let import_jobs = std::sync::Arc::clone(&state.import_jobs);
    let history_db = std::sync::Arc::clone(&state.db);

    let outcome = tokio::task::spawn_blocking(move || {
        let job = SqlImportJob {
            file_path: &file_path,
            stop_on_error: import.stop_on_error,
            job_id: HELD_JOB_ID,
            import_jobs: &import_jobs,
            history_db: &history_db,
            connection_id: "conn-import",
        };
        execute_sql_import(&mut conn, &job)
    })
    .await
    .expect("import task");

    assert!(outcome.is_ok(), "{outcome:?}");
    get_import_progress_impl(&state, HELD_JOB_ID).expect("job")
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_held_connection_import_cancelled_before_the_first_statement_runs_nothing() {
    let diagnostics = LogCaptureGuard::start();
    let progress = run_held_import(HeldImport {
        script: IMPORT_SCRIPT,
        stop_on_error: false,
        cancel_requested: true,
    })
    .await;

    assert_eq!(progress.status, ImportJobStatus::Cancelled);
    assert_eq!(progress.statements_total, 3);
    assert_eq!(progress.statements_done, 0);
    assert_import_diagnostic(&diagnostics, "cancelled");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_held_connection_import_stops_at_the_first_failing_statement() {
    let diagnostics = LogCaptureGuard::start();
    let progress = run_held_import(HeldImport {
        script: FAILING_FIRST_SCRIPT,
        stop_on_error: true,
        cancel_requested: false,
    })
    .await;

    assert_eq!(progress.status, ImportJobStatus::Failed);
    assert_eq!(progress.statements_done, 1);
    assert_eq!(
        failed_statements(&progress),
        vec![(0, "INSERT INTO broken VALUES (2)")]
    );
    assert_import_diagnostic(&diagnostics, "stopped");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_held_connection_import_that_continues_past_errors_completes() {
    let diagnostics = LogCaptureGuard::start();
    let progress = run_held_import(HeldImport {
        script: FAILING_ONLY_SCRIPT,
        stop_on_error: false,
        cancel_requested: false,
    })
    .await;

    assert_eq!(progress.status, ImportJobStatus::Completed);
    assert_eq!(progress.statements_done, 1);
    assert_eq!(
        failed_statements(&progress),
        vec![(0, "INSERT INTO broken VALUES (2)")]
    );
    assert_import_diagnostic(&diagnostics, "completed");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_silent_server_fails_the_import_with_the_checkout_timeout() {
    let listener = common::silent_listener::SilentListener::start().await;
    let state = common::test_app_state();
    let dir = tempfile::tempdir().expect("temp dir");
    let input = import_input(write_script(&dir, IMPORT_SCRIPT), false);
    let started = Instant::now();

    let job_id = start_sql_import_impl(&state, input, mock_pool(listener.port))
        .await
        .expect("the job id is returned before any connection is made");
    let progress = wait_for_import(&state, &job_id).await;

    assert!(
        started.elapsed() < TIMEOUT_DEADLINE,
        "{:?}",
        started.elapsed()
    );
    assert_eq!(progress.status, ImportJobStatus::Failed);
    let failure = progress.errors.last().expect("the failure is recorded");
    assert!(failure.error_message.contains("timed out"), "{failure:?}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cancel_requested_before_the_first_statement_cancels_the_import() {
    let server = MockMySqlServer::start_script(import_steps()).await;
    let state = common::test_app_state();
    let dir = tempfile::tempdir().expect("temp dir");
    let file_path = write_script(&dir, IMPORT_SCRIPT);
    state
        .import_jobs
        .write()
        .expect("import jobs lock")
        .insert("job-cancel".to_string(), cancelled_progress("job-cancel"));
    let import_jobs = std::sync::Arc::clone(&state.import_jobs);
    let history_db = std::sync::Arc::clone(&state.db);
    let pool = mock_pool(server.port);

    let outcome = tokio::task::spawn_blocking(move || {
        let job = SqlImportJob {
            file_path: &file_path,
            stop_on_error: false,
            job_id: "job-cancel",
            import_jobs: &import_jobs,
            history_db: &history_db,
            connection_id: "conn-import",
        };
        sqllumen_lib::export::sql_import::run_sql_import_job(&pool, &job)
    })
    .await
    .expect("import task");

    assert!(outcome.is_ok());
    let progress = get_import_progress_impl(&state, "job-cancel").expect("job");
    assert_eq!(progress.status, ImportJobStatus::Cancelled);
    assert_eq!(progress.statements_done, 0);
}

mod against_the_mock_server {
    use super::*;

    async fn run_import(script: &str, stop_on_error: bool) -> ImportJobProgress {
        let server = MockMySqlServer::start_script(import_steps()).await;
        let state = common::test_app_state();
        let dir = tempfile::tempdir().expect("temp dir");
        let input = import_input(write_script(&dir, script), stop_on_error);
        let job_id = start_sql_import_impl(&state, input, mock_pool(server.port))
            .await
            .expect("import starts");
        wait_for_import(&state, &job_id).await
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_clean_script_completes_every_statement() {
        let progress = run_import(
            "INSERT INTO t VALUES (1);\nINSERT INTO t VALUES (3);\n",
            false,
        )
        .await;

        assert_eq!(progress.status, ImportJobStatus::Completed);
        assert_eq!(progress.statements_total, 2);
        assert_eq!(progress.statements_done, 2);
        assert!(progress.errors.is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn errors_are_collected_when_the_import_continues() {
        let progress = run_import(IMPORT_SCRIPT, false).await;

        assert_eq!(progress.status, ImportJobStatus::Completed);
        assert_eq!(progress.statements_done, 3);
        assert_eq!(
            failed_statements(&progress),
            vec![(1, "INSERT INTO broken VALUES (2)")]
        );
        assert!(progress.errors[0].error_message.contains("broken"));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn stop_on_error_fails_the_job_at_the_first_error() {
        let progress = run_import(IMPORT_SCRIPT, true).await;

        assert_eq!(progress.status, ImportJobStatus::Failed);
        assert_eq!(progress.statements_done, 2);
        assert_eq!(
            failed_statements(&progress),
            vec![(1, "INSERT INTO broken VALUES (2)")]
        );
    }

    const TRANSFER_TIME_ZONE_SQL: &str = "SET time_zone='+00:00'";

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_import_executes_no_script_statements_when_the_utc_setting_fails() {
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../fixtures/sql_import/time-zone-refusal.json"
        ))
        .expect("load transfer refusal fixture");
        let server = MockMySqlServer::start_script(import_steps()).await;
        let refusal = fixture["serverError"].as_str().unwrap().to_owned().leak();
        server.reply_once_to_text(MockQueryStep::error(
            TRANSFER_TIME_ZONE_SQL,
            ErrorKind::ER_UNKNOWN_ERROR,
            refusal.as_bytes(),
        ));
        let state = common::test_app_state();
        let dir = tempfile::tempdir().expect("temp dir");
        let input = import_input(write_script(&dir, IMPORT_SCRIPT), false);

        let job_id = start_sql_import_impl(&state, input, mock_pool(server.port))
            .await
            .expect("import starts");
        let progress = wait_for_import(&state, &job_id).await;

        assert_eq!(progress.status, ImportJobStatus::Failed);
        assert_eq!(serde_json::json!(progress.errors), fixture["errors"]);
        assert_eq!(serde_json::json!(server.text_queries()), fixture["queries"]);
        assert!(server.prepared_executions().is_empty());
    }

    const ROUTINE_SCRIPT: &str = "USE shop;\n\
    SET FOREIGN_KEY_CHECKS=0;\n\
    CREATE TABLE t (id int);\n\
    INSERT INTO t VALUES (1);\n\
    INSERT INTO t VALUES (3);\n\
    DELIMITER ;;\n\
    CREATE PROCEDURE refresh_totals() BEGIN SELECT 1; END;;\n\
    DELIMITER ;\n";
    const ROUTINE_SCRIPT_STATEMENTS: [&str; 6] = [
        "USE shop",
        "SET FOREIGN_KEY_CHECKS=0",
        "CREATE TABLE t (id int)",
        "INSERT INTO t VALUES (1)",
        "INSERT INTO t VALUES (3)",
        "CREATE PROCEDURE refresh_totals() BEGIN SELECT 1; END",
    ];

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_import_runs_every_statement_as_text_on_one_utc_connection() {
        use crate::common::mock_mysql_server::MockQueryKind;

        let server = MockMySqlServer::start_script(import_steps()).await;
        let state = common::test_app_state();
        let dir = tempfile::tempdir().expect("temp dir");
        let input = import_input(write_script(&dir, ROUTINE_SCRIPT), true);
        let job_id = start_sql_import_impl(&state, input, mock_pool(server.port))
            .await
            .expect("import starts");
        let progress = wait_for_import(&state, &job_id).await;
        assert_eq!(progress.status, ImportJobStatus::Completed, "{progress:?}");
        assert_eq!(progress.statements_done, ROUTINE_SCRIPT_STATEMENTS.len());

        let import_connection = server
            .connection_that_sent(TRANSFER_TIME_ZONE_SQL)
            .expect("UTC was set");
        let recorded = server.queries_on_connection(import_connection);
        let statements: Vec<&str> = recorded.iter().map(|query| query.sql.as_str()).collect();
        let utc_position = statements
            .iter()
            .position(|statement| *statement == TRANSFER_TIME_ZONE_SQL)
            .expect("UTC statement");
        let script_statements = &statements[utc_position + 1..];
        assert_eq!(
            script_statements, ROUTINE_SCRIPT_STATEMENTS,
            "{statements:?}"
        );
        let is_never_prepared = recorded
            .iter()
            .all(|query| query.kind != MockQueryKind::Prepared);
        assert!(is_never_prepared, "{recorded:?}");
    }
}
