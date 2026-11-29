//! Mock-server steps and editor requests shared by the editor-session suites.

use sqllumen_lib::mysql::query_executor::{ExecuteCallQueryRequest, ExecuteQueryRequest};
use sqllumen_lib::state::AppState;

use crate::common::mock_mysql_server::{
    MockCell, MockColumnDef, MockQueryStep, MockStreamRows, MockStreamStep,
};
use crate::common::mock_session::{integer_column, text_column};
use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until_async};

pub const EDITOR_TAB: &str = "tab-1";
pub const EDITOR_ROW_LIMIT: usize = 500;

pub fn n_column() -> Vec<MockColumnDef> {
    vec![integer_column("n")]
}

pub fn n_row(index: usize) -> Vec<MockCell> {
    vec![MockCell::I64(
        i64::try_from(index).expect("row index fits i64"),
    )]
}

pub fn n_stream(query: &'static str, count: usize) -> MockStreamStep {
    MockStreamStep::new(
        query,
        n_column(),
        MockStreamRows {
            count,
            make_row: n_row,
        },
    )
}

/// Pool validation takes mock connection 1, so the first editor session is connection 2.
pub const KILL_FIRST_EDITOR_SESSION: &str = "KILL QUERY 2";

pub fn database_step(database: Option<&'static [u8]>) -> MockQueryStep {
    MockQueryStep::with_rows(
        "SELECT DATABASE()",
        vec![text_column("DATABASE()")],
        vec![vec![database.map_or(MockCell::Null, MockCell::Bytes)]],
    )
}

pub fn single_row_step(query: &'static str) -> MockQueryStep {
    MockQueryStep::with_rows(query, n_column(), vec![vec![MockCell::I64(1)]])
}

pub fn editor_query(connection_id: &str, sql: &str) -> ExecuteQueryRequest {
    ExecuteQueryRequest {
        connection_id: connection_id.to_string(),
        tab_id: EDITOR_TAB.to_string(),
        sql: sql.to_string(),
        row_limit: Some(EDITOR_ROW_LIMIT),
        view_spec: None,
    }
}

pub fn call_query(connection_id: &str, sql: &str) -> ExecuteCallQueryRequest {
    ExecuteCallQueryRequest {
        connection_id: connection_id.to_string(),
        tab_id: EDITOR_TAB.to_string(),
        sql: sql.to_string(),
        row_limit: Some(EDITOR_ROW_LIMIT),
    }
}

pub async fn wait_until_query_runs(state: &AppState, connection_id: &str) {
    let running_key = (connection_id.to_string(), EDITOR_TAB.to_string());
    let started = wait_until_async(BACKGROUND_WORK_DEADLINE, || async {
        state
            .running_queries
            .read()
            .await
            .contains_key(&running_key)
    })
    .await;
    assert!(started, "query never started");
}
