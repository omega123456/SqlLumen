#[cfg(not(coverage))]
use crate::common::mock_mysql_server::{MockCell, MockMySqlServer, MockQueryStep};
#[cfg(not(coverage))]
use crate::common::mock_session::{integer_column, mock_pool, text_column};
#[cfg(not(coverage))]
use opensrv_mysql::ErrorKind;

#[cfg(not(coverage))]
use sqllumen_lib::mysql::schema_queries::{query_all_foreign_keys_batch, query_all_indexes_batch};

#[cfg(coverage)]
use sqllumen_lib::mysql::schema_queries::{
    query_all_foreign_keys_batch, query_all_indexes_batch, query_all_triggers_batch,
    query_all_views_batch,
};

#[cfg(not(coverage))]
fn sorted_keys<V>(map: &std::collections::HashMap<String, V>) -> Vec<&str> {
    let mut keys: Vec<&str> = map.keys().map(String::as_str).collect();
    keys.sort_unstable();
    keys
}

// ── FK batch: multiple databases ────────────────────────────────────────────

#[cfg(not(coverage))]
fn fk_columns() -> Vec<crate::common::mock_mysql_server::MockColumnDef> {
    vec![
        text_column("TABLE_SCHEMA"),
        text_column("TABLE_NAME"),
        text_column("CONSTRAINT_NAME"),
        text_column("COLUMN_NAME"),
        text_column("REFERENCED_TABLE_SCHEMA"),
        text_column("REFERENCED_TABLE_NAME"),
        text_column("REFERENCED_COLUMN_NAME"),
        text_column("DELETE_RULE"),
        text_column("UPDATE_RULE"),
    ]
}

#[cfg(not(coverage))]
fn fk_summaries<'items>(
    map: &'items std::collections::HashMap<
        String,
        Vec<sqllumen_lib::mysql::schema_queries::ForeignKeyInfo>,
    >,
    key: &str,
) -> Vec<(&'items str, &'items str)> {
    map.get(key)
        .expect("expected FK entry")
        .iter()
        .map(|item| (item.name.as_str(), item.on_delete.as_str()))
        .collect()
}

#[cfg(not(coverage))]
#[tokio::test]
async fn fk_batch_multiple_databases() {
    let steps = vec![MockQueryStep::with_rows(
        "SELECT kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.REFERENCED_TABLE_SCHEMA, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE FROM information_schema.KEY_COLUMN_USAGE kcu JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND kcu.TABLE_SCHEMA = rc.CONSTRAINT_SCHEMA WHERE kcu.TABLE_SCHEMA IN (?, ?) AND kcu.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION",
        fk_columns(),
        vec![
            vec![
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"orders"),
                MockCell::Bytes(b"fk_orders_user"),
                MockCell::Bytes(b"user_id"),
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"CASCADE"),
                MockCell::Bytes(b"RESTRICT"),
            ],
            vec![
                MockCell::Bytes(b"analytics"),
                MockCell::Bytes(b"events"),
                MockCell::Bytes(b"fk_events_user"),
                MockCell::Bytes(b"user_id"),
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"SET NULL"),
                MockCell::Bytes(b"NO ACTION"),
            ],
        ],
    )];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);

    let dbs = vec!["app".to_string(), "analytics".to_string()];
    let result = query_all_foreign_keys_batch(&pool, &dbs)
        .await
        .expect("batch FK should succeed");

    assert_eq!(sorted_keys(&result), vec!["analytics.events", "app.orders"]);
    assert_eq!(
        fk_summaries(&result, "app.orders"),
        vec![("fk_orders_user", "CASCADE")]
    );
    assert_eq!(
        fk_summaries(&result, "analytics.events"),
        vec![("fk_events_user", "SET NULL")]
    );
}

// ── FK batch: single database ───────────────────────────────────────────────

#[cfg(not(coverage))]
#[tokio::test]
async fn fk_batch_single_database() {
    let steps = vec![MockQueryStep::with_rows(
        "SELECT kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.REFERENCED_TABLE_SCHEMA, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE FROM information_schema.KEY_COLUMN_USAGE kcu JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND kcu.TABLE_SCHEMA = rc.CONSTRAINT_SCHEMA WHERE kcu.TABLE_SCHEMA IN (?) AND kcu.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION",
        vec![
            text_column("TABLE_SCHEMA"),
            text_column("TABLE_NAME"),
            text_column("CONSTRAINT_NAME"),
            text_column("COLUMN_NAME"),
            text_column("REFERENCED_TABLE_SCHEMA"),
            text_column("REFERENCED_TABLE_NAME"),
            text_column("REFERENCED_COLUMN_NAME"),
            text_column("DELETE_RULE"),
            text_column("UPDATE_RULE"),
        ],
        vec![vec![
            MockCell::Bytes(b"mydb"),
            MockCell::Bytes(b"posts"),
            MockCell::Bytes(b"fk_posts_author"),
            MockCell::Bytes(b"author_id"),
            MockCell::Bytes(b"mydb"),
            MockCell::Bytes(b"authors"),
            MockCell::Bytes(b"id"),
            MockCell::Bytes(b"RESTRICT"),
            MockCell::Bytes(b"CASCADE"),
        ]],
    )];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);

    let dbs = vec!["mydb".to_string()];
    let result = query_all_foreign_keys_batch(&pool, &dbs)
        .await
        .expect("single-db FK batch should succeed");

    assert_eq!(sorted_keys(&result), vec!["mydb.posts"]);
    let posts = result.get("mydb.posts").expect("mydb.posts key");
    assert_eq!(posts[0].referenced_table, "authors");
}

// ── FK batch: empty input ───────────────────────────────────────────────────

#[tokio::test]
async fn fk_batch_empty_input() {
    // No mock server needed — empty input returns immediately
    #[cfg(not(coverage))]
    {
        let pool = crate::common::mock_session::unreachable_pool();
        let result = query_all_foreign_keys_batch(&pool, &[])
            .await
            .expect("empty input should return Ok");
        assert!(result.is_empty());
    }
    #[cfg(coverage)]
    {
        use sqllumen_lib::mysql::schema_queries::query_all_foreign_keys_batch;
        let result = query_all_foreign_keys_batch(&(), &[])
            .await
            .expect("coverage stub empty");
        assert!(result.is_empty());
    }
}

// ── FK batch: error path ────────────────────────────────────────────────────

#[cfg(not(coverage))]
#[tokio::test]
async fn fk_batch_error() {
    let steps = vec![MockQueryStep::error(
        "SELECT kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.REFERENCED_TABLE_SCHEMA, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE FROM information_schema.KEY_COLUMN_USAGE kcu JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND kcu.TABLE_SCHEMA = rc.CONSTRAINT_SCHEMA WHERE kcu.TABLE_SCHEMA IN (?) AND kcu.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION",
        ErrorKind::ER_WRONG_VALUE,
        b"fk boom",
    )];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);

    let dbs = vec!["bad_db".to_string()];
    let err = query_all_foreign_keys_batch(&pool, &dbs)
        .await
        .expect_err("should fail");
    assert!(err.contains("Failed to get batch foreign keys"));
}

// ── Index batch: multiple databases ─────────────────────────────────────────

#[cfg(not(coverage))]
fn two_database_statistics_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, NON_UNIQUE, INDEX_TYPE, COLUMN_NAME, CARDINALITY FROM information_schema.STATISTICS WHERE TABLE_SCHEMA IN (?, ?) ORDER BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
        vec![
            text_column("TABLE_SCHEMA"),
            text_column("TABLE_NAME"),
            text_column("INDEX_NAME"),
            integer_column("NON_UNIQUE"),
            text_column("INDEX_TYPE"),
            text_column("COLUMN_NAME"),
            integer_column("CARDINALITY"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"PRIMARY"),
                MockCell::I64(0),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b"id"),
                MockCell::I64(100),
            ],
            vec![
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"idx_composite"),
                MockCell::I64(1),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b"first_name"),
                MockCell::I64(50),
            ],
            vec![
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"idx_composite"),
                MockCell::I64(1),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b"last_name"),
                MockCell::I64(50),
            ],
            vec![
                MockCell::Bytes(b"analytics"),
                MockCell::Bytes(b"events"),
                MockCell::Bytes(b"PRIMARY"),
                MockCell::I64(0),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b"id"),
                MockCell::I64(1000),
            ],
        ],
    )
}

#[cfg(not(coverage))]
#[tokio::test]
async fn index_batch_multiple_databases() {
    let steps = vec![two_database_statistics_step()];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);

    let dbs = vec!["app".to_string(), "analytics".to_string()];
    let result = query_all_indexes_batch(&pool, &dbs)
        .await
        .expect("batch index should succeed");

    assert_eq!(sorted_keys(&result), vec!["analytics.events", "app.users"]);

    let app_users = result.get("app.users").expect("app.users key");
    assert_eq!(
        app_users
            .iter()
            .map(|index| index.name.as_str())
            .collect::<Vec<_>>(),
        vec!["PRIMARY", "idx_composite"]
    );
    assert!(app_users[0].is_unique);
    assert_eq!(app_users[0].columns, vec!["id"]);
    // Composite index
    assert_eq!(app_users[1].name, "idx_composite");
    assert!(!app_users[1].is_unique);
    assert_eq!(app_users[1].columns, vec!["first_name", "last_name"]);

    let analytics_events = result
        .get("analytics.events")
        .expect("analytics.events key");
    assert_eq!(
        analytics_events
            .iter()
            .map(|item| item.name.as_str())
            .collect::<Vec<_>>(),
        vec!["PRIMARY"]
    );
}

// ── Index batch: single database ────────────────────────────────────────────

#[cfg(not(coverage))]
#[tokio::test]
async fn index_batch_single_database() {
    let steps = vec![MockQueryStep::with_rows(
        "SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, NON_UNIQUE, INDEX_TYPE, COLUMN_NAME, CARDINALITY FROM information_schema.STATISTICS WHERE TABLE_SCHEMA IN (?) ORDER BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
        vec![
            text_column("TABLE_SCHEMA"),
            text_column("TABLE_NAME"),
            text_column("INDEX_NAME"),
            integer_column("NON_UNIQUE"),
            text_column("INDEX_TYPE"),
            text_column("COLUMN_NAME"),
            integer_column("CARDINALITY"),
        ],
        vec![vec![
            MockCell::Bytes(b"mydb"),
            MockCell::Bytes(b"posts"),
            MockCell::Bytes(b"PRIMARY"),
            MockCell::I64(0),
            MockCell::Bytes(b"BTREE"),
            MockCell::Bytes(b"id"),
            MockCell::I64(5),
        ]],
    )];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);

    let dbs = vec!["mydb".to_string()];
    let result = query_all_indexes_batch(&pool, &dbs)
        .await
        .expect("single-db index batch should succeed");

    assert_eq!(sorted_keys(&result), vec!["mydb.posts"]);
    let posts = result.get("mydb.posts").expect("mydb.posts key");
    assert_eq!(posts[0].name, "PRIMARY");
}

// ── Index batch: empty input ────────────────────────────────────────────────

#[tokio::test]
async fn index_batch_empty_input() {
    #[cfg(not(coverage))]
    {
        let pool = crate::common::mock_session::unreachable_pool();
        let result = query_all_indexes_batch(&pool, &[])
            .await
            .expect("empty input should return Ok");
        assert!(result.is_empty());
    }
    #[cfg(coverage)]
    {
        use sqllumen_lib::mysql::schema_queries::query_all_indexes_batch;
        let result = query_all_indexes_batch(&(), &[])
            .await
            .expect("coverage stub empty");
        assert!(result.is_empty());
    }
}

#[cfg(coverage)]
#[tokio::test]
async fn fk_batch_coverage_stub_non_empty_input() {
    let result = query_all_foreign_keys_batch(&(), &["app".to_string(), "analytics".to_string()])
        .await
        .expect("coverage stub should succeed");
    assert!(result.is_empty());
}

#[cfg(coverage)]
#[tokio::test]
async fn fk_batch_coverage_stub_repeated_calls_stay_empty() {
    let first = query_all_foreign_keys_batch(&(), &["db1".to_string()])
        .await
        .expect("first coverage stub should succeed");
    let second = query_all_foreign_keys_batch(&(), &["db2".to_string(), "db3".to_string()])
        .await
        .expect("second coverage stub should succeed");
    assert!(first.is_empty());
    assert!(second.is_empty());
}

#[cfg(coverage)]
#[tokio::test]
async fn views_batch_coverage_stub_non_empty_input() {
    let result = query_all_views_batch(&(), &["app".to_string(), "analytics".to_string()])
        .await
        .expect("coverage stub should succeed");
    assert!(result.is_empty());
}

#[cfg(coverage)]
#[tokio::test]
async fn triggers_batch_coverage_stub_non_empty_input() {
    let result = query_all_triggers_batch(&(), &["app".to_string(), "analytics".to_string()])
        .await
        .expect("coverage stub should succeed");
    assert!(result.is_empty());
}

#[cfg(coverage)]
#[tokio::test]
async fn index_batch_coverage_stub_non_empty_input() {
    let result = query_all_indexes_batch(&(), &["app".to_string(), "analytics".to_string()])
        .await
        .expect("coverage stub should succeed");
    assert!(result.is_empty());
}

#[cfg(coverage)]
#[tokio::test]
async fn index_batch_coverage_stub_repeated_calls_stay_empty() {
    let first = query_all_indexes_batch(&(), &["db1".to_string()])
        .await
        .expect("first coverage stub should succeed");
    let second = query_all_indexes_batch(&(), &["db2".to_string(), "db3".to_string()])
        .await
        .expect("second coverage stub should succeed");
    assert!(first.is_empty());
    assert!(second.is_empty());
}

// ── Index batch: error path ─────────────────────────────────────────────────

#[cfg(not(coverage))]
#[tokio::test]
async fn index_batch_error() {
    let steps = vec![MockQueryStep::error(
        "SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, NON_UNIQUE, INDEX_TYPE, COLUMN_NAME, CARDINALITY FROM information_schema.STATISTICS WHERE TABLE_SCHEMA IN (?) ORDER BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
        ErrorKind::ER_WRONG_VALUE,
        b"idx boom",
    )];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);

    let dbs = vec!["bad_db".to_string()];
    let err = query_all_indexes_batch(&pool, &dbs)
        .await
        .expect_err("should fail");
    assert!(err.contains("Failed to get batch indexes"));
}
