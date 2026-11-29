//! Waits for SQL import and dump jobs to leave the running state.

use sqllumen_lib::commands::sql_dump::{get_dump_progress_impl, get_import_progress_impl};
use sqllumen_lib::state::{
    AppState, DumpJobProgress, DumpJobStatus, ImportJobProgress, ImportJobStatus,
};
use std::time::Duration;

use crate::common::polling::poll_until_settled;

pub const JOB_DEADLINE: Duration = Duration::from_secs(5);

pub async fn wait_for_import(state: &AppState, job_id: &str) -> ImportJobProgress {
    poll_until_settled(
        JOB_DEADLINE,
        || get_import_progress_impl(state, job_id).expect("import job exists"),
        |progress| progress.status != ImportJobStatus::Running,
    )
    .await
}

pub async fn wait_for_dump(state: &AppState, job_id: &str) -> DumpJobProgress {
    poll_until_settled(
        JOB_DEADLINE,
        || get_dump_progress_impl(state, job_id).expect("dump job exists"),
        |progress| progress.status != DumpJobStatus::Running,
    )
    .await
}
