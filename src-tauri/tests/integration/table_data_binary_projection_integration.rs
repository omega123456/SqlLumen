//! Integration tests for binary column projection in table-data browsing.

#[cfg(not(coverage))]
mod binary_projection_integration {
    use crate::common::blob_step_helpers::connect_mock_pool;
    use crate::common::mock_mysql_server::{
        MockCell, MockColumnDef, MockMySqlServer, MockQueryStep,
    };
    use crate::common::table_page_steps::{
        info_schema_columns_step, nullable_column_row, primary_key_step,
    };
    use crate::common::tauri_ipc::{self, TestApp, invoke_tauri_command, open_mock_session};
    use opensrv_mysql::{ColumnFlags, ColumnType};
    use serde_json::json;
    use sqllumen_lib::commands::table_data as table_data_commands;
    use sqllumen_lib::mysql::metadata_cache::MetadataCache;
    use sqllumen_lib::mysql::pool::set_test_pool_factory;
    use sqllumen_lib::mysql::table_data::{
        PrimaryKeyInfo, TableDataResponse, insert_table_row_impl,
    };
    use sqllumen_lib::state::AppState;
    use std::collections::HashMap;

    fn build_app() -> TestApp {
        tauri_ipc::build_app(
            crate::common::test_app_state(),
            tauri::generate_handler![
                tauri_ipc::save_connection,
                tauri_ipc::open_connection,
                fetch_table_data
            ],
        )
    }

    #[tauri::command]
    async fn fetch_table_data(
        state: tauri::State<'_, AppState>,
        payload: sqllumen_lib::mysql::table_data::FetchTableDataRequest,
    ) -> Result<TableDataResponse, String> {
        table_data_commands::fetch_table_data(state, payload).await
    }

    async fn fetch_table_data_response(steps: Vec<MockQueryStep>) -> TableDataResponse {
        let server = MockMySqlServer::start_script(steps).await;
        set_test_pool_factory(None);

        let TestApp { app: _app, webview } = build_app();

        let session_id = open_mock_session(&webview, server.port);

        let response = invoke_tauri_command::<TableDataResponse>(
            &webview,
            "fetch_table_data",
            json!({
                "payload": {
                    "connectionId": session_id,
                    "tabId": "binary-projection-tab",
                    "database": "app_db",
                    "table": "assets",
                    "page": 1,
                    "pageSize": 50,
                    "sortColumn": null,
                    "sortDirection": null,
                    "filterModel": null
                }
            }),
        )
        .expect("fetch_table_data IPC should succeed");

        set_test_pool_factory(None);
        response
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fetch_table_data_projects_non_pk_blob_columns_with_octet_length() {
        let response = fetch_table_data_response(vec![
            info_schema_columns_step(vec![
                vec![
                    MockCell::Bytes(b"id"),
                    MockCell::Bytes(b"int"),
                    MockCell::Bytes(b"int(11)"),
                    MockCell::Bytes(b"NO"),
                    MockCell::Bytes(b"PRI"),
                    MockCell::Null,
                    MockCell::Bytes(b"auto_increment"),
                ],
                nullable_column_row(b"data", b"blob", b"blob"),
            ]),
            primary_key_step(b"id"),
            MockQueryStep::with_rows("SELECT `id`, OCTET_LENGTH(`data`) AS `data` FROM `app_db`.`assets` LIMIT 50 OFFSET 0", vec![
                    MockColumnDef::new("id", ColumnType::MYSQL_TYPE_LONG, ColumnFlags::NOT_NULL_FLAG | ColumnFlags::UNSIGNED_FLAG),
                    MockColumnDef::new("data", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::UNSIGNED_FLAG),
                ], vec![vec![MockCell::U32(7), MockCell::U64(4096)]]),
        ])
        .await;

        assert_eq!(
            response.rows,
            crate::common::shared_rows(vec![vec![json!(7), json!("[BLOB - 4 KB]")]])
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fetch_table_data_preserves_binary_primary_keys_as_hex() {
        let response = fetch_table_data_response(vec![
            info_schema_columns_step(vec![
                vec![
                    MockCell::Bytes(b"uuid"),
                    MockCell::Bytes(b"binary"),
                    MockCell::Bytes(b"binary(16)"),
                    MockCell::Bytes(b"NO"),
                    MockCell::Bytes(b"PRI"),
                    MockCell::Null,
                    MockCell::Bytes(b""),
                ],
                vec![
                    MockCell::Bytes(b"name"),
                    MockCell::Bytes(b"varchar"),
                    MockCell::Bytes(b"varchar(255)"),
                    MockCell::Bytes(b"NO"),
                    MockCell::Bytes(b""),
                    MockCell::Null,
                    MockCell::Bytes(b""),
                ],
            ]),
            primary_key_step(b"uuid"),
            MockQueryStep::with_rows(
                "SELECT `uuid`, `name` FROM `app_db`.`assets` LIMIT 50 OFFSET 0",
                vec![
                    MockColumnDef::new(
                        "uuid",
                        ColumnType::MYSQL_TYPE_BLOB,
                        ColumnFlags::BINARY_FLAG | ColumnFlags::PRI_KEY_FLAG,
                    ),
                    MockColumnDef::new(
                        "name",
                        ColumnType::MYSQL_TYPE_VAR_STRING,
                        ColumnFlags::NOT_NULL_FLAG,
                    ),
                ],
                vec![vec![
                    MockCell::Bytes(&[
                        0x12, 0x34, 0x56, 0x78, 0x90, 0xab, 0xcd, 0xef, 0xfe, 0xdc, 0xba, 0x09,
                        0x87, 0x65, 0x43, 0x21,
                    ]),
                    MockCell::Bytes(b"binary key row"),
                ]],
            ),
        ])
        .await;

        assert_eq!(
            response.rows,
            crate::common::shared_rows(vec![vec![
                json!("0x1234567890ABCDEFFEDCBA0987654321"),
                json!("binary key row")
            ]])
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fetch_table_data_keeps_null_binary_columns_as_json_null() {
        let response = fetch_table_data_response(vec![
            info_schema_columns_step(vec![
                vec![
                    MockCell::Bytes(b"id"),
                    MockCell::Bytes(b"int"),
                    MockCell::Bytes(b"int(11)"),
                    MockCell::Bytes(b"NO"),
                    MockCell::Bytes(b"PRI"),
                    MockCell::Null,
                    MockCell::Bytes(b"auto_increment"),
                ],
                nullable_column_row(b"data", b"blob", b"blob"),
            ]),
            primary_key_step(b"id"),
            MockQueryStep::with_rows("SELECT `id`, OCTET_LENGTH(`data`) AS `data` FROM `app_db`.`assets` LIMIT 50 OFFSET 0", vec![
                    MockColumnDef::new("id", ColumnType::MYSQL_TYPE_LONG, ColumnFlags::NOT_NULL_FLAG | ColumnFlags::UNSIGNED_FLAG),
                    MockColumnDef::new("data", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::UNSIGNED_FLAG),
                ], vec![vec![MockCell::U32(8), MockCell::Null]]),
        ])
        .await;

        assert_eq!(
            response.rows,
            crate::common::shared_rows(vec![vec![json!(8), serde_json::Value::Null]])
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fetch_table_data_accepts_signed_octet_length_results_for_non_pk_blobs() {
        let response = fetch_table_data_response(vec![
            info_schema_columns_step(vec![
                vec![
                    MockCell::Bytes(b"id"),
                    MockCell::Bytes(b"int"),
                    MockCell::Bytes(b"int(11)"),
                    MockCell::Bytes(b"NO"),
                    MockCell::Bytes(b"PRI"),
                    MockCell::Null,
                    MockCell::Bytes(b"auto_increment"),
                ],
                nullable_column_row(b"data", b"blob", b"blob"),
            ]),
            primary_key_step(b"id"),
            MockQueryStep::with_rows("SELECT `id`, OCTET_LENGTH(`data`) AS `data` FROM `app_db`.`assets` LIMIT 50 OFFSET 0", vec![
                    MockColumnDef::new("id", ColumnType::MYSQL_TYPE_LONG, ColumnFlags::NOT_NULL_FLAG | ColumnFlags::UNSIGNED_FLAG),
                    MockColumnDef::new("data", ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::empty()),
                ], vec![vec![MockCell::U32(9), MockCell::I64(14)]]),
        ])
        .await;

        assert_eq!(
            response.rows,
            crate::common::shared_rows(vec![vec![json!(9), json!("[BLOB - 14 B]")]])
        );
    }

    fn mixed_table_columns_step() -> MockQueryStep {
        info_schema_columns_step(vec![
            vec![
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"int"),
                MockCell::Bytes(b"int(11)"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b"PRI"),
                MockCell::Null,
                MockCell::Bytes(b"auto_increment"),
            ],
            vec![
                MockCell::Bytes(b"name"),
                MockCell::Bytes(b"varchar"),
                MockCell::Bytes(b"varchar(255)"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b""),
                MockCell::Null,
                MockCell::Bytes(b""),
            ],
            nullable_column_row(b"avatar", b"blob", b"blob"),
            nullable_column_row(b"bio", b"text", b"text"),
        ])
    }

    fn mixed_table_page_step() -> MockQueryStep {
        MockQueryStep::with_rows(
            "SELECT `id`, `name`, OCTET_LENGTH(`avatar`) AS `avatar`, `bio` FROM `app_db`.`assets` LIMIT 50 OFFSET 0",
            vec![
                MockColumnDef::new(
                    "id",
                    ColumnType::MYSQL_TYPE_LONG,
                    ColumnFlags::NOT_NULL_FLAG | ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "name",
                    ColumnType::MYSQL_TYPE_VAR_STRING,
                    ColumnFlags::NOT_NULL_FLAG,
                ),
                MockColumnDef::new(
                    "avatar",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new("bio", ColumnType::MYSQL_TYPE_BLOB, ColumnFlags::empty()),
            ],
            vec![vec![
                MockCell::U32(3),
                MockCell::Bytes(b"Ada"),
                MockCell::U64(512),
                MockCell::Bytes(b"Engineer and writer"),
            ]],
        )
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fetch_table_data_projects_only_binary_columns_in_mixed_tables() {
        let response = fetch_table_data_response(vec![
            mixed_table_columns_step(),
            primary_key_step(b"id"),
            mixed_table_page_step(),
        ])
        .await;

        assert_eq!(
            response.rows,
            crate::common::shared_rows(vec![vec![
                json!(3),
                json!("Ada"),
                json!("[BLOB - 512 B]"),
                json!("Engineer and writer"),
            ]])
        );
    }

    fn all_binary_types_columns_step() -> MockQueryStep {
        info_schema_columns_step(vec![
            vec![
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"int"),
                MockCell::Bytes(b"int(11)"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b"PRI"),
                MockCell::Null,
                MockCell::Bytes(b"auto_increment"),
            ],
            nullable_column_row(b"blob_col", b"blob", b"blob"),
            nullable_column_row(b"tinyblob_col", b"tinyblob", b"tinyblob"),
            nullable_column_row(b"mediumblob_col", b"mediumblob", b"mediumblob"),
            nullable_column_row(b"longblob_col", b"longblob", b"longblob"),
            nullable_column_row(b"binary_col", b"binary", b"binary(8)"),
            nullable_column_row(b"varbinary_col", b"varbinary", b"varbinary(64)"),
        ])
    }

    fn all_binary_types_page_step() -> MockQueryStep {
        MockQueryStep::with_rows(
            "SELECT `id`, OCTET_LENGTH(`blob_col`) AS `blob_col`, OCTET_LENGTH(`tinyblob_col`) AS `tinyblob_col`, OCTET_LENGTH(`mediumblob_col`) AS `mediumblob_col`, OCTET_LENGTH(`longblob_col`) AS `longblob_col`, OCTET_LENGTH(`binary_col`) AS `binary_col`, OCTET_LENGTH(`varbinary_col`) AS `varbinary_col` FROM `app_db`.`assets` LIMIT 50 OFFSET 0",
            vec![
                MockColumnDef::new(
                    "id",
                    ColumnType::MYSQL_TYPE_LONG,
                    ColumnFlags::NOT_NULL_FLAG | ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "blob_col",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "tinyblob_col",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "mediumblob_col",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "longblob_col",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "binary_col",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "varbinary_col",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
            ],
            vec![vec![
                MockCell::U32(5),
                MockCell::U64(1),
                MockCell::U64(2),
                MockCell::U64(3),
                MockCell::U64(4),
                MockCell::U64(8),
                MockCell::U64(64),
            ]],
        )
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn fetch_table_data_projects_all_supported_non_pk_binary_types() {
        let response = fetch_table_data_response(vec![
            all_binary_types_columns_step(),
            primary_key_step(b"id"),
            all_binary_types_page_step(),
        ])
        .await;

        assert_eq!(
            response.rows,
            crate::common::shared_rows(vec![vec![
                json!(5),
                json!("[BLOB - 1 B]"),
                json!("[BLOB - 2 B]"),
                json!("[BLOB - 3 B]"),
                json!("[BLOB - 4 B]"),
                json!("[BLOB - 8 B]"),
                json!("[BLOB - 64 B]"),
            ]])
        );
    }

    fn binary_key_columns_step() -> MockQueryStep {
        info_schema_columns_step(vec![
            vec![
                MockCell::Bytes(b"uuid"),
                MockCell::Bytes(b"binary"),
                MockCell::Bytes(b"binary(16)"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b"PRI"),
                MockCell::Null,
                MockCell::Bytes(b""),
            ],
            vec![
                MockCell::Bytes(b"name"),
                MockCell::Bytes(b"varchar"),
                MockCell::Bytes(b"varchar(255)"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b""),
                MockCell::Null,
                MockCell::Bytes(b""),
            ],
        ])
    }

    fn binary_key_refetch_step() -> MockQueryStep {
        MockQueryStep::with_rows(
            "SELECT `uuid`, `name` FROM `app_db`.`assets` WHERE `uuid` = ?",
            vec![
                MockColumnDef::new(
                    "uuid",
                    ColumnType::MYSQL_TYPE_BLOB,
                    ColumnFlags::BINARY_FLAG | ColumnFlags::PRI_KEY_FLAG,
                ),
                MockColumnDef::new(
                    "name",
                    ColumnType::MYSQL_TYPE_VAR_STRING,
                    ColumnFlags::NOT_NULL_FLAG,
                ),
            ],
            vec![vec![
                MockCell::Bytes(&[
                    0xde, 0xad, 0xbe, 0xef, 0xaa, 0xbb, 0xcc, 0xdd, 0x10, 0x20, 0x30, 0x40, 0x50,
                    0x60, 0x70, 0x80,
                ]),
                MockCell::Bytes(b"inserted binary pk"),
            ]],
        )
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn insert_table_row_refetch_preserves_binary_primary_key_as_hex() {
        let server = MockMySqlServer::start_script(vec![
            binary_key_columns_step(),
            primary_key_step(b"uuid"),
            binary_key_refetch_step(),
        ])
        .await;

        let pool = connect_mock_pool(&server).await;
        let metadata_cache = MetadataCache::new();
        let mut values = HashMap::new();
        values.insert(
            "uuid".to_string(),
            json!("0xDEADBEEFAABBCCDD1020304050607080"),
        );
        values.insert("name".to_string(), json!("inserted binary pk"));

        let inserted = insert_table_row_impl(
            &pool,
            &metadata_cache,
            &sqllumen_lib::mysql::table_data::InsertTableRowRequest {
                connection_id: "binary-projection-connection".to_string(),
                database: "app_db".to_string(),
                table: "assets".to_string(),
                values: values.clone(),
                primary_key_info: PrimaryKeyInfo {
                    key_columns: vec!["uuid".to_string()],
                    has_auto_increment: false,
                    is_unique_key_fallback: false,
                },
            },
        )
        .await
        .expect("insert with binary primary key should succeed");

        pool.disconnect().await.expect("mock pool disconnects");

        assert_eq!(
            inserted,
            vec![
                (
                    "uuid".to_string(),
                    json!("0xDEADBEEFAABBCCDD1020304050607080")
                ),
                ("name".to_string(), json!("inserted binary pk")),
            ]
        );
    }

    fn payload_columns_step() -> MockQueryStep {
        info_schema_columns_step(vec![
            vec![
                MockCell::Bytes(b"id"),
                MockCell::Bytes(b"int"),
                MockCell::Bytes(b"int(11)"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b"PRI"),
                MockCell::Null,
                MockCell::Bytes(b""),
            ],
            nullable_column_row(b"payload", b"blob", b"blob"),
            vec![
                MockCell::Bytes(b"name"),
                MockCell::Bytes(b"varchar"),
                MockCell::Bytes(b"varchar(255)"),
                MockCell::Bytes(b"NO"),
                MockCell::Bytes(b""),
                MockCell::Null,
                MockCell::Bytes(b""),
            ],
        ])
    }

    fn payload_refetch_step() -> MockQueryStep {
        MockQueryStep::with_rows(
            "SELECT `id`, OCTET_LENGTH(`payload`) AS `payload`, `name` FROM `app_db`.`assets` WHERE `id` = ?",
            vec![
                MockColumnDef::new(
                    "id",
                    ColumnType::MYSQL_TYPE_LONG,
                    ColumnFlags::NOT_NULL_FLAG
                        | ColumnFlags::PRI_KEY_FLAG
                        | ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "payload",
                    ColumnType::MYSQL_TYPE_LONGLONG,
                    ColumnFlags::UNSIGNED_FLAG,
                ),
                MockColumnDef::new(
                    "name",
                    ColumnType::MYSQL_TYPE_VAR_STRING,
                    ColumnFlags::NOT_NULL_FLAG,
                ),
            ],
            vec![vec![
                MockCell::U32(42),
                MockCell::U64(6),
                MockCell::Bytes(b"payload row"),
            ]],
        )
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn insert_table_row_refetch_projects_non_pk_binary_columns_with_placeholders() {
        let server = MockMySqlServer::start_script(vec![
            payload_columns_step(),
            primary_key_step(b"id"),
            payload_refetch_step(),
        ])
        .await;

        let pool = connect_mock_pool(&server).await;
        let metadata_cache = MetadataCache::new();
        let mut values = HashMap::new();
        values.insert("id".to_string(), json!(42));
        values.insert("payload".to_string(), json!("AQIDBAUG"));
        values.insert("name".to_string(), json!("payload row"));

        let inserted = insert_table_row_impl(
            &pool,
            &metadata_cache,
            &sqllumen_lib::mysql::table_data::InsertTableRowRequest {
                connection_id: "binary-projection-connection".to_string(),
                database: "app_db".to_string(),
                table: "assets".to_string(),
                values: values.clone(),
                primary_key_info: PrimaryKeyInfo {
                    key_columns: vec!["id".to_string()],
                    has_auto_increment: false,
                    is_unique_key_fallback: false,
                },
            },
        )
        .await
        .expect("insert with projected binary payload should succeed");

        pool.disconnect().await.expect("mock pool disconnects");

        assert_eq!(
            inserted,
            vec![
                ("id".to_string(), json!(42)),
                ("payload".to_string(), json!("[BLOB - 6 B]")),
                ("name".to_string(), json!("payload row")),
            ]
        );
    }
}
