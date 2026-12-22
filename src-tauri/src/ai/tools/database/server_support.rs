use crate::mysql::pool::UNKNOWN_SERVER_VERSION;
use std::time::Duration;

const MYSQL_8_PREFIX: &str = "8.";
const MARIADB_11_PREFIX: &str = "11.";
const MARIADB_MARKER: &str = "MariaDB";
const MARIADB_REPLICATION_PREFIX: &str = "5.5.5-";

pub const UNSUPPORTED_SERVER: &str =
    "Data reads need MySQL 8.x or MariaDB 11.x, and this server is neither.";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ServerFlavor {
    MySql8,
    MariaDb11,
}

impl ServerFlavor {
    pub fn from_version(reported: &str) -> Option<Self> {
        let version = reported
            .strip_prefix(MARIADB_REPLICATION_PREFIX)
            .unwrap_or(reported);
        let is_maria_db = version.contains(MARIADB_MARKER);
        let is_mysql_8 = version.starts_with(MYSQL_8_PREFIX) && !is_maria_db;
        if is_mysql_8 {
            return Some(Self::MySql8);
        }
        let is_maria_db_11 = version.starts_with(MARIADB_11_PREFIX) && is_maria_db;
        is_maria_db_11.then_some(Self::MariaDb11)
    }

    pub fn deadline_setting(self, deadline: Duration) -> String {
        match self {
            Self::MySql8 => format!("SET SESSION max_execution_time = {}", deadline.as_millis()),
            Self::MariaDb11 => format!(
                "SET SESSION max_statement_time = {}",
                deadline.as_secs_f64()
            ),
        }
    }
}

pub fn is_known_to_refuse_reads(reported: &str) -> bool {
    let is_known = reported != UNKNOWN_SERVER_VERSION;
    is_known && ServerFlavor::from_version(reported).is_none()
}
