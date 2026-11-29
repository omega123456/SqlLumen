#[cfg(not(coverage))]
use crate::common::mock_mysql_server::{MockCell, MockMySqlServer, MockQueryStep};
#[cfg(not(coverage))]
use crate::common::mock_session::{mock_pool, text_column};
use sqllumen_lib::mysql::query_executor::{TriggerMeta, ViewMeta, fetch_schema_metadata_full_impl};

#[test]
fn view_and_trigger_meta_expose_name_via_debug_and_serde() {
    let view = ViewMeta {
        name: "active_users".to_string(),
    };
    let trigger = TriggerMeta {
        name: "before_users_insert".to_string(),
    };

    assert!(format!("{view:?}").contains("active_users"));
    assert!(format!("{trigger:?}").contains("before_users_insert"));

    assert_eq!(
        serde_json::to_value(&view).expect("view should serialize")["name"],
        "active_users"
    );
    assert_eq!(
        serde_json::to_value(&trigger).expect("trigger should serialize")["name"],
        "before_users_insert"
    );
}

#[cfg(not(coverage))]
fn full_metadata_schemata_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME NOT IN ('information_schema','performance_schema','sys','mysql') ORDER BY SCHEMA_NAME",
        vec![text_column("SCHEMA_NAME")],
        vec![
            vec![MockCell::Bytes(b"app")],
            vec![MockCell::Bytes(b"analytics")],
        ],
    )
}

#[cfg(not(coverage))]
fn full_metadata_tables_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT t.TABLE_SCHEMA, t.TABLE_NAME, COALESCE(t.ENGINE,''), COALESCE(c.CHARACTER_SET_NAME,''), COALESCE(t.TABLE_ROWS,0), COALESCE(t.DATA_LENGTH,0) FROM information_schema.TABLES t LEFT JOIN information_schema.COLLATION_CHARACTER_SET_APPLICABILITY c ON c.COLLATION_NAME = t.TABLE_COLLATION WHERE t.TABLE_SCHEMA NOT IN ('information_schema','performance_schema','sys','mysql') ORDER BY t.TABLE_SCHEMA, t.TABLE_NAME",
        vec![
            text_column("TABLE_SCHEMA"),
            text_column("TABLE_NAME"),
            text_column("ENGINE"),
            text_column("CHARACTER_SET_NAME"),
            text_column("TABLE_ROWS"),
            text_column("DATA_LENGTH"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"InnoDB"),
                MockCell::Bytes(b"utf8mb4"),
                MockCell::Bytes(b"10"),
                MockCell::Bytes(b"2048"),
            ],
            vec![
                MockCell::Bytes(b"analytics"),
                MockCell::Bytes(b"events"),
                MockCell::Bytes(b"InnoDB"),
                MockCell::Bytes(b"utf8mb4"),
                MockCell::Bytes(b"25"),
                MockCell::Bytes(b"4096"),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn full_metadata_columns_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA NOT IN ('information_schema','performance_schema','sys','mysql') ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION",
        vec![
            text_column("TABLE_SCHEMA"),
            text_column("TABLE_NAME"),
            text_column("COLUMN_NAME"),
            text_column("DATA_TYPE"),
        ],
        vec![
            vec![
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"users"),
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"int"),
            ],
            vec![
                MockCell::Bytes(b"analytics"),
                MockCell::Bytes(b"events"),
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"bigint"),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn full_metadata_routines_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT ROUTINE_SCHEMA, ROUTINE_NAME, ROUTINE_TYPE FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA NOT IN ('information_schema','performance_schema','sys','mysql') ORDER BY ROUTINE_SCHEMA, ROUTINE_NAME",
        vec![
            text_column("ROUTINE_SCHEMA"),
            text_column("ROUTINE_NAME"),
            text_column("ROUTINE_TYPE"),
        ],
        vec![vec![
            MockCell::Bytes(b"app"),
            MockCell::Bytes(b"sync_users"),
            MockCell::Bytes(b"PROCEDURE"),
        ]],
    )
}

#[cfg(not(coverage))]
fn full_metadata_foreign_keys_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TABLE_SCHEMA, TABLE_NAME, CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_SCHEMA, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME, DELETE_RULE, UPDATE_RULE FROM information_schema.KEY_COLUMN_USAGE kcu JOIN information_schema.REFERENTIAL_CONSTRAINTS rc ON kcu.CONSTRAINT_NAME = rc.CONSTRAINT_NAME AND kcu.TABLE_SCHEMA = rc.CONSTRAINT_SCHEMA WHERE kcu.TABLE_SCHEMA IN (?, ?) AND kcu.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION",
        vec![],
        vec![],
    )
}

#[cfg(not(coverage))]
fn full_metadata_indexes_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, NON_UNIQUE, INDEX_TYPE, COLUMN_NAME, CARDINALITY FROM information_schema.STATISTICS WHERE TABLE_SCHEMA IN (?, ?) ORDER BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
        vec![],
        vec![],
    )
}

#[cfg(not(coverage))]
fn full_metadata_views_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TABLE_SCHEMA, TABLE_NAME FROM information_schema.VIEWS WHERE TABLE_SCHEMA IN (?, ?) AND TABLE_SCHEMA NOT IN ('information_schema', 'performance_schema', 'mysql', 'sys') ORDER BY TABLE_SCHEMA, TABLE_NAME",
        vec![text_column("TABLE_SCHEMA"), text_column("TABLE_NAME")],
        vec![
            vec![
                MockCell::Bytes(b"analytics"),
                MockCell::Bytes(b"daily_events"),
            ],
            vec![MockCell::Bytes(b"app"), MockCell::Bytes(b"active_users")],
        ],
    )
}

#[cfg(not(coverage))]
fn full_metadata_triggers_step() -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT TRIGGER_SCHEMA, TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA IN (?, ?) AND TRIGGER_SCHEMA NOT IN ('information_schema', 'performance_schema', 'mysql', 'sys') ORDER BY TRIGGER_SCHEMA, TRIGGER_NAME",
        vec![text_column("TRIGGER_SCHEMA"), text_column("TRIGGER_NAME")],
        vec![
            vec![
                MockCell::Bytes(b"analytics"),
                MockCell::Bytes(b"after_events_insert"),
            ],
            vec![
                MockCell::Bytes(b"app"),
                MockCell::Bytes(b"before_users_insert"),
            ],
        ],
    )
}

#[cfg(not(coverage))]
fn view_names<'items>(
    views: &'items std::collections::HashMap<String, Vec<ViewMeta>>,
    db: &str,
) -> Vec<&'items str> {
    views
        .get(db)
        .expect("views entry")
        .iter()
        .map(|item| item.name.as_str())
        .collect()
}

#[cfg(not(coverage))]
fn trigger_names<'items>(
    triggers: &'items std::collections::HashMap<String, Vec<TriggerMeta>>,
    db: &str,
) -> Vec<&'items str> {
    triggers
        .get(db)
        .expect("triggers entry")
        .iter()
        .map(|item| item.name.as_str())
        .collect()
}

#[cfg(not(coverage))]
#[tokio::test]
async fn fetch_schema_metadata_full_populates_views_and_triggers_by_database() {
    let steps = vec![
        full_metadata_schemata_step(),
        full_metadata_tables_step(),
        full_metadata_columns_step(),
        full_metadata_routines_step(),
        full_metadata_foreign_keys_step(),
        full_metadata_indexes_step(),
        full_metadata_views_step(),
        full_metadata_triggers_step(),
    ];

    let server = MockMySqlServer::start_script(steps).await;
    let pool = mock_pool(server.port);
    let state = crate::common::test_app_state();
    crate::common::mock_session::register_mock_pool(&state, "conn-vt", pool);

    let metadata = fetch_schema_metadata_full_impl(&state, "conn-vt")
        .await
        .expect("full metadata should include views and triggers");

    assert_eq!(
        metadata.databases,
        vec!["app".to_string(), "analytics".to_string()]
    );
    assert_eq!(view_names(&metadata.views, "app"), vec!["active_users"]);
    assert_eq!(
        view_names(&metadata.views, "analytics"),
        vec!["daily_events"]
    );
    assert_eq!(
        trigger_names(&metadata.triggers, "app"),
        vec!["before_users_insert"]
    );
    assert_eq!(
        trigger_names(&metadata.triggers, "analytics"),
        vec!["after_events_insert"]
    );

    let json = serde_json::to_value(&metadata).expect("metadata should serialize");
    assert_eq!(json["views"]["app"][0]["name"], "active_users");
    assert_eq!(
        json["triggers"]["analytics"][0]["name"],
        "after_events_insert"
    );
}

#[cfg(coverage)]
#[tokio::test]
async fn fetch_schema_metadata_full_coverage_stub_includes_empty_views_and_triggers() {
    let state = crate::common::test_app_state();
    crate::common::mock_session::register_mock_pool(
        &state,
        "conn-vt-coverage",
        crate::common::mock_session::unreachable_pool(),
    );

    let metadata = fetch_schema_metadata_full_impl(&state, "conn-vt-coverage")
        .await
        .expect("coverage stub should succeed");

    assert!(metadata.views.is_empty());
    assert!(metadata.triggers.is_empty());

    let json = serde_json::to_value(&metadata).expect("metadata should serialize");
    assert_eq!(json["views"], serde_json::json!({}));
    assert_eq!(json["triggers"], serde_json::json!({}));
}
