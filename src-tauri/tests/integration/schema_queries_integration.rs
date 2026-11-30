#[cfg(not(coverage))]
use crate::common::mock_mysql_server::{MockCell, MockMySqlServer, MockQueryStep};
#[cfg(not(coverage))]
use crate::common::mock_session::{integer_column, mock_pool, text_column};
#[cfg(not(coverage))]
use opensrv_mysql::ErrorKind;
use sqllumen_lib::mysql::schema_queries::safe_identifier;

#[cfg(not(coverage))]
use sqllumen_lib::mysql::schema_queries::{
    check_rename_safe, query_all_foreign_keys, query_all_indexes, query_database_details,
    query_foreign_keys, query_full_columns, query_indexes, query_list_charsets,
    query_list_collations, query_list_columns, query_list_databases, query_list_schema_objects,
    query_routine_exists, query_routine_parameters, query_routine_parameters_with_return_type,
    query_schema_info, query_table_metadata, validate_charset, validate_collation,
};

#[test]
fn safe_identifier_rejects_empty_and_long_names() {
    assert!(safe_identifier("").is_err());
    assert!(safe_identifier(&"a".repeat(65)).is_err());
}

#[cfg(not(coverage))]
fn databases_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME",
        vec![text_column("SCHEMA_NAME")],
        vec![
            vec![MockCell::Bytes(b"analytics")],
            vec![MockCell::Bytes(b"app")],
        ],
    )
}

#[cfg(not(coverage))]
fn base_tables_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
        vec![text_column("TABLE_NAME")],
        vec![
            vec![MockCell::Bytes(b"orders")],
            vec![MockCell::Bytes(b"users")],
        ],
    )
}

#[cfg(not(coverage))]
fn events_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT EVENT_NAME FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? ORDER BY EVENT_NAME",
        vec![text_column("EVENT_NAME")],
        vec![vec![MockCell::Bytes(b"nightly_cleanup")]],
    )
}

#[cfg(not(coverage))]
fn column_names_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
        vec![text_column("COLUMN_NAME"), text_column("DATA_TYPE")],
        vec![
            vec![MockCell::Bytes(b"id"), MockCell::Bytes(b"bigint")],
            vec![MockCell::Bytes(b"email"), MockCell::Bytes(b"varchar")],
        ],
    )
}

#[cfg(not(coverage))]
fn database_details_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT SCHEMA_NAME, DEFAULT_CHARACTER_SET_NAME, DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
        vec![
            text_column("SCHEMA_NAME"),
            text_column("DEFAULT_CHARACTER_SET_NAME"),
            text_column("DEFAULT_COLLATION_NAME"),
        ],
        vec![vec![
            MockCell::Bytes(b"app"),
            MockCell::Bytes(b"utf8mb4"),
            MockCell::Bytes(b"utf8mb4_general_ci"),
        ]],
    )
}

#[cfg(not(coverage))]
fn charsets_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SHOW CHARACTER SET",
        vec![
            text_column("Charset"),
            text_column("Description"),
            text_column("Default collation"),
            integer_column("Maxlen"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"utf8mb4"),
                MockCell::Bytes(b"UTF-8 Unicode"),
                MockCell::Bytes(b"utf8mb4_general_ci"),
                MockCell::I64(4),
            ],
            vec![
                MockCell::Bytes(b"latin1"),
                MockCell::Bytes(b"cp1252 West European"),
                MockCell::Bytes(b"latin1_swedish_ci"),
                MockCell::I64(1),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn collations_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SHOW COLLATION",
        vec![
            text_column("Collation"),
            text_column("Charset"),
            integer_column("Id"),
            text_column("Default"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"utf8mb4_general_ci"),
                MockCell::Bytes(b"utf8mb4"),
                MockCell::I64(45),
                MockCell::Bytes(b"Yes"),
            ],
            vec![
                MockCell::Bytes(b"latin1_swedish_ci"),
                MockCell::Bytes(b"latin1"),
                MockCell::I64(8),
                MockCell::Bytes(b"Yes"),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn full_columns_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA, CAST(ORDINAL_POSITION AS SIGNED) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
        vec![
            text_column("COLUMN_NAME"),
            text_column("DATA_TYPE"),
            text_column("IS_NULLABLE"),
            text_column("COLUMN_KEY"),
            text_column("COLUMN_DEFAULT"),
            text_column("EXTRA"),
            integer_column("ORDINAL_POSITION"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"bigint"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b"PRI"),
                MockCell::Null,
                MockCell::Bytes(b"auto_increment"),
                MockCell::I64(1),
            ],
            vec![
                MockCell::Bytes(b"email"),
                MockCell::Bytes(b"varchar"),
                MockCell::Bytes(b"YES"),
                MockCell::Bytes(b""),
                MockCell::Bytes(b"guest@example.com"),
                MockCell::Bytes(b""),
                MockCell::I64(2),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn show_index_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SHOW INDEX FROM `app`.`users`",
        vec![
            text_column("Table"),
            integer_column("Non_unique"),
            text_column("Key_name"),
            integer_column("Seq_in_index"),
            text_column("Column_name"),
            text_column("Collation"),
            integer_column("Cardinality"),
            text_column("Sub_part"),
            text_column("Packed"),
            text_column("Null"),
            text_column("Index_type"),
            text_column("Comment"),
            text_column("Index_comment"),
            text_column("Visible"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"users"),
                MockCell::I64(0),
                MockCell::Bytes(b"PRIMARY"),
                MockCell::I64(1),
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"A"),
                MockCell::I64(10),
                MockCell::Null,
                MockCell::Null,
                MockCell::Bytes(b""),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b""),
                MockCell::Bytes(b""),
                MockCell::Bytes(b"YES"),
            ],
            vec![
                MockCell::Bytes(b"users"),
                MockCell::I64(1),
                MockCell::Bytes(b"idx_email"),
                MockCell::I64(1),
                MockCell::Bytes(b"email"),
                MockCell::Bytes(b"A"),
                MockCell::I64(8),
                MockCell::Null,
                MockCell::Null,
                MockCell::Bytes(b"YES"),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b""),
                MockCell::Bytes(b""),
                MockCell::Bytes(b"NO"),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn foreign_keys_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT kcu.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.REFERENCED_TABLE_SCHEMA, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE FROM information_schema.KEY_COLUMN_USAGE kcu JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND kcu.TABLE_SCHEMA = rc.CONSTRAINT_SCHEMA WHERE kcu.TABLE_SCHEMA = ? AND kcu.TABLE_NAME = ? AND kcu.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION",
        vec![
            text_column("CONSTRAINT_NAME"),
            text_column("COLUMN_NAME"),
            text_column("REFERENCED_TABLE_SCHEMA"),
            text_column("REFERENCED_TABLE_NAME"),
            text_column("REFERENCED_COLUMN_NAME"),
            text_column("DELETE_RULE"),
            text_column("UPDATE_RULE"),
        ],
        vec![vec![
            MockCell::Bytes(b"fk_users_org"),
            MockCell::Bytes(b"org_id"),
            MockCell::Bytes(b"app"),
            MockCell::Bytes(b"orgs"),
            MockCell::Bytes(b"id"),
            MockCell::Bytes(b"CASCADE"),
            MockCell::Bytes(b"RESTRICT"),
        ]],
    )
}

#[cfg(not(coverage))]
fn table_metadata_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT ENGINE, TABLE_COLLATION, CAST(AUTO_INCREMENT AS SIGNED), CAST(CREATE_TIME AS CHAR), CAST(TABLE_ROWS AS SIGNED), CAST(DATA_LENGTH AS SIGNED), CAST(INDEX_LENGTH AS SIGNED) FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
        vec![
            text_column("ENGINE"),
            text_column("TABLE_COLLATION"),
            integer_column("AUTO_INCREMENT"),
            text_column("CREATE_TIME"),
            integer_column("TABLE_ROWS"),
            integer_column("DATA_LENGTH"),
            integer_column("INDEX_LENGTH"),
        ],
        vec![vec![
            MockCell::Bytes(b"InnoDB"),
            MockCell::Bytes(b"utf8mb4_general_ci"),
            MockCell::I64(11),
            MockCell::Bytes(b"2025-01-01 00:00:00"),
            MockCell::I64(10),
            MockCell::I64(4096),
            MockCell::I64(2048),
        ]],
    )
}

#[cfg(not(coverage))]
fn show_create_table_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SHOW CREATE TABLE `app`.`users`",
        vec![text_column("Table"), text_column("Create Table")],
        vec![vec![
            MockCell::Bytes(b"users"),
            MockCell::Bytes(b"CREATE TABLE `users` (`id` bigint unsigned NOT NULL)"),
        ]],
    )
}

#[cfg(not(coverage))]
fn show_create_procedure_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SHOW CREATE PROCEDURE `app`.`sync_users`",
        vec![
            text_column("Procedure"),
            text_column("sql_mode"),
            text_column("Create Procedure"),
        ],
        vec![vec![
            MockCell::Bytes(b"sync_users"),
            MockCell::Bytes(b"STRICT_ALL_TABLES"),
            MockCell::Bytes(b"CREATE PROCEDURE `sync_users`() BEGIN SELECT 1; END"),
        ]],
    )
}

#[cfg(not(coverage))]
fn rename_blockers_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT object_type FROM ((SELECT 'view' AS object_type FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ? LIMIT 1) UNION ALL (SELECT 'procedure' FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? AND ROUTINE_TYPE = 'PROCEDURE' LIMIT 1) UNION ALL (SELECT 'function' FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? AND ROUTINE_TYPE = 'FUNCTION' LIMIT 1) UNION ALL (SELECT 'trigger' FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? LIMIT 1) UNION ALL (SELECT 'event' FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? LIMIT 1) ) blockers",
        vec![text_column("object_type")],
        vec![
            vec![MockCell::Bytes(b"view")],
            vec![MockCell::Bytes(b"procedure")],
        ],
    )
}

#[cfg(not(coverage))]
fn routine_parameters_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT PARAMETER_NAME, DTD_IDENTIFIER, PARAMETER_MODE, CAST(ORDINAL_POSITION AS SIGNED) FROM INFORMATION_SCHEMA.PARAMETERS WHERE SPECIFIC_SCHEMA = ? AND SPECIFIC_NAME = ? AND ROUTINE_TYPE = ? AND ORDINAL_POSITION > 0 ORDER BY ORDINAL_POSITION",
        vec![
            text_column("PARAMETER_NAME"),
            text_column("DTD_IDENTIFIER"),
            text_column("PARAMETER_MODE"),
            integer_column("ORDINAL_POSITION"),
        ],
        vec![vec![
            MockCell::Bytes(b"p_limit"),
            MockCell::Bytes(b"INT"),
            MockCell::Bytes(b"IN"),
            MockCell::I64(1),
        ]],
    )
}

#[cfg(not(coverage))]
fn routine_return_parameters_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT PARAMETER_NAME, DTD_IDENTIFIER, PARAMETER_MODE, CAST(ORDINAL_POSITION AS SIGNED) FROM INFORMATION_SCHEMA.PARAMETERS WHERE SPECIFIC_SCHEMA = ? AND SPECIFIC_NAME = ? AND ROUTINE_TYPE = ? AND ORDINAL_POSITION >= 0 ORDER BY ORDINAL_POSITION",
        vec![
            text_column("PARAMETER_NAME"),
            text_column("DTD_IDENTIFIER"),
            text_column("PARAMETER_MODE"),
            integer_column("ORDINAL_POSITION"),
        ],
        vec![
            vec![
                MockCell::Null,
                MockCell::Bytes(b"VARCHAR(255)"),
                MockCell::Null,
                MockCell::I64(0),
            ],
            vec![
                MockCell::Bytes(b"p_name"),
                MockCell::Bytes(b"VARCHAR(255)"),
                MockCell::Bytes(b"IN"),
                MockCell::I64(1),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn routine_count_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT COUNT(*) FROM INFORMATION_SCHEMA.ROUTINES WHERE ROUTINE_SCHEMA = ? AND ROUTINE_NAME = ? AND ROUTINE_TYPE = ?",
        vec![integer_column("COUNT(*)")],
        vec![vec![MockCell::I64(1)]],
    )
}

#[cfg(not(coverage))]
fn all_foreign_keys_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.REFERENCED_TABLE_SCHEMA, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME, rc.DELETE_RULE, rc.UPDATE_RULE FROM information_schema.KEY_COLUMN_USAGE kcu JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND kcu.TABLE_SCHEMA = rc.CONSTRAINT_SCHEMA WHERE kcu.TABLE_SCHEMA = ? AND kcu.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION",
        vec![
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
            MockCell::Bytes(b"users"),
            MockCell::Bytes(b"fk_users_org"),
            MockCell::Bytes(b"org_id"),
            MockCell::Bytes(b"app"),
            MockCell::Bytes(b"orgs"),
            MockCell::Bytes(b"id"),
            MockCell::Bytes(b"CASCADE"),
            MockCell::Bytes(b"RESTRICT"),
        ]],
    )
}

#[cfg(not(coverage))]
fn all_indexes_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, INDEX_TYPE, COLUMN_NAME, CARDINALITY FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
        vec![
            text_column("TABLE_NAME"),
            text_column("INDEX_NAME"),
            integer_column("NON_UNIQUE"),
            text_column("INDEX_TYPE"),
            text_column("COLUMN_NAME"),
            integer_column("CARDINALITY"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"PRIMARY"),
                MockCell::I64(0),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b"id"),
                MockCell::I64(10),
            ],
            vec![
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"idx_email"),
                MockCell::I64(1),
                MockCell::Bytes(b"BTREE"),
                MockCell::Bytes(b"email"),
                MockCell::I64(8),
            ],
        ],
    )
}

#[cfg(not(coverage))]
#[tokio::test]
async fn schema_queries_cover_success_and_error_paths() {
    let steps = vec![
        databases_step(),
        base_tables_step(),
        events_step(),
        column_names_step(),
        database_details_step(),
        charsets_step(),
        collations_step(),
        full_columns_step(),
        show_index_step(),
        foreign_keys_step(),
        table_metadata_step(),
        show_create_table_step(),
        show_create_procedure_step(),
        rename_blockers_step(),
        routine_parameters_step(),
        routine_return_parameters_step(),
        routine_count_step(),
        all_foreign_keys_step(),
        all_indexes_step(),
    ];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);

    assert_listing_queries(&pool).await;
    assert_table_detail_queries(&pool).await;
    assert_schema_info_and_rename_checks(&pool).await;
    assert_routine_and_bulk_queries(&pool).await;
}

#[cfg(not(coverage))]
async fn assert_listing_queries(pool: &sqllumen_lib::mysql::pool::BackgroundPool) {
    let databases = query_list_databases(pool).await.expect("list databases");
    assert_eq!(databases, vec!["analytics".to_string(), "app".to_string()]);

    let tables = query_list_schema_objects(pool, "app", "table")
        .await
        .expect("list tables");
    assert_eq!(tables, vec!["orders".to_string(), "users".to_string()]);

    let events = query_list_schema_objects(pool, "app", "event")
        .await
        .expect("list events");
    assert_eq!(events, vec!["nightly_cleanup".to_string()]);

    let columns = query_list_columns(pool, "app", "users")
        .await
        .expect("columns");
    assert_eq!(
        columns
            .iter()
            .map(|column| column.name.as_str())
            .collect::<Vec<_>>(),
        vec!["id", "email"]
    );

    let details = query_database_details(pool, "app")
        .await
        .expect("database details");
    assert_eq!(details.default_character_set, "utf8mb4");

    let charsets = query_list_charsets(pool).await.expect("charsets");
    assert_eq!(charsets[0].max_length, 4);

    let collations = query_list_collations(pool).await.expect("collations");
    assert!(collations[0].is_default);
}

#[cfg(not(coverage))]
async fn assert_table_detail_queries(pool: &sqllumen_lib::mysql::pool::BackgroundPool) {
    let full_columns = query_full_columns(pool, "app", "users")
        .await
        .expect("full columns");
    assert_eq!(
        full_columns[1].default_value.as_deref(),
        Some("guest@example.com")
    );

    let indexes = query_indexes(pool, "app", "users").await.expect("indexes");
    assert_eq!(
        indexes
            .iter()
            .map(|index| index.name.as_str())
            .collect::<Vec<_>>(),
        vec!["PRIMARY", "idx_email"]
    );
    assert!(!indexes[1].is_visible);

    let fks = query_foreign_keys(pool, "app", "users")
        .await
        .expect("foreign keys");
    assert_eq!(fks[0].referenced_table, "orgs");

    let metadata = query_table_metadata(pool, "app", "users")
        .await
        .expect("metadata");
    assert_eq!(metadata.table_rows, 10);
}

#[cfg(not(coverage))]
async fn assert_schema_info_and_rename_checks(pool: &sqllumen_lib::mysql::pool::BackgroundPool) {
    let schema_info = query_schema_info(
        pool,
        sqllumen_lib::mysql::schema_queries::SchemaObjectRef {
            database: "app",
            object_name: "users",
            object_type: "table",
        },
    )
    .await
    .expect("schema info table");
    assert_eq!(
        schema_info
            .columns
            .iter()
            .map(|column| column.name.as_str())
            .collect::<Vec<_>>(),
        vec!["id", "email"]
    );
    assert_eq!(
        schema_info
            .indexes
            .iter()
            .map(|index| index.name.as_str())
            .collect::<Vec<_>>(),
        vec!["PRIMARY", "idx_email"]
    );
    assert_eq!(
        schema_info
            .foreign_keys
            .iter()
            .map(|foreign_key| foreign_key.name.as_str())
            .collect::<Vec<_>>(),
        vec!["fk_users_org"]
    );
    assert!(schema_info.metadata.is_some());

    let proc_info = query_schema_info(
        pool,
        sqllumen_lib::mysql::schema_queries::SchemaObjectRef {
            database: "app",
            object_name: "sync_users",
            object_type: "procedure",
        },
    )
    .await
    .expect("schema info procedure");
    assert!(proc_info.columns.is_empty());
    assert!(proc_info.ddl.contains("CREATE PROCEDURE"));

    validate_charset(pool, "utf8mb4")
        .await
        .expect("valid charset");
    validate_collation(pool, "utf8mb4_general_ci", Some("utf8mb4"))
        .await
        .expect("valid collation");

    let rename_err = check_rename_safe(pool, "app")
        .await
        .expect_err("views and procedures should block rename");
    assert!(rename_err.contains("views"));
    assert!(rename_err.contains("procedures"));
}

#[cfg(not(coverage))]
async fn assert_routine_and_bulk_queries(pool: &sqllumen_lib::mysql::pool::BackgroundPool) {
    let routine_params = query_routine_parameters(
        pool,
        sqllumen_lib::mysql::schema_queries::RoutineRef {
            database: "app",
            routine_name: "sync_users",
            routine_type: "PROCEDURE",
        },
    )
    .await
    .expect("routine params");
    assert_eq!(routine_params[0].name, "p_limit");

    let routine_with_return = query_routine_parameters_with_return_type(
        pool,
        sqllumen_lib::mysql::schema_queries::RoutineRef {
            database: "app",
            routine_name: "fn_user_name",
            routine_type: "FUNCTION",
        },
    )
    .await
    .expect("routine with return");
    assert_eq!(routine_with_return[0].ordinal_position, 0);

    let routine_exists = query_routine_exists(
        pool,
        sqllumen_lib::mysql::schema_queries::RoutineRef {
            database: "app",
            routine_name: "fn_user_name",
            routine_type: "FUNCTION",
        },
    )
    .await
    .expect("routine exists");
    assert!(routine_exists);

    let all_fks = query_all_foreign_keys(pool, "app").await.expect("all fks");
    assert_eq!(all_fks.get("users").map(Vec::len), Some(1));

    let all_indexes = query_all_indexes(pool, "app").await.expect("all indexes");
    assert_eq!(all_indexes.get("users").map(Vec::len), Some(2));
}

#[cfg(not(coverage))]
#[tokio::test]
async fn schema_queries_cover_error_paths() {
    let server = MockMySqlServer::start_script(vec![MockQueryStep::error(
        "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA ORDER BY SCHEMA_NAME",
        ErrorKind::ER_WRONG_VALUE,
        b"boom",
    )])
    .await;
    let pool = mock_pool(server.port);

    let error = query_list_databases(&pool)
        .await
        .expect_err("query should fail");
    assert!(error.contains("Failed to list databases"));

    let unknown_object_err = query_list_schema_objects(&pool, "app", "unknown")
        .await
        .expect_err("unknown object type");
    assert!(unknown_object_err.contains("Unknown object type"));

    let invalid_charset = validate_charset(&pool, "utf16")
        .await
        .expect_err("invalid charset");
    assert!(invalid_charset.contains("Invalid character set"));

    let invalid_collation = validate_collation(&pool, "utf8mb4_bin", Some("latin1"))
        .await
        .expect_err("invalid collation");
    assert!(invalid_collation.contains("Invalid collation"));

    let invalid_schema_type = query_schema_info(
        &pool,
        sqllumen_lib::mysql::schema_queries::SchemaObjectRef {
            database: "app",
            object_name: "users",
            object_type: "materialized_view",
        },
    )
    .await
    .expect_err("unknown type");
    assert!(invalid_schema_type.contains("Unknown object type"));
}
