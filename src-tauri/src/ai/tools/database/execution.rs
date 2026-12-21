use super::cancellation;
use super::coordinator::{Failure, Permit};
use super::read_policy::Verified;
use super::read_request::ReadRequest;
use super::statement::{FieldShape, Statement};
use crate::ai::harness::events::{OperationHandle, OperationState, RowCount};
use crate::ai::tool_results::{Completeness, KIB};
use crate::ai::tools::contracts::{ToolInvocation, ToolOutcome, ToolPayload, ToolText};
use crate::mysql::cell_values::{DecodedRow, into_cell_json};
use crate::mysql::logged_query::{self, LoggedStatement};
use crate::mysql::registry::PoolLease;
use mysql_async::Conn;
use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};
use serde_json::Value;
use std::time::Duration;
use tokio::time::{Instant, timeout, timeout_at};

pub const MAX_BYTES: usize = 64 * KIB;
pub const READ_TIMEOUT_SETTING: &str = "ai.assistant.readTimeoutSeconds";
pub const DEFAULT_READ_TIMEOUT_SECONDS: u64 = 60;
pub const MIN_READ_TIMEOUT_SECONDS: u64 = 5;
pub const MAX_READ_TIMEOUT_SECONDS: u64 = 600;
pub const DEFAULT_DEADLINE: Duration = Duration::from_secs(DEFAULT_READ_TIMEOUT_SECONDS);
const CLEANUP: Duration = Duration::from_secs(1);

pub fn parse_read_timeout(raw: &str) -> Option<Duration> {
    let seconds = raw.trim().parse::<u64>().ok()?;
    let clamped = seconds.clamp(MIN_READ_TIMEOUT_SECONDS, MAX_READ_TIMEOUT_SECONDS);
    Some(Duration::from_secs(clamped))
}
const SESSION: &str =
    "SELECT @@SESSION.transaction_isolation, DATABASE(), VERSION(), @@SESSION.time_zone";
const START: &str = "START TRANSACTION READ ONLY";
const END: &str = "ROLLBACK";
const READ_EVIDENCE_PREFIX: &str = "read:";

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    rows: Vec<LabelledRow>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    shortened_fields: Vec<ShortenedRow>,
    more_rows: bool,
    omitted_rows: bool,
}

struct LabelledCell {
    label: String,
    value: Value,
}

struct LabelledRow {
    cells: Vec<LabelledCell>,
}

impl Serialize for LabelledRow {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(self.cells.len()))?;
        for cell in &self.cells {
            map.serialize_entry(&cell.label, &cell.value)?;
        }
        map.end()
    }
}

#[derive(Serialize)]
struct ShortenedRow {
    row: usize,
    columns: Vec<String>,
}

impl ShortenedRow {
    fn listing(row: usize, columns: Vec<String>) -> Option<Self> {
        if columns.is_empty() {
            return None;
        }
        Some(Self { row, columns })
    }
}

pub struct RowShape<'a> {
    pub fields: &'a [FieldShape],
    pub limit: usize,
}

impl Output {
    fn encode(&self) -> Result<String, Failure> {
        serde_json::to_string(self).map_err(Failure::database)
    }

    pub fn push_row(&mut self, row: DecodedRow, shape: &RowShape<'_>) -> Result<(), Failure> {
        if self.omitted_rows || self.more_rows {
            return Ok(());
        }
        if self.rows.len() == shape.limit {
            self.more_rows = true;
            return Ok(());
        }
        let mut cells = Vec::new();
        let mut shortened_columns = Vec::new();
        let mut values = row.into_cells().into_iter().map(into_cell_json);
        for field in shape.fields {
            cells.push(LabelledCell {
                label: field.label.clone(),
                value: values.next().ok_or(Failure::Invalidated)?,
            });
            let shortened = field.preview && shortened_flag(values.next())?;
            shortened_columns.extend(shortened.then(|| field.label.clone()));
        }
        if values.next().is_some() {
            return Err(Failure::Invalidated);
        }
        let row_index = self.rows.len();
        self.rows.push(LabelledRow { cells });
        self.shortened_fields
            .extend(ShortenedRow::listing(row_index, shortened_columns));
        let overflow = self.encode()?.len() > MAX_BYTES;
        if overflow {
            self.drop_last_row();
        }
        Ok(())
    }

    fn drop_last_row(&mut self) {
        self.rows.pop();
        let kept_rows = self.rows.len();
        self.shortened_fields.retain(|entry| entry.row < kept_rows);
        self.omitted_rows = true;
    }

    fn completeness(&self) -> Completeness {
        let shortened = !self.shortened_fields.is_empty();
        let partial = self.more_rows || self.omitted_rows || shortened;
        if partial {
            return Completeness::Incomplete;
        }
        Completeness::Complete
    }

    pub fn outcome(self, canonical_key: &str) -> Result<ToolOutcome, Failure> {
        let completeness = self.completeness();
        let text = self.encode()?;
        if text.len() > MAX_BYTES {
            return Err(Failure::Database);
        }
        let row_count = RowCount {
            returned: self.rows.len(),
            more: self.more_rows || self.omitted_rows,
        };
        let outcome = ToolOutcome::completed(ToolPayload::Text(ToolText { text, completeness }))
            .counted(self.rows.len())
            .with_row_count(row_count);
        if completeness != Completeness::Complete {
            return Ok(outcome);
        }
        Ok(outcome.evidenced(vec![format!("{READ_EVIDENCE_PREFIX}{canonical_key}")]))
    }
}

fn shortened_flag(flag: Option<Value>) -> Result<bool, Failure> {
    match flag.and_then(|value| value.as_u64()) {
        Some(0) => Ok(false),
        Some(1) => Ok(true),
        _ => Err(Failure::Invalidated),
    }
}

pub struct Read<'a> {
    pub invocation: &'a ToolInvocation,
    pub lease: &'a PoolLease,
    pub request: ReadRequest,
    pub verified: Verified,
    pub statement: Statement,
    pub operation: &'a OperationHandle,
    pub deadline: Duration,
    #[cfg(feature = "test-utils")]
    pub barrier: Option<super::ReadBarrier>,
}

impl Read<'_> {
    async fn setup(&self, connection: &mut Conn) -> Result<(), Failure> {
        check_session(
            connection,
            self.lease,
            self.invocation.events.expected_zone(),
        )
        .await?;
        logged_query::execute(connection, LoggedStatement::text(START))
            .await
            .map_err(Failure::database)?;
        let current = Verified::inspect(connection, &self.request)
            .await
            .map_err(|_| Failure::Invalidated)?;
        if current != self.verified {
            return Err(Failure::Invalidated);
        }
        Ok(())
    }

    async fn execute(&self, connection: &mut Conn, permit: Permit<'_>) -> Result<Output, Failure> {
        let deadline = Instant::now() + self.deadline;
        let stop = self.operation.stop_signal();
        tokio::select! {
            biased;
            ()=stop.cancelled()=>return Err(Failure::Cancelled),
            ()=self.invocation.cancellation.cancelled()=>return Err(Failure::Cancelled),
            ()=self.lease.retired.cancelled()=>return Err(Failure::Invalidated),
            ()=self.invocation.access.changed_since(&self.invocation.permissions)=>return Err(Failure::Invalidated),
            result=timeout_at(deadline,self.setup(connection))=>result.map_err(|_|Failure::Timeout)??,
        }
        permit.authorize(self)?;
        self.operation.update(OperationState::Running);
        let output = cancellation::run(connection, self, deadline).await?;
        #[cfg(feature = "test-utils")]
        if let Some(barrier) = &self.barrier {
            barrier.hold(deadline).await?;
        }
        Ok(output)
    }

    pub async fn run(
        &self,
        mut connection: Conn,
        permit: Permit<'_>,
    ) -> Result<ToolOutcome, Failure> {
        let result = self.execute(&mut connection, permit).await;
        let uncertain = matches!(
            result,
            Err(Failure::Unconfirmed
                | Failure::Timeout
                | Failure::Cancelled
                | Failure::Invalidated
                | Failure::ZoneChanged)
        );
        if uncertain {
            discard(connection).await;
            return result?.outcome(&self.invocation.input.canonical_key);
        }
        let cleanup = timeout(
            CLEANUP,
            logged_query::execute(&mut connection, LoggedStatement::text(END)),
        )
        .await;
        if !matches!(cleanup, Ok(Ok(_))) {
            tracing::warn!("assistant rollback failed; discarding checkout");
            discard(connection).await;
            return Err(result.err().unwrap_or(Failure::Database));
        }
        result?.outcome(&self.invocation.input.canonical_key)
    }

    #[cfg(not(coverage))]
    pub async fn stream(&self, connection: &mut Conn) -> Result<Output, Failure> {
        let mut rows = logged_query::stream(connection, self.statement.logged())
            .await
            .map_err(Failure::mysql)?;
        let mut output = Output::default();
        let shape = RowShape {
            fields: &self.statement.fields,
            limit: self.request.limit,
        };
        while let Some(row) = rows.next_decoded().await.map_err(Failure::mysql)? {
            output.push_row(row, &shape)?;
        }
        rows.finish();
        Ok(output)
    }

    #[cfg(coverage)]
    pub async fn stream(&self, connection: &mut Conn) -> Result<Output, Failure> {
        let _ = logged_query::stream(connection, self.statement.logged())
            .await
            .map_err(Failure::mysql)?;
        Err(Failure::Database)
    }
}

pub fn verify_session(row: &DecodedRow, lease: &PoolLease) -> Result<(), Failure> {
    let isolation = row.required_text(0).map_err(Failure::database)?;
    let database = row.optional_text(1).map_err(Failure::database)?;
    let version = row.required_text(2).map_err(Failure::database)?;
    let supported =
        version.starts_with("8.") || (version.starts_with("11.") && version.contains("MariaDB"));
    let valid = supported
        && matches!(isolation.as_str(), "READ-COMMITTED" | "REPEATABLE-READ")
        && database == lease.params.default_database;
    if !valid {
        return Err(Failure::Invalidated);
    }
    Ok(())
}

#[cfg(feature = "test-utils")]
pub async fn capture_clock(lease: &PoolLease) -> Result<String, String> {
    super::current_context::capture(lease)
        .await
        .map(|clock| clock.text)
}

pub async fn check_session(
    connection: &mut Conn,
    lease: &PoolLease,
    expected_zone: Option<&str>,
) -> Result<(), Failure> {
    let session = logged_query::fetch_first_decoded(connection, LoggedStatement::text(SESSION))
        .await
        .map_err(Failure::database)?
        .ok_or(Failure::Invalidated)?;
    verify_session(&session, lease)?;
    let Some(zone) = expected_zone else {
        return Ok(());
    };
    let current = session.required_text(3).map_err(|_| Failure::ZoneChanged)?;
    if current != zone {
        return Err(Failure::ZoneChanged);
    }
    Ok(())
}

pub async fn discard(connection: Conn) {
    let closed = timeout(CLEANUP, connection.disconnect()).await;
    if !matches!(closed, Ok(Ok(()))) {
        tracing::warn!("assistant checkout disconnect not confirmed");
    }
}
