pub const EDITOR_TAB: &str = "tab-1";

#[cfg(not(coverage))]
mod mock_editor_steps;

#[cfg(not(coverage))]
pub use mock_editor_steps::{
    EDITOR_ROW_LIMIT, KILL_FIRST_EDITOR_SESSION, call_query, database_step, editor_query, n_column,
    n_row, n_stream, single_row_step, wait_until_query_runs,
};
