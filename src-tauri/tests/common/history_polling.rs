//! Waits for the fire-and-forget query history writes the command bridges spawn.

use rusqlite::Connection;
use std::sync::Mutex;

use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until};

fn logged_history_count(db: &Mutex<Connection>) -> i64 {
    let conn = db.lock().expect("db lock");
    conn.query_row("SELECT COUNT(*) FROM query_history", [], |row| row.get(0))
        .expect("count query history")
}

pub async fn wait_for_logged_history(db: &Mutex<Connection>) -> bool {
    wait_until(BACKGROUND_WORK_DEADLINE, || logged_history_count(db) > 0).await
}
