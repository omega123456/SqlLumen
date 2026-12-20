use super::*;
use futures::FutureExt;
use mysql_async::Conn;
use sqllumen_lib::ai::tools::database::ReadBarrier;
use sqllumen_lib::mysql::{
    logged_query::{self, LoggedStatement},
    pool::{ConnectionParams, create_pool},
};
use std::panic::AssertUnwindSafe;
const LIVE: &str = include_str!("../../fixtures/assistant/live_reads.json");
const READER: &str = "MYSQL_TEST_URL";
const ADMIN: &str = "MYSQL_FIXTURE_ADMIN_URL";
const FIXTURE: &str = "MYSQL_FIXTURE_ID";
const FAMILY: &str = "MYSQL_FIXTURE_FAMILY";

fn params(variable: &str, role: &str) -> ConnectionParams {
    let url = std::env::var(variable).expect("disposable fixture URL required");
    let opts = mysql_async::Opts::from_url(&url).expect("valid fixture URL");
    assert_eq!(opts.ip_or_hostname(), MOCK_HOST);
    assert_eq!(opts.user(), Some(fixture_text(LIVE, role)));
    let mut input = mock_connection_input(opts.tcp_port());
    input.username = opts.user().unwrap().into();
    input.password = opts.pass().unwrap().into();
    input
}
async fn execute(connection: &mut Conn, key: &str) {
    let fixture = data(LIVE);
    for statement in fixture[key].as_array().unwrap() {
        logged_query::execute(
            connection,
            LoggedStatement::text(statement.as_str().unwrap()),
        )
        .await
        .unwrap();
    }
}
async fn identity(admin: &mut Conn) {
    let row = logged_query::fetch_first_decoded(
        admin,
        LoggedStatement::text(fixture_text(LIVE, "version")),
    )
    .await
    .unwrap()
    .unwrap();
    let family = std::env::var(FAMILY).unwrap();
    let version = row.required_text(0).unwrap();
    let host = row.required_text(1).unwrap();
    assert!(matches!(family.as_str(), "mysql" | "mariadb"));
    assert!(version.starts_with(fixture_text(LIVE, &family)));
    assert_eq!(version.contains("MariaDB"), family == "mariadb");
    assert!(host.starts_with("sqllumen-phase2-"));
    assert_eq!(host, std::env::var(FIXTURE).unwrap());
    println!("fixture={host} server={version}");
}

#[tokio::test]
#[ignore = "requires an explicitly provisioned disposable database"]
async fn consistent_read_allows_concurrent_commit_and_refuses_stale_objects() {
    let reader = params(READER, "reader");
    let administrator = params(ADMIN, "admin");
    assert_eq!(reader.port, administrator.port);
    let pool = create_pool(&administrator).await.unwrap();
    let mut admin = pool.checkout().await.unwrap();
    identity(&mut admin).await;
    let initial_isolation = global_isolation(&mut admin).await;
    let outcome = AssertUnwindSafe(run(&mut admin, &reader, &initial_isolation))
        .catch_unwind()
        .await;
    execute(&mut admin, "cleanup").await;
    restore_isolation(&mut admin, &initial_isolation).await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}

async fn run(admin: &mut Conn, reader: &ConnectionParams, initial_isolation: &str) {
    execute(admin, "setup").await;
    let harness = Harness::new(create_pool(reader).await.unwrap());
    harness.permissions(true, false);
    let barrier = ReadBarrier::default();
    harness.provider.hold_after_read(barrier.clone());
    let task = harness.start(&harness.chat);
    tokio::time::timeout(BACKGROUND_WORK_DEADLINE, barrier.ready.notified())
        .await
        .expect("consistent read did not complete");
    tokio::time::timeout(BACKGROUND_WORK_DEADLINE, execute(admin, "writer"))
        .await
        .expect("writer blocked by reader");
    let row = logged_query::fetch_first_decoded(
        admin,
        LoggedStatement::text(fixture_text(LIVE, "verify")),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(row.required_text(0).unwrap(), data(LIVE)["committed"]);
    assert!(!task.is_finished());
    barrier.release.notify_one();
    assert_eq!(output(task.await.unwrap()), data(EXECUTION)["expected"]);
    println!(
        "reader held READ ONLY; independent writer committed and verified before reader rollback"
    );
    let fixture = data(LIVE);
    let call = harness.call(READ, fixture["grouped"].clone());
    barrier.release.notify_one();
    let groups = output(harness.provider.execute(call).await);
    let mut expected = fixture["groups"].clone();
    const PREVIEW: usize = 512;
    let prefix = fixture_text(LIVE, "prefix").repeat(PREVIEW);
    for row in expected["rows"].as_array_mut().unwrap() {
        row["label"] = prefix.clone().into();
    }
    assert_eq!(groups, expected);
    harness.permissions(true, true);
    approved_join(&harness, &barrier).await;
    assert_executions(admin).await;
    reject_serializable(admin, reader, initial_isolation).await;
    assert_executions(admin).await;
    reject_changed_objects(&harness, admin).await;
    assert_executions(admin).await;
    assert_no_locks(admin).await;
}

async fn global_isolation(admin: &mut Conn) -> String {
    let row = logged_query::fetch_first_decoded(
        admin,
        LoggedStatement::text(fixture_text(LIVE, "globalIsolation")),
    )
    .await
    .unwrap()
    .unwrap();
    row.required_text(0).unwrap()
}

fn isolation_restore_key(isolation: &str) -> &'static str {
    match isolation {
        "READ-COMMITTED" => "restoreReadCommitted",
        "REPEATABLE-READ" => "restoreRepeatableRead",
        other => panic!("unexpected initial isolation: {other}"),
    }
}

async fn restore_isolation(admin: &mut Conn, isolation: &str) {
    let sql = fixture_text(LIVE, isolation_restore_key(isolation));
    logged_query::execute(admin, LoggedStatement::text(sql))
        .await
        .unwrap();
}

async fn reject_serializable(admin: &mut Conn, reader: &ConnectionParams, initial_isolation: &str) {
    logged_query::execute(
        admin,
        LoggedStatement::text(fixture_text(LIVE, "setSerializable")),
    )
    .await
    .unwrap();
    let outcome = AssertUnwindSafe(assert_serializable_refused(admin, reader))
        .catch_unwind()
        .await;
    restore_isolation(admin, initial_isolation).await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
    println!("refused read under SERIALIZABLE isolation");
}

async fn assert_serializable_refused(admin: &mut Conn, reader: &ConnectionParams) {
    assert_eq!(
        global_isolation(admin).await,
        fixture_text(LIVE, "serializable")
    );
    let harness = Harness::new(create_pool(reader).await.unwrap());
    harness.permissions(true, false);
    assert_eq!(
        harness.start(&harness.chat).await.unwrap().status,
        ToolStatus::Invalidated
    );
}

async fn approved_join(harness: &Harness, barrier: &ReadBarrier) {
    let fixture = data(LIVE);
    let call = harness.call(READ, fixture["joined"].clone());
    let task = tokio::spawn(harness.provider.execute(call));
    let pending = harness.pending().await;
    assert_eq!(
        serde_json::json!(pending.request.bound_values),
        fixture["joinedBinds"]
    );
    let approve = harness.decision(&pending, ApprovalDecision::Approve);
    barrier.release.notify_one();
    harness.state.assistant.decide_approval(&approve).unwrap();
    assert_eq!(output(task.await.unwrap()), fixture["joinedRows"]);
}

async fn assert_executions(admin: &mut Conn) {
    let query = LoggedStatement::text(fixture_text(LIVE, "log"));
    let logged = logged_query::fetch_decoded(admin, query).await.unwrap();
    let executions = logged
        .iter()
        .map(|row| row.required_text(0).unwrap())
        .collect::<Vec<_>>();
    assert_eq!(serde_json::json!(executions), data(LIVE)["executions"]);
}

async fn assert_no_locks(admin: &mut Conn) {
    let query = LoggedStatement::text(fixture_text(LIVE, "allStatements"));
    let logged = logged_query::fetch_decoded(admin, query).await.unwrap();
    assert!(!logged.is_empty(), "expected recorded reader statements");
    let forbidden = fixture_list("forbiddenLocks");
    for row in &logged {
        let command = row.required_text(0).unwrap();
        let argument = row.required_text(1).unwrap();
        assert_no_lock_clauses(&command, &argument, &forbidden);
    }
    println!(
        "verified {} logged reader statements contain zero explicit lock requests",
        logged.len()
    );
}

fn fixture_list(key: &str) -> Vec<String> {
    data(LIVE)[key]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item.as_str().unwrap().to_owned())
        .collect()
}

fn strip_single_quoted_literals(sql: &str) -> String {
    let mut stripped = String::with_capacity(sql.len());
    let mut chars = sql.chars().peekable();
    let mut in_quote = false;
    while let Some(character) = chars.next() {
        if !in_quote {
            in_quote = character == '\'';
            stripped.push(character);
            continue;
        }
        if character == '\\' {
            let _ = chars.next();
            continue;
        }
        if character != '\'' {
            continue;
        }
        if chars.peek() == Some(&'\'') {
            let _ = chars.next();
            continue;
        }
        in_quote = false;
        stripped.push(character);
    }
    stripped
}

fn normalize_sql(sql: &str) -> String {
    strip_single_quoted_literals(sql)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_uppercase()
}

fn assert_no_lock_clauses(command: &str, sql: &str, forbidden: &[String]) {
    let normalized = normalize_sql(sql);
    for pattern in forbidden {
        assert!(
            !normalized.contains(pattern.as_str()),
            "unexpected lock clause {pattern} in {command}: {sql}"
        );
    }
}

async fn reject_changed_objects(harness: &Harness, admin: &mut Conn) {
    for change in ["alter", "view"] {
        let task = harness.start(&harness.chat);
        let pending = harness.pending().await;
        match change {
            "alter" => {
                logged_query::execute(admin, LoggedStatement::text(fixture_text(LIVE, change)))
                    .await
                    .unwrap();
            }
            _ => execute(admin, change).await,
        }
        let approve = harness.decision(&pending, ApprovalDecision::Approve);
        harness.state.assistant.decide_approval(&approve).unwrap();
        assert_eq!(task.await.unwrap().status, ToolStatus::Invalidated);
        println!("review invalidated after {change}");
    }
}

#[test]
fn general_log_lock_scanner_ignores_bound_literals_and_flags_lock_clauses() {
    let forbidden = fixture_list("forbiddenLocks");
    for safe in fixture_list("safeStatements") {
        assert_no_lock_clauses("Execute", &safe, &forbidden);
    }
    for unsafe_sql in fixture_list("unsafeStatements") {
        let normalized = normalize_sql(&unsafe_sql);
        assert!(
            forbidden
                .iter()
                .any(|pattern| normalized.contains(pattern.as_str())),
            "expected lock clause to be flagged: {unsafe_sql}"
        );
    }
}
