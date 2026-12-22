use super::cancellation;
use super::coordinator::{Failure, Permit};
use super::read_policy::{InspectError, Verified};
use super::read_request::ReadRequest;
use super::server_support::ServerFlavor;
use super::statement::{FieldShape, Statement};
use crate::ai::harness::access::fingerprint;
use crate::ai::harness::events::{OperationHandle, OperationState, RowCount};
use crate::ai::tool_results::{Completeness, KIB};
use crate::ai::tools::contracts::{
    ToolInvocation, ToolOutcome, ToolPayload, ToolText, ValidatedInput,
};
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
pub const DEFAULT_READ_LIMIT_SETTING: &str = "ai.assistant.readTimeoutMinutes";
pub const LONGEST_READ_LIMIT_SETTING: &str = "ai.assistant.maxReadTimeoutMinutes";
const MIN_READ_MINUTES: u64 = 1;
const MAX_DEFAULT_READ_MINUTES: u64 = 10;
const MAX_LONGEST_READ_MINUTES: u64 = 30;
const DEFAULT_READ_LIMIT: Duration = Duration::from_mins(1);
const LONGEST_READ_LIMIT: Duration = Duration::from_mins(5);
const SERVER_DEADLINE_GRACE: Duration = Duration::from_secs(5);
const CLEANUP: Duration = Duration::from_secs(1);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReadLimits {
    pub default: Duration,
    pub longest: Duration,
}

impl Default for ReadLimits {
    fn default() -> Self {
        Self {
            default: DEFAULT_READ_LIMIT,
            longest: LONGEST_READ_LIMIT,
        }
    }
}

struct ReadLimitSetting {
    key: &'static str,
    fallback: Duration,
    max_minutes: u64,
}

impl ReadLimitSetting {
    fn parse(&self, raw: Option<&str>) -> Duration {
        let Some(raw) = raw else {
            return self.fallback;
        };
        let Ok(minutes) = raw.trim().parse::<u64>() else {
            tracing::warn!(setting = self.key, value = %raw, "ignoring invalid assistant read limit; using default");
            return self.fallback;
        };
        Duration::from_mins(minutes.clamp(MIN_READ_MINUTES, self.max_minutes))
    }
}

pub fn parse_read_limits(default: Option<&str>, longest: Option<&str>) -> ReadLimits {
    let default_setting = ReadLimitSetting {
        key: DEFAULT_READ_LIMIT_SETTING,
        fallback: DEFAULT_READ_LIMIT,
        max_minutes: MAX_DEFAULT_READ_MINUTES,
    };
    let longest_setting = ReadLimitSetting {
        key: LONGEST_READ_LIMIT_SETTING,
        fallback: LONGEST_READ_LIMIT,
        max_minutes: MAX_LONGEST_READ_MINUTES,
    };
    let default = default_setting.parse(default);
    let longest = longest_setting.parse(longest).max(default);
    ReadLimits { default, longest }
}

pub(super) fn format_read_limit(deadline: Duration) -> String {
    let duration = jiff::SignedDuration::try_from(deadline).expect("bounded assistant deadline");
    let minutes = duration.as_mins();
    if duration != jiff::SignedDuration::from_mins(minutes) {
        return format!("{} s", duration.as_secs_f64());
    }
    format!("{minutes} min")
}

const SESSION: &str =
    "SELECT @@SESSION.transaction_isolation, DATABASE(), VERSION(), @@SESSION.time_zone";
const START: &str = "START TRANSACTION READ ONLY";
const END: &str = "ROLLBACK";
const READ_EVIDENCE_PREFIX: &str = "read:";
const ROWS_EVIDENCE_PREFIX: &str = "read-rows:";
const JSON_SEPARATOR_BYTES: usize = ",".len();
const SHORTENED_FIELDS_MEMBER_BYTES: usize = r#","shortenedFields":[]"#.len();

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Output {
    rows: Vec<LabelledRow>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    shortened_fields: Vec<ShortenedRow>,
    more_rows: bool,
    omitted_rows: bool,
    #[serde(skip)]
    bytes_before_stop: Option<usize>,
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
struct ReturnedRows<'a> {
    target: Option<&'a str>,
    rows: &'a [LabelledRow],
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
        let row = LabelledRow { cells };
        let shortened = ShortenedRow::listing(self.rows.len(), shortened_columns);
        let bytes = self.size_with_row(&row, shortened.as_ref())?;
        if bytes > MAX_BYTES {
            self.omitted_rows = true;
            return Ok(());
        }
        self.rows.push(row);
        self.shortened_fields.extend(shortened);
        self.bytes_before_stop = Some(bytes);
        Ok(())
    }

    fn size_with_row(
        &self,
        row: &LabelledRow,
        shortened: Option<&ShortenedRow>,
    ) -> Result<usize, Failure> {
        let current_bytes = match self.bytes_before_stop {
            Some(bytes) => bytes,
            None => self.encode()?.len(),
        };
        let row_separator = usize::from(!self.rows.is_empty()) * JSON_SEPARATOR_BYTES;
        let row_bytes = serde_json::to_vec(row).map_err(Failure::database)?.len();
        let Some(entry) = shortened else {
            return Ok(current_bytes + row_separator + row_bytes);
        };
        let shortened_overhead = match self.shortened_fields.is_empty() {
            true => SHORTENED_FIELDS_MEMBER_BYTES,
            false => JSON_SEPARATOR_BYTES,
        };
        let shortened_bytes = serde_json::to_vec(entry).map_err(Failure::database)?.len();
        Ok(current_bytes + row_separator + row_bytes + shortened_overhead + shortened_bytes)
    }

    fn completeness(&self) -> Completeness {
        let shortened = !self.shortened_fields.is_empty();
        let partial = self.more_rows || self.omitted_rows || shortened;
        if partial {
            return Completeness::Incomplete;
        }
        Completeness::Complete
    }

    fn evidence(&self, input: &ValidatedInput) -> Vec<String> {
        if self.completeness() == Completeness::Complete {
            return vec![format!("{READ_EVIDENCE_PREFIX}{}", input.canonical_key)];
        }
        if self.rows.is_empty() {
            return Vec::new();
        }
        let returned_rows = fingerprint(&ReturnedRows {
            target: input.target.as_deref(),
            rows: &self.rows,
        });
        vec![format!("{ROWS_EVIDENCE_PREFIX}{returned_rows}")]
    }

    pub fn outcome(self, input: &ValidatedInput) -> Result<ToolOutcome, Failure> {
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
            .with_row_count(row_count)
            .evidenced(self.evidence(input));
        Ok(outcome)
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
    pub(super) fn needs_approval(&self) -> bool {
        self.invocation.permissions.effective.require_approval
            || self.statement.review.extension.is_some()
    }

    async fn setup(&self, connection: &mut Conn) -> Result<(), Failure> {
        let flavor = check_session(
            connection,
            self.lease,
            self.invocation.events.expected_zone(),
        )
        .await?;
        let setting = flavor.deadline_setting(self.deadline + SERVER_DEADLINE_GRACE);
        logged_query::execute(connection, LoggedStatement::text(&setting))
            .await
            .map_err(Failure::mysql)?;
        logged_query::execute(connection, LoggedStatement::text(START))
            .await
            .map_err(Failure::mysql)?;
        let current = Verified::inspect(connection, &self.request)
            .await
            .map_err(changed_since_review)?;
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
            return result?.outcome(&self.invocation.input);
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
        result?.outcome(&self.invocation.input)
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

fn changed_since_review(error: InspectError) -> Failure {
    match error {
        InspectError::Refused(_) => Failure::Invalidated,
        InspectError::Database(error) => Failure::mysql(error),
    }
}

fn session_check_failure(error: mysql_async::Error) -> Failure {
    const UNKNOWN_SYSTEM_VARIABLE: u16 = 1193;
    let lacks_checked_variable = matches!(
        &error,
        mysql_async::Error::Server(server) if server.code == UNKNOWN_SYSTEM_VARIABLE
    );
    if lacks_checked_variable {
        return Failure::UnsupportedServer;
    }
    Failure::database(error)
}

pub fn verify_session(row: &DecodedRow, lease: &PoolLease) -> Result<ServerFlavor, Failure> {
    let isolation = row.required_text(0).map_err(Failure::database)?;
    let database = row.optional_text(1).map_err(Failure::database)?;
    let version = row.required_text(2).map_err(Failure::database)?;
    let flavor = ServerFlavor::from_version(&version).ok_or(Failure::UnsupportedServer)?;
    let valid = matches!(isolation.as_str(), "READ-COMMITTED" | "REPEATABLE-READ")
        && database == lease.params.default_database;
    if !valid {
        return Err(Failure::Invalidated);
    }
    Ok(flavor)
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
) -> Result<ServerFlavor, Failure> {
    let session = logged_query::fetch_first_decoded(connection, LoggedStatement::text(SESSION))
        .await
        .map_err(session_check_failure)?
        .ok_or(Failure::Invalidated)?;
    let flavor = verify_session(&session, lease)?;
    let Some(zone) = expected_zone else {
        return Ok(flavor);
    };
    let current = session.required_text(3).map_err(|_| Failure::ZoneChanged)?;
    if current != zone {
        return Err(Failure::ZoneChanged);
    }
    Ok(flavor)
}

pub async fn discard(connection: Conn) {
    let closed = timeout(CLEANUP, connection.disconnect()).await;
    if !matches!(closed, Ok(Ok(()))) {
        tracing::warn!("assistant checkout disconnect not confirmed");
    }
}
