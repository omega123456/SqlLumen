#![cfg(not(coverage))]

use crate::common::mock_mysql_server::{MockCell, MockColumnDef, MockMySqlServer, MockQueryStep};
use opensrv_mysql::{ColumnFlags, ColumnType};
use sqllumen_lib::mysql::pool::{BackgroundPool, set_test_pool_factory};

use crate::common::mock_session::{integer_column, mock_connection_input, mock_pool_with_params};

pub async fn connect_mock_pool(server: &MockMySqlServer) -> BackgroundPool {
    set_test_pool_factory(None);
    let mut params = mock_connection_input(server.port);
    params.default_database = Some("app_db".to_string());
    mock_pool_with_params(&params)
}

pub fn byte_length_cell(length: usize) -> MockCell {
    MockCell::I64(i64::try_from(length).expect("blob length fits i64"))
}

pub fn byte_length_u64(length: usize) -> u64 {
    u64::try_from(length).expect("blob length fits u64")
}

pub fn len_step(query: &'static str, cell: MockCell) -> MockQueryStep {
    MockQueryStep::with_rows(query, vec![integer_column("len")], vec![vec![cell]])
}

pub fn val_step(query: &'static str, cell: MockCell) -> MockQueryStep {
    MockQueryStep::with_rows(
        query,
        vec![MockColumnDef::new(
            "val",
            ColumnType::MYSQL_TYPE_BLOB,
            ColumnFlags::BINARY_FLAG,
        )],
        vec![vec![cell]],
    )
}
