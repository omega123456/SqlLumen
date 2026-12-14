use crate::mysql::cell_values::DecodedRow;
use crate::mysql::logged_query::{self, LoggedStatement};
use crate::mysql::registry::PoolLease;
use jiff::{civil::DateTime, tz::Offset};
use serde_json::json;
use std::time::Duration;
use tokio::time::timeout;

const CLOCK_QUERY: &str = "SELECT DATABASE(), NOW(), UTC_TIMESTAMP(), @@SESSION.time_zone";
const CLOCK_DEADLINE: Duration = Duration::from_secs(2);
const MAX_CLOCK_BYTES: usize = 420;
const UNAVAILABLE: &str = "Database clock unavailable.";

pub(crate) struct Clock {
    pub zone: String,
    pub text: String,
}

pub(crate) async fn capture(lease: &PoolLease) -> Result<Clock, String> {
    let query =
        logged_query::fetch_first_decoded_pooled(&lease.pool, LoggedStatement::text(CLOCK_QUERY));
    let row = tokio::select! {
        biased;
        () = lease.retired.cancelled() => return Err(unavailable("retired")),
        result = timeout(CLOCK_DEADLINE, query) => result
            .map_err(|_| unavailable("timeout"))?
            .map_err(|_| unavailable("query"))?
            .ok_or_else(|| unavailable("empty"))?,
    };
    let database = row.optional_text(0).map_err(|_| unavailable("database"))?;
    let stale = lease.retired.is_cancelled() || database != lease.params.default_database;
    if stale {
        return Err(unavailable("stale"));
    }
    render(row, database)
}

fn unavailable(reason: &'static str) -> String {
    tracing::warn!(reason, "assistant database clock unavailable");
    UNAVAILABLE.into()
}

fn datetime(row: &DecodedRow, index: usize) -> Result<DateTime, String> {
    row.required_text(index)
        .map_err(|_| unavailable("missing_time"))?
        .parse()
        .map_err(|_| unavailable("invalid_time"))
}

fn render(row: DecodedRow, database: Option<String>) -> Result<Clock, String> {
    let local = datetime(&row, 1)?;
    let utc = datetime(&row, 2)?;
    let zone = row.required_text(3).map_err(|_| unavailable("zone"))?;
    if zone.trim().is_empty() {
        return Err(unavailable("empty_zone"));
    }
    let offset = Offset::try_from(local.duration_since(utc)).map_err(|_| unavailable("offset"))?;
    let today = local.start_of_day();
    let yesterday = today.yesterday().map_err(|_| unavailable("date"))?;
    let mut fields = json!({
        "database": database,
        "date": local.date().to_string(),
        "local": local.to_string(),
        "utc": utc.to_string(),
        "zone": zone,
        "observedOffset": offset.to_string(),
        "yesterdayStart": yesterday.to_string(),
        "todayStart": today.to_string(),
    });
    let mut text = escaped_json(&fields);
    if text.len() > MAX_CLOCK_BYTES {
        fields
            .as_object_mut()
            .expect("clock fields")
            .remove("database");
        text = escaped_json(&fields);
    }
    if text.len() > MAX_CLOCK_BYTES {
        return Err(unavailable("size"));
    }
    Ok(Clock { zone, text })
}

fn escaped_json(fields: &serde_json::Value) -> String {
    fields
        .to_string()
        .replace('<', "\\u003c")
        .replace('>', "\\u003e")
}
