use super::*;
use serde_json::json;
use sqllumen_lib::ai::harness::hooks::database_safety::{SafetyRequest, SafetyVerdict, evaluate};
use sqllumen_lib::ai::tools::database::{
    execution::{
        DEFAULT_READ_LIMIT_SETTING, LONGEST_READ_LIMIT_SETTING, ReadLimits, parse_read_limits,
    },
    metadata::{Field, Metadata, decode_metadata},
    read_policy::{Category, Verified},
    read_request::{ReadRequest, Table, identifier, schema, table_schema},
    statement::{Statement, StatementInput},
};
use sqllumen_lib::db::settings::set_setting;
use sqllumen_lib::mysql::cell_values::{CellValue, DecodedRow};
use sqllumen_lib::mysql::logged_query::LoggedStatement;
use std::time::Duration;

#[tokio::test]
async fn hook_and_executor_independently_refuse_controls_without_traffic() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    let fixture = data(POLICY);
    for arguments in fixture["denied"].as_array().unwrap() {
        let safety = SafetyRequest {
            tool: READ,
            kind: Some(ToolKind::DatabaseRead),
            arguments,
        };
        assert!(matches!(evaluate(&safety), SafetyVerdict::Denied(_)));
        let forged = harness.read(&harness.chat, arguments.clone());
        assert_eq!(
            harness.provider.execute(forged).await.status,
            ToolStatus::Denied
        );
    }
    harness.permissions(true, true);
    for case in fixture["formatErrors"].as_array().unwrap() {
        let arguments = &case["arguments"];
        let error = ReadRequest::parse(arguments).err().unwrap();
        assert_eq!(error, case["error"]);
        let forged = harness.read(&harness.chat, arguments.clone());
        assert_eq!(
            harness.provider.execute(forged).await.status,
            ToolStatus::Denied
        );
    }
    for patch in fixture["invalid"].as_array().unwrap() {
        let mut arguments = request();
        arguments
            .as_object_mut()
            .unwrap()
            .extend(patch.as_object().unwrap().clone());
        let forged = harness.read(&harness.chat, arguments);
        assert_eq!(
            harness.provider.execute(forged).await.status,
            ToolStatus::Denied
        );
    }
    assert!(harness.state.assistant.approvals().pending().is_empty());
    assert!(harness.operations.list().is_empty());
    assert!(server.recorded_queries().is_empty());
    assert!(server.prepared_executions().is_empty());
}

#[cfg(not(coverage))]
#[tokio::test]
async fn unverifiable_objects_and_columns_never_reach_review_or_data_sql() {
    let fixture = data(POLICY);
    for change in fixture["unsafeMetadata"].as_array().unwrap() {
        let mut script = script();
        let index: usize = serde_json::from_value(change["index"].clone()).unwrap();
        script.steps[0]
            .rows
            .iter_mut()
            .for_each(|row| row[index] = mock_cell(&change["value"]));
        let server = MockMySqlServer::start_with(script).await;
        let harness = Harness::mock(&server);
        harness.permissions(true, true);
        let task = harness.start(&harness.chat);
        assert_eq!(
            task.await.unwrap(),
            ToolOutcome::ended(ToolStatus::Denied, change["message"].as_str().unwrap())
        );
        assert!(harness.state.assistant.approvals().pending().is_empty());
        assert!(application_text(&server).is_empty());
        let queries = server
            .prepared_executions()
            .into_iter()
            .map(|record| record.sql)
            .collect::<Vec<_>>();
        assert_eq!(queries, [data(SCHEMA)["metadata"]["sql"].clone()]);
    }
}

#[cfg(not(coverage))]
#[tokio::test]
async fn binary_projection_denied_before_approval() {
    let server = MockMySqlServer::start_with(script()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, true);
    let mut arguments = request();
    arguments["projections"][0]["column"]["name"] = data(POLICY)["binary"].clone();
    let call = harness.call(READ, arguments);
    assert_eq!(
        harness.provider.execute(call).await,
        ToolOutcome::ended(ToolStatus::Denied, fixture_text(POLICY, "binaryRefusal"))
    );
    assert!(harness.state.assistant.approvals().pending().is_empty());
    assert_eq!(
        server
            .prepared_executions()
            .into_iter()
            .map(|record| record.sql)
            .collect::<Vec<_>>(),
        vec![data(SCHEMA)["metadata"]["sql"].clone()]
    );
}

#[cfg(not(coverage))]
fn failing_metadata_lookup() -> MockQueryStep {
    MockQueryStep::error(
        mock_rows(SCHEMA, "metadata").query,
        opensrv_mysql::ErrorKind::ER_SERVER_SHUTDOWN,
        b"Server shutdown in progress",
    )
}

#[cfg(not(coverage))]
#[tokio::test]
async fn a_failed_metadata_lookup_is_a_database_failure_before_review_and_inside_the_read() {
    let failed = ToolOutcome::ended(
        ToolStatus::Failed,
        "Database read failed. It was not replayed.",
    );
    let mut broken = script();
    broken.steps[0] = failing_metadata_lookup();

    let server = MockMySqlServer::start_with(broken.clone()).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    assert_eq!(harness.start(&harness.chat).await.unwrap(), failed);

    let server = MockMySqlServer::start_with(broken).await;
    server.reply_once_to_prepared(mock_rows(SCHEMA, "metadata"));
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    assert_eq!(harness.start(&harness.chat).await.unwrap(), failed);
    assert_eq!(server.prepared_executions().len(), 2);
}

fn meta_row(name: &str, kind: &str, charset: Option<&str>) -> DecodedRow {
    DecodedRow::from_cells(vec![
        CellValue::Text("shop".into()),
        CellValue::Text("deliveries".into()),
        CellValue::Text("BASE TABLE".into()),
        CellValue::Text("InnoDB".into()),
        CellValue::Text(name.into()),
        CellValue::Text(kind.into()),
        CellValue::Text(kind.into()),
        charset
            .map(|text| CellValue::Text(text.into()))
            .unwrap_or(CellValue::Null),
        charset
            .map(|_| CellValue::Text("utf8mb4_0900_ai_ci".into()))
            .unwrap_or(CellValue::Null),
        CellValue::Text(String::new()),
        CellValue::Unsigned(0),
        CellValue::Text("select".into()),
        CellValue::Text("NO".into()),
        CellValue::Text(String::new()),
        CellValue::Unsigned(32),
    ])
}

fn plain_field(name: &str, kind: &str, charset: Option<&str>) -> Field {
    Field {
        name: name.into(),
        kind: kind.into(),
        declaration: kind.into(),
        charset: charset.map(str::to_string),
        collation: None,
        extra: String::new(),
        generated: false,
        selectable: true,
        nullable: "NO".into(),
        key: String::new(),
        complete: true,
    }
}

fn deliveries_and_orders() -> Verified {
    let table = Table {
        database: "shop".into(),
        table: "deliveries".into(),
    };
    let mut deliveries = decode_metadata(
        vec![
            meta_row("id", "bigint", None),
            meta_row("amount", "decimal", None),
            meta_row("status", "varchar", Some("utf8mb4")),
            meta_row("created_at", "datetime", None),
            meta_row("payload", "varbinary", Some("binary")),
        ],
        &table,
    )
    .expect("metadata decodes");
    let mut generated = plain_field("gen_col", "varchar", Some("utf8mb4"));
    generated.generated = true;
    deliveries.columns.push(generated);
    let orders = Metadata {
        database: "shop".into(),
        table: "orders".into(),
        object_type: "BASE TABLE".into(),
        engine: Some("InnoDB".into()),
        columns: vec![
            plain_field("delivery_id", "bigint", None),
            plain_field("note", "text", Some("utf8mb4")),
        ],
    };
    Verified(vec![deliveries, orders])
}

fn sample_identity() -> CallIdentity {
    CallIdentity {
        session: ConnectedSessionId::generate(),
        connection_id: CONNECTION.into(),
        chat: ChatId::generate(),
        turn: TurnId::generate(),
        call: CallId::from_text("call-1"),
        pool_generation: Some(ExecutionPoolGeneration(1)),
    }
}

fn build_statement(request: &ReadRequest, verified: &Verified) -> Statement {
    let identity = sample_identity();
    Statement::build(&StatementInput {
        request,
        verified,
        identity: &identity,
        deadline: ReadLimits::default().default,
        extension: None,
    })
    .expect("statement builds")
}

fn field_shapes(statement: &Statement) -> Value {
    let fields: Vec<Value> = statement
        .fields
        .iter()
        .map(|field| json!({"label": field.label, "preview": field.preview}))
        .collect();
    json!(fields)
}

#[test]
fn statement_builder_covers_joins_aggregates_filters_and_previews() {
    assert!(identifier("orders").is_ok());
    assert!(identifier("orders;DROP").is_err());
    assert!(schema().is_object());
    assert!(table_schema().is_object());

    let verified = deliveries_and_orders();
    let complex = json!({
        "sources": [{"database": "shop", "table": "deliveries"}, {"database": "shop", "table": "orders"}],
        "joins": [{"left": {"source": 0, "name": "id"}, "right": {"source": 1, "name": "delivery_id"}}],
        "projections": [
            {"column": {"source": 0, "name": "status"}},
            {"column": {"source": 0, "name": "id"}, "aggregate": "count"},
            {"column": {"source": 0, "name": "amount"}, "aggregate": "sum"},
            {"column": {"source": 0, "name": "amount"}, "aggregate": "average"},
            {"column": {"source": 0, "name": "created_at"}, "aggregate": "min"},
            {"column": {"source": 1, "name": "note"}, "aggregate": "max"},
            {"column": {"source": 0, "name": "status"}},
            {"column": {"source": 0, "name": "status"}}
        ],
        "filters": [
            {"column": {"source": 0, "name": "status"}, "comparison": "eq", "literal": {"type": "text", "value": "failed"}},
            {"column": {"source": 0, "name": "id"}, "comparison": "ne", "literal": {"type": "integer", "value": -1}},
            {"column": {"source": 0, "name": "id"}, "comparison": "gt", "literal": {"type": "unsigned", "value": 5}},
            {"column": {"source": 0, "name": "amount"}, "comparison": "le", "literal": {"type": "number", "value": 99.5}},
            {"column": {"source": 0, "name": "id"}, "comparison": "lt", "literal": {"type": "boolean", "value": true}},
            {"column": {"source": 0, "name": "id"}, "comparison": "ge", "literal": {"type": "unsigned", "value": 1}}
        ],
        "matchAny": true,
        "groupBy": [{"source": 0, "name": "status"}],
        "orderBy": [{"column": {"source": 0, "name": "status"}, "descending": true}],
        "limit": 50
    });
    let parsed = ReadRequest::parse(&complex).expect("complex read parses");
    verified.validate(&parsed).expect("complex read validates");
    assert!(matches!(
        verified.category(&parsed.projections[4].column),
        Ok(Category::Temporal)
    ));

    let built = build_statement(&parsed, &verified);
    let sql = &built.review.statement;
    assert!(sql.contains("JOIN `shop`.`orders` AS s1"));
    assert!(
        sql.contains(" OR ")
            && sql.contains("GROUP BY")
            && sql.contains("ORDER BY")
            && sql.contains("LEFT(")
    );
    assert!(matches!(built.logged(), LoggedStatement::Bound(_)));
    assert_eq!(field_shapes(&built), data(POLICY)["statementFields"]);

    let plain = ReadRequest::parse(&json!({
        "sources": [{"database": "shop", "table": "deliveries"}],
        "projections": [{"column": {"source": 0, "name": "id"}}],
        "orderBy": [{"column": {"source": 0, "name": "id"}, "descending": false}],
        "limit": 10
    }))
    .expect("plain read parses");
    let plain_stmt = build_statement(&plain, &verified);
    assert!(matches!(plain_stmt.logged(), LoggedStatement::Text(_)));
    let approval = data(include_str!("../../fixtures/assistant/approval.json"));
    assert_eq!(plain_stmt.review.limits, approval["limits"]);
}

#[test]
fn read_limits_parser_clamps_and_reaches_statement_limits() {
    let verified = deliveries_and_orders();
    let plain = ReadRequest::parse(&json!({
        "sources": [{"database": "shop", "table": "deliveries"}],
        "projections": [{"column": {"source": 0, "name": "id"}}],
        "limit": 10
    }))
    .expect("plain read parses");
    let fixtures = data(READ_EXTENSION);
    for case in fixtures["readLimits"].as_array().unwrap() {
        let limits = parse_read_limits(
            case["storedDefault"].as_str(),
            case["storedLongest"].as_str(),
        );
        assert_eq!(
            limits,
            ReadLimits {
                default: Duration::from_mins(case["defaultMinutes"].as_u64().unwrap()),
                longest: Duration::from_mins(case["longestMinutes"].as_u64().unwrap()),
            }
        );
    }
    let custom = &fixtures["customDefault"];
    let custom_limits = parse_read_limits(custom.as_str(), None);
    let custom_stmt = Statement::build(&StatementInput {
        request: &plain,
        verified: &verified,
        identity: &sample_identity(),
        deadline: custom_limits.default,
        extension: None,
    })
    .expect("custom deadline builds");
    let approval = data(include_str!("../../fixtures/assistant/approval.json"));
    assert_eq!(custom_stmt.review.limits, approval["longerDeadlineLimits"]);
}

#[tokio::test]
async fn provider_reads_both_limits_unless_tests_override_them() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let resolve = || harness.provider.resolved_read_limits(&harness.state);
    let fallback_limits = ReadLimits::default();
    assert_eq!(resolve(), fallback_limits);

    let fixture = data(READ_EXTENSION);
    let stored = &fixture["providerSettings"];
    let default = stored["storedDefault"].as_str().unwrap();
    let longest = stored["storedLongest"].as_str().unwrap();
    {
        let db = harness.state.db.lock().expect("db");
        set_setting(&db, DEFAULT_READ_LIMIT_SETTING, default).unwrap();
        set_setting(&db, LONGEST_READ_LIMIT_SETTING, longest).unwrap();
    }
    assert_eq!(resolve(), parse_read_limits(Some(default), Some(longest)));
    harness.provider.override_read_limits(fallback_limits);
    assert_eq!(resolve(), fallback_limits);
}

#[test]
fn read_policy_rejects_incompatible_joins_filters_aggregates_and_unsafe_columns() {
    let mut verified = deliveries_and_orders();
    let mut non_selectable = plain_field("secret", "varchar", Some("utf8mb4"));
    non_selectable.selectable = false;
    let mut incomplete = plain_field("huge_enum", "varchar", Some("utf8mb4"));
    incomplete.complete = false;
    let mut virtual_extra = plain_field("virt", "int", None);
    virtual_extra.extra = "VIRTUAL GENERATED".into();
    verified.0[0]
        .columns
        .extend([non_selectable, incomplete, virtual_extra]);
    let invalid_cases = [
        json!({"sources": [{"database": "shop", "table": "deliveries"}, {"database": "shop", "table": "orders"}], "joins": [{"left": {"source": 0, "name": "status"}, "right": {"source": 1, "name": "delivery_id"}}], "projections": [{"column": {"source": 0, "name": "id"}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "id"}}], "filters": [{"column": {"source": 0, "name": "status"}, "comparison": "eq", "literal": {"type": "integer", "value": 1}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "id"}}], "filters": [{"column": {"source": 0, "name": "id"}, "comparison": "eq", "literal": {"type": "text", "value": "abc"}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "status"}, "aggregate": "sum"}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "gen_col"}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "payload"}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "secret"}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "huge_enum"}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "virt"}}], "limit": 5}),
        json!({"sources": [{"database": "shop", "table": "deliveries"}], "projections": [{"column": {"source": 0, "name": "missing_col"}}], "limit": 5}),
    ];
    for case in invalid_cases {
        let candidate = ReadRequest::parse(&case).expect("shape parses");
        assert!(verified.validate(&candidate).is_err());
    }
    let join_on_table_names = ReadRequest::parse(&json!({
        "sources": [{"database": "shop", "table": "deliveries"}, {"database": "shop", "table": "orders"}],
        "joins": [{"left": {"source": 0, "name": "deliveries"}, "right": {"source": 1, "name": "orders"}}],
        "projections": [{"column": {"source": 0, "name": "id"}}],
        "limit": 5
    }))
    .expect("shape parses");
    assert_eq!(
        verified
            .validate(&join_on_table_names)
            .unwrap_err()
            .to_string(),
        data(POLICY)["tableNameJoinRefusal"]
    );
    let unknown_source = sqllumen_lib::ai::tools::database::read_request::Column {
        source: 9,
        name: "id".into(),
    };
    assert!(verified.category(&unknown_source).is_err());
}

#[test]
fn metadata_decoding_rejects_empty_mismatch_and_duplicates() {
    let table = Table {
        database: "shop".into(),
        table: "deliveries".into(),
    };
    let sample = meta_row("id", "bigint", None);
    assert!(decode_metadata(vec![], &table).is_err());
    let wrong = Table {
        database: "other".into(),
        table: "deliveries".into(),
    };
    assert!(decode_metadata(vec![sample.clone()], &wrong).is_err());
    assert!(decode_metadata(vec![sample, meta_row("ID", "bigint", None)], &table).is_err());
}

fn column_refusal(field: Field) -> Option<String> {
    let request = json!({
        "sources": [{"database": "shop", "table": "deliveries"}],
        "projections": [{"column": {"source": 0, "name": field.name}}],
        "limit": 5
    });
    let mut verified = deliveries_and_orders();
    verified.0[0].columns.push(field);
    let refusal = verified
        .validate(&ReadRequest::parse(&request).expect("read parses"))
        .err()?;
    Some(refusal.to_string())
}

#[test]
fn refused_columns_name_their_type_and_reason() {
    let mut long_enum = plain_field("state", "enum", Some("utf8mb4"));
    long_enum.complete = false;
    let refused = [
        plain_field("flags", "set", Some("utf8mb4")),
        plain_field("extra", "json", None),
        plain_field("digest", "binary", None),
        plain_field("raw", "varchar", Some("binary")),
        plain_field("area", "geometry", None),
        long_enum,
    ];

    let refusals: Vec<Option<String>> = refused.into_iter().map(column_refusal).collect();

    assert_eq!(json!(refusals), data(POLICY)["columnRefusals"]);
}

#[test]
fn enum_columns_read_filter_and_join_as_label_text() {
    let mut verified = deliveries_and_orders();
    verified.0[0]
        .columns
        .push(plain_field("state", "enum", Some("utf8mb4")));
    let request = |literal: Value| {
        ReadRequest::parse(&json!({
            "sources": [
                {"database": "shop", "table": "deliveries"},
                {"database": "shop", "table": "orders"}
            ],
            "joins": [{"left": {"source": 0, "name": "state"}, "right": {"source": 1, "name": "note"}}],
            "projections": [{"column": {"source": 0, "name": "state"}}],
            "filters": [{"column": {"source": 0, "name": "state"}, "comparison": "eq", "literal": literal}],
            "limit": 5
        }))
        .expect("read parses")
    };
    let by_label = request(json!({"type": "text", "value": "failed"}));
    let by_index = request(json!({"type": "integer", "value": 2}));

    verified.validate(&by_label).expect("labels are text");
    let statement = build_statement(&by_label, &verified);
    let sql = statement
        .review
        .statement
        .replace(&statement.marker, "{read}");

    assert_eq!(sql, data(POLICY)["enumSql"]);
    assert_eq!(
        statement.review.bound_values,
        [BoundValueDisplay {
            type_name: "text".into(),
            value: "failed".into()
        }]
    );
    assert_eq!(
        verified.validate(&by_index).unwrap_err().to_string(),
        data(POLICY)["enumIndexRefusal"]
    );
}
