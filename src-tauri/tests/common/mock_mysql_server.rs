// Coverage builds skip the script, stream, TLS and kill suites, yet live suites still build these step types.
#![cfg_attr(coverage, allow(dead_code))]

use async_trait::async_trait;
use jiff::SignedDuration;
use jiff::civil;
use jiff::fmt::temporal::DateTimePrinter;
use opensrv_mysql::{
    AsyncMysqlIntermediary, AsyncMysqlShim, Column, ColumnFlags, ColumnType, ErrorKind, InitWriter,
    IntermediaryOptions, OkResponse, ParamParser, QueryResultWriter, RowWriter,
    StatementMetaWriter, StatusFlags, ToMysqlValue, plain_run_with_options,
    secure_run_with_options,
};
use opensrv_rustls::ServerConfig;

use crate::common::column_definition_patch::{
    ColumnDefinitionPatch, MockColumnOverride, PacketOverrides,
};
use crate::common::first_packet_reader::FirstPacketReader;
use std::collections::{HashMap, HashSet};
use std::io;
use std::io::Write;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncWrite, BufWriter};
use tokio::net::tcp::{OwnedReadHalf, OwnedWriteHalf};
use tokio::net::{TcpListener, TcpStream};

pub const MOCK_SERVER_VERSION: &str = "8.0.36-mock";
pub const STREAMED_ROW_PAUSE: Duration = Duration::from_millis(5);
pub const BRIEF_STREAMED_ROW_PAUSE: Duration = Duration::from_millis(2);
const VERSION_QUERY: &str = "SELECT VERSION()";

#[derive(Debug, Clone)]
pub struct MockColumnDef {
    pub name: &'static str,
    pub coltype: ColumnType,
    pub colflags: ColumnFlags,
}

impl MockColumnDef {
    pub fn new(name: &'static str, coltype: ColumnType, colflags: ColumnFlags) -> Self {
        Self {
            name,
            coltype,
            colflags,
        }
    }
}

#[derive(Debug, Clone)]
pub enum MockCell {
    Null,
    I8(i8),
    U32(u32),
    I64(i64),
    U64(u64),
    F64(f64),
    DateTime(MockDateTimeValue),
    Time(MockTimeValue),
    Bytes(&'static [u8]),
}

const BINARY_DATETIME_LENGTH: u8 = 7;
const BINARY_DATETIME_WITH_MICROS_LENGTH: u8 = 11;
const BINARY_TIME_LENGTH: u8 = 8;
const BINARY_TIME_WITH_MICROS_LENGTH: u8 = 12;
const HOURS_PER_DAY: u32 = 24;
const TEXT_DATETIME_SEPARATOR: u8 = b' ';
const TEXT_DATETIME_MICROSECOND_DIGITS: u8 = 6;

const TEXT_DATETIME_PRINTER: DateTimePrinter = DateTimePrinter::new()
    .separator(TEXT_DATETIME_SEPARATOR)
    .precision(Some(0));
const TEXT_DATETIME_WITH_MICROS_PRINTER: DateTimePrinter = DateTimePrinter::new()
    .separator(TEXT_DATETIME_SEPARATOR)
    .precision(Some(TEXT_DATETIME_MICROSECOND_DIGITS));

#[derive(Debug, Clone, Copy)]
pub struct MockDateTimeValue(pub civil::DateTime);

impl MockDateTimeValue {
    fn subsec_microseconds(self) -> io::Result<u32> {
        let subsecond = SignedDuration::from_nanos(i64::from(self.0.subsec_nanosecond()));
        u32::try_from(subsecond.as_micros()).map_err(invalid_datetime_part)
    }

    fn text_printer(self) -> io::Result<DateTimePrinter> {
        if self.subsec_microseconds()? == 0 {
            return Ok(TEXT_DATETIME_PRINTER);
        }
        Ok(TEXT_DATETIME_WITH_MICROS_PRINTER)
    }
}

fn invalid_datetime_part(error: impl std::fmt::Display) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, error.to_string())
}

fn binary_datetime_length(has_fraction: bool) -> u8 {
    if has_fraction {
        return BINARY_DATETIME_WITH_MICROS_LENGTH;
    }
    BINARY_DATETIME_LENGTH
}

fn datetime_byte(part: i8) -> io::Result<u8> {
    u8::try_from(part).map_err(invalid_datetime_part)
}

impl ToMysqlValue for MockDateTimeValue {
    fn to_mysql_text<W: Write>(&self, writer: &mut W) -> io::Result<()> {
        let text = self.text_printer()?.datetime_to_string(&self.0);
        write_lenenc_str(writer, text.as_bytes())
    }

    fn to_mysql_bin<W: Write>(&self, writer: &mut W, column: &Column) -> io::Result<()> {
        let is_datetime_column = matches!(
            column.coltype,
            ColumnType::MYSQL_TYPE_DATETIME | ColumnType::MYSQL_TYPE_TIMESTAMP
        );
        if !is_datetime_column {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("tried to use {:?} as {:?}", self, column.coltype),
            ));
        }

        let microseconds = self.subsec_microseconds()?;
        let has_fraction = microseconds != 0;
        let year = u16::try_from(self.0.year()).map_err(invalid_datetime_part)?;

        writer.write_all(&[binary_datetime_length(has_fraction)])?;
        writer.write_all(&year.to_le_bytes())?;
        writer.write_all(&[
            datetime_byte(self.0.month())?,
            datetime_byte(self.0.day())?,
            datetime_byte(self.0.hour())?,
            datetime_byte(self.0.minute())?,
            datetime_byte(self.0.second())?,
        ])?;

        if has_fraction {
            writer.write_all(&microseconds.to_le_bytes())?;
        }

        Ok(())
    }
}

#[derive(Debug, Clone, Copy)]
pub struct MockTimeValue {
    pub negative: bool,
    pub hours: u32,
    pub minutes: u8,
    pub seconds: u8,
    pub microseconds: u32,
}

struct MockTimeDayParts {
    days: u32,
    hours: u8,
}

impl MockTimeValue {
    fn has_fraction(self) -> bool {
        self.microseconds != 0
    }

    fn sign_text(self) -> &'static str {
        if self.negative {
            return "-";
        }
        ""
    }

    fn fraction_text(self) -> String {
        if !self.has_fraction() {
            return String::new();
        }
        format!(".{:06}", self.microseconds)
    }

    fn binary_length(self) -> u8 {
        if self.has_fraction() {
            return BINARY_TIME_WITH_MICROS_LENGTH;
        }
        BINARY_TIME_LENGTH
    }

    fn format_text(self) -> String {
        format!(
            "{}{:02}:{:02}:{:02}{}",
            self.sign_text(),
            self.hours,
            self.minutes,
            self.seconds,
            self.fraction_text()
        )
    }

    fn day_parts(self) -> io::Result<MockTimeDayParts> {
        let hours = u8::try_from(self.hours % HOURS_PER_DAY).map_err(invalid_datetime_part)?;
        Ok(MockTimeDayParts {
            days: self.hours / HOURS_PER_DAY,
            hours,
        })
    }
}

impl ToMysqlValue for MockTimeValue {
    fn to_mysql_text<W: Write>(&self, writer: &mut W) -> io::Result<()> {
        write_lenenc_str(writer, self.format_text().as_bytes())
    }

    fn to_mysql_bin<W: Write>(&self, writer: &mut W, column: &Column) -> io::Result<()> {
        if column.coltype != ColumnType::MYSQL_TYPE_TIME {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("tried to use {:?} as {:?}", self, column.coltype),
            ));
        }

        let MockTimeDayParts { days, hours } = self.day_parts()?;

        writer.write_all(&[self.binary_length()])?;
        writer.write_all(&[u8::from(self.negative)])?;
        writer.write_all(&days.to_le_bytes())?;
        writer.write_all(&[hours, self.minutes, self.seconds])?;

        if self.has_fraction() {
            writer.write_all(&self.microseconds.to_le_bytes())?;
        }

        Ok(())
    }
}

fn write_lenenc_str<W: Write>(writer: &mut W, bytes: &[u8]) -> io::Result<()> {
    write_lenenc_int(writer, u64::try_from(bytes.len()).expect("len fits u64"))?;
    writer.write_all(bytes)
}

fn write_lenenc_int<W: Write>(writer: &mut W, value: u64) -> io::Result<()> {
    match value {
        0..=250 => writer.write_all(&[u8::try_from(value).expect("small lenenc fits u8")]),
        251..=65_535 => {
            writer.write_all(&[0xFC])?;
            writer.write_all(
                &u16::try_from(value)
                    .expect("u16 lenenc fits u16")
                    .to_le_bytes(),
            )
        }
        65_536..=16_777_215 => {
            writer.write_all(&[0xFD])?;
            let bytes = value.to_le_bytes();
            writer.write_all(&bytes[..3])
        }
        _ => {
            writer.write_all(&[0xFE])?;
            writer.write_all(&value.to_le_bytes())
        }
    }
}

#[derive(Debug, Clone)]
pub struct MockQueryResponse {
    pub query: &'static str,
    pub columns: Vec<MockColumnDef>,
    pub row: Vec<MockCell>,
}

#[derive(Debug, Clone)]
pub struct MockQueryStep {
    pub query: &'static str,
    pub columns: Vec<MockColumnDef>,
    pub rows: Vec<Vec<MockCell>>,
    pub error: Option<(ErrorKind, &'static [u8])>,
    pub affected_rows: Option<u64>,
}

impl From<MockQueryResponse> for MockQueryStep {
    fn from(response: MockQueryResponse) -> Self {
        Self::with_rows(response.query, response.columns, vec![response.row])
    }
}

impl MockQueryStep {
    pub fn with_rows(
        query: &'static str,
        columns: Vec<MockColumnDef>,
        rows: Vec<Vec<MockCell>>,
    ) -> Self {
        Self {
            query,
            columns,
            rows,
            error: None,
            affected_rows: None,
        }
    }

    pub fn error(query: &'static str, kind: ErrorKind, message: &'static [u8]) -> Self {
        Self {
            query,
            columns: Vec::new(),
            rows: Vec::new(),
            error: Some((kind, message)),
            affected_rows: None,
        }
    }

    pub fn ok_affected(query: &'static str, affected_rows: u64) -> Self {
        Self {
            query,
            columns: Vec::new(),
            rows: Vec::new(),
            error: None,
            affected_rows: Some(affected_rows),
        }
    }
}

/// opensrv 0.7 never flags more results after a row set, so the row set must come last in a reply.
#[derive(Debug, Clone)]
pub struct MockMultiResultStep {
    pub query: &'static str,
    pub leading_ok_affected: Vec<u64>,
    pub columns: Vec<MockColumnDef>,
    pub rows: Vec<Vec<MockCell>>,
}

#[derive(Debug, Clone)]
pub struct MockStreamStep {
    pub query: &'static str,
    pub leading_ok_affected: Vec<u64>,
    pub columns: Vec<MockColumnDef>,
    pub rows: MockStreamRows,
    pub throttle: Option<StreamThrottle>,
    pub end_error: Option<(ErrorKind, &'static [u8])>,
    pub stops_on_kill: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct StreamThrottle {
    pub rows_per_tick: usize,
    pub pause: Duration,
}

impl StreamThrottle {
    pub fn after_every_row(pause: Duration) -> Self {
        Self {
            rows_per_tick: 1,
            pause,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct MockStreamRows {
    pub count: usize,
    pub make_row: fn(usize) -> Vec<MockCell>,
}

impl MockStreamStep {
    pub fn new(query: &'static str, columns: Vec<MockColumnDef>, rows: MockStreamRows) -> Self {
        Self {
            query,
            leading_ok_affected: Vec::new(),
            columns,
            rows,
            throttle: None,
            end_error: None,
            stops_on_kill: false,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct MockScript {
    pub steps: Vec<MockQueryStep>,
    pub multi_result_steps: Vec<MockMultiResultStep>,
    pub stream_steps: Vec<MockStreamStep>,
    /// MySQL applies a `KILL QUERY` that arrives between statements to the next statement.
    pub kill_hits_next_statement: bool,
    pub rejected_username: Option<&'static str>,
    pub column_overrides: HashMap<&'static str, MockColumnOverride>,
    pub error_codes: HashMap<&'static [u8], u16>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MockQueryKind {
    Text,
    Prepared,
    InitDb,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedQuery {
    pub connection_id: u32,
    pub kind: MockQueryKind,
    pub sql: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PreparedExecution {
    pub connection_id: u32,
    pub statement_id: u32,
    pub sql: String,
    pub binds: Vec<RecordedBind>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum RecordedBind {
    Null,
    Bytes(Vec<u8>),
    Signed(i64),
    Unsigned(u64),
    Double(f64),
    Date(Vec<u8>),
    Time(Vec<u8>),
    Datetime(Vec<u8>),
}
impl From<opensrv_mysql::ParamValue<'_>> for RecordedBind {
    fn from(parameter: opensrv_mysql::ParamValue<'_>) -> Self {
        use opensrv_mysql::ValueInner;
        match parameter.value.into_inner() {
            ValueInner::NULL => Self::Null,
            ValueInner::Bytes(bytes) => Self::Bytes(bytes.to_vec()),
            ValueInner::Int(number) => Self::Signed(number),
            ValueInner::UInt(number) => Self::Unsigned(number),
            ValueInner::Double(number) => Self::Double(number),
            ValueInner::Date(bytes) => Self::Date(bytes.to_vec()),
            ValueInner::Time(bytes) => Self::Time(bytes.to_vec()),
            ValueInner::Datetime(bytes) => Self::Datetime(bytes.to_vec()),
        }
    }
}

#[derive(Debug)]
struct ActiveStream {
    sql: String,
    interrupted: AtomicBool,
}
struct StreamGuard<'a> {
    state: &'a MockKillState,
    thread: u64,
    stream: Arc<ActiveStream>,
}
impl Drop for StreamGuard<'_> {
    fn drop(&mut self) {
        self.state
            .active
            .lock()
            .expect("streams")
            .remove(&self.thread);
    }
}

#[derive(Debug, Default)]
struct MockKillState {
    active: Mutex<HashMap<u64, Arc<ActiveStream>>>,
    executions: Mutex<Vec<PreparedExecution>>,
    pending: AtomicBool,
    hits_next_statement: AtomicBool,
    received: AtomicUsize,
    killed_thread_ids: Mutex<Vec<u64>>,
}

impl MockKillState {
    fn take_pending_kill_hit(&self) -> bool {
        self.hits_next_statement.load(Ordering::SeqCst)
            && self.pending.swap(false, Ordering::SeqCst)
    }

    fn begin(&self, thread: u64, sql: &str) -> StreamGuard<'_> {
        let stream = Arc::new(ActiveStream {
            sql: sql.into(),
            interrupted: AtomicBool::new(false),
        });
        self.active
            .lock()
            .expect("streams")
            .insert(thread, stream.clone());
        StreamGuard {
            state: self,
            thread,
            stream,
        }
    }

    fn verified_thread(&self, binds: &[RecordedBind]) -> Option<u64> {
        let [RecordedBind::Unsigned(thread), RecordedBind::Bytes(marker)] = binds else {
            return None;
        };
        let marker = std::str::from_utf8(marker).ok()?;
        let active = self.active.lock().expect("streams");
        active.get(thread)?.sql.contains(marker).then_some(*thread)
    }

    fn interrupt(&self, thread: u64) {
        if let Some(stream) = self.active.lock().expect("streams").get(&thread) {
            stream.interrupted.store(true, Ordering::SeqCst);
            return;
        }
        self.pending.store(true, Ordering::SeqCst);
    }

    fn record_kill(&self, kill_sql: &str) {
        self.received.fetch_add(1, Ordering::SeqCst);
        let thread_id = kill_sql
            .split_whitespace()
            .last()
            .and_then(|last_word| last_word.parse::<u64>().ok());
        if let Some(thread_id) = thread_id {
            self.interrupt(thread_id);
            self.killed_thread_ids
                .lock()
                .expect("killed thread ids lock poisoned")
                .push(thread_id);
        }
    }
}

fn is_kill_query(normalized_sql: &str) -> bool {
    normalized_sql
        .to_ascii_uppercase()
        .starts_with(KILL_QUERY_PREFIX)
}

const KILL_QUERY_PREFIX: &str = "KILL QUERY";
const FIRST_MOCK_CONNECTION_ID: u32 = 1;

const QUERY_INTERRUPTED_MESSAGE: &[u8] = b"Query execution was interrupted";

struct OneShotReply {
    kind: MockQueryKind,
    step: MockQueryStep,
}

#[derive(Clone)]
struct MockMySqlBackend {
    steps: Arc<Vec<MockQueryStep>>,
    one_shot_replies: Arc<Mutex<Vec<OneShotReply>>>,
    /// Built up front because opensrv's result writer borrows the columns for the whole reply.
    multi_result_steps: Arc<Vec<(MockMultiResultStep, Vec<Column>)>>,
    unsupported_prepared_prefixes: Arc<Vec<String>>,
    prepared_steps: HashMap<u32, MockQueryStep>,
    prepared_sql: HashMap<u32, String>,
    next_statement_id: u32,
    text_queries: Arc<Mutex<Vec<String>>>,
    stream_steps: Arc<Vec<(MockStreamStep, Vec<Column>)>>,
    kill: Arc<MockKillState>,
    kill_statement_ids: HashSet<u32>,
    recorded_queries: Arc<Mutex<Vec<RecordedQuery>>>,
    connection_id: u32,
    rejected_username: Option<&'static str>,
    packet_overrides: PacketOverrides,
}

const VERSION_STATEMENT_ID: u32 = 1;
const FIRST_QUERY_STATEMENT_ID: u32 = 2;

impl MockMySqlBackend {
    fn with_steps(steps: Vec<MockQueryStep>) -> Self {
        Self::with_steps_and_unsupported_prepared_prefixes(steps, vec![])
    }

    fn with_steps_and_unsupported_prepared_prefixes(
        steps: Vec<MockQueryStep>,
        unsupported_prepared_prefixes: Vec<String>,
    ) -> Self {
        Self {
            steps: Arc::new(steps),
            one_shot_replies: Arc::default(),
            multi_result_steps: Arc::default(),
            unsupported_prepared_prefixes: Arc::new(
                unsupported_prepared_prefixes
                    .into_iter()
                    .map(|prefix| prefix.to_ascii_uppercase())
                    .collect(),
            ),
            prepared_steps: HashMap::new(),
            prepared_sql: HashMap::new(),
            next_statement_id: FIRST_QUERY_STATEMENT_ID,
            text_queries: Arc::default(),
            stream_steps: Arc::default(),
            kill: Arc::default(),
            kill_statement_ids: HashSet::new(),
            recorded_queries: Arc::default(),
            connection_id: FIRST_MOCK_CONNECTION_ID,
            rejected_username: None,
            packet_overrides: PacketOverrides::default(),
        }
    }

    fn record(&self, kind: MockQueryKind, sql: &str) {
        self.recorded_queries
            .lock()
            .expect("recorded queries lock poisoned")
            .push(RecordedQuery {
                connection_id: self.connection_id,
                kind,
                sql: sql.to_string(),
            });
    }

    fn record_text(&self, sql: &str) {
        self.text_queries
            .lock()
            .expect("text queries lock poisoned")
            .push(sql.to_string());
    }

    fn find_stream_step(&self, query: &str) -> Option<&(MockStreamStep, Vec<Column>)> {
        find_by_query(&self.stream_steps, query, |(step, _)| step.query)
    }

    async fn write_stream_step<'a, W: AsyncWrite + Send + Unpin>(
        prepared: &'a (MockStreamStep, Vec<Column>),
        guard: StreamGuard<'_>,
        mut results: QueryResultWriter<'a, W>,
    ) -> io::Result<()> {
        let (step, columns) = prepared;
        results = write_leading_ok_packets(results, &step.leading_ok_affected).await?;
        let mut writer = results.start(columns).await?;
        let rows_end = write_stream_rows(&mut writer, step, &guard.stream).await?;
        if rows_end == StreamRowsEnd::Killed {
            return writer
                .finish_error(ErrorKind::ER_QUERY_INTERRUPTED, &QUERY_INTERRUPTED_MESSAGE)
                .await;
        }
        if let Some((kind, message)) = step.end_error {
            return writer.finish_error(kind, &message).await;
        }
        writer.finish().await
    }

    async fn pause_after_throttled_row(throttle: Option<StreamThrottle>, index: usize) {
        let Some(throttle) = throttle else {
            return;
        };
        let completes_tick = (index + 1).is_multiple_of(throttle.rows_per_tick.max(1));
        if completes_tick {
            tokio::time::sleep(throttle.pause).await;
        }
    }

    fn normalize_query(query: &str) -> String {
        query
            .trim()
            .trim_end_matches(';')
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// mysql_async rejects prepare replies whose parameter count differs from the bound values.
    fn placeholder_params(query: &str) -> Vec<Column> {
        let mut quote: Option<char> = None;
        let mut count = 0;
        for character in query.chars() {
            let is_placeholder = quote.is_none() && character == '?';
            count += usize::from(is_placeholder);
            quote = Self::next_quote_state(quote, character);
        }
        (0..count)
            .map(|_| Column {
                table: String::new(),
                column: "?".to_string(),
                coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
                colflags: ColumnFlags::empty(),
            })
            .collect()
    }

    fn next_quote_state(quote: Option<char>, character: char) -> Option<char> {
        match (quote, character) {
            (Some(open_quote), current) if current == open_quote => None,
            (Some(open_quote), _) => Some(open_quote),
            (None, '\'' | '"' | '`') => Some(character),
            (None, _) => None,
        }
    }

    fn take_one_shot_reply(&self, kind: MockQueryKind, query: &str) -> Option<MockQueryStep> {
        let mut replies = self.one_shot_replies.lock().expect("one-shot replies");
        if replies.is_empty() {
            return None;
        }
        let matches_query = query_matcher(query);
        let index = replies.iter().position(|reply| {
            let same_kind = reply.kind == kind;
            same_kind && matches_query(reply.step.query)
        })?;
        Some(replies.remove(index).step)
    }

    fn find_step(&self, query: &str) -> Option<MockQueryStep> {
        find_by_query(&self.steps, query, |step| step.query).cloned()
    }

    fn find_multi_result_step(&self, query: &str) -> Option<&(MockMultiResultStep, Vec<Column>)> {
        find_by_query(&self.multi_result_steps, query, |(step, _)| step.query)
    }

    fn rejects_prepared_statement(&self, query: &str) -> bool {
        let normalized = Self::normalize_query(query).to_ascii_uppercase();
        self.unsupported_prepared_prefixes
            .iter()
            .any(|prefix| normalized.starts_with(prefix))
    }

    fn step_columns(step: &MockQueryStep) -> Vec<Column> {
        Self::mock_columns(&step.columns)
    }

    fn mock_columns(columns: &[MockColumnDef]) -> Vec<Column> {
        columns
            .iter()
            .map(|column| Column {
                table: String::new(),
                column: column.name.to_string(),
                coltype: column.coltype,
                colflags: column.colflags,
            })
            .collect()
    }

    async fn write_step<W: AsyncWrite + Send + Unpin>(
        step: &MockQueryStep,
        results: QueryResultWriter<'_, W>,
    ) -> io::Result<()> {
        if let Some((kind, message)) = step.error {
            return results.error(kind, message).await;
        }

        if let Some(affected_rows) = step.affected_rows {
            return results
                .completed(OkResponse {
                    affected_rows,
                    ..Default::default()
                })
                .await;
        }

        let columns = Self::step_columns(step);

        let mut writer = results.start(&columns).await?;
        Self::write_rows(&mut writer, &step.rows).await?;
        writer.finish().await
    }

    async fn write_rows<W: AsyncWrite + Send + Unpin>(
        writer: &mut RowWriter<'_, W>,
        rows: &[Vec<MockCell>],
    ) -> io::Result<()> {
        for row in rows {
            Self::write_row_cells(writer, row)?;
            writer.end_row().await?;
        }
        Ok(())
    }

    fn write_row_cells<W: AsyncWrite + Send + Unpin>(
        writer: &mut RowWriter<'_, W>,
        row: &[MockCell],
    ) -> io::Result<()> {
        for cell in row {
            match cell {
                MockCell::Null => writer.write_col(Option::<u8>::None)?,
                MockCell::I8(value) => writer.write_col(*value)?,
                MockCell::U32(value) => writer.write_col(*value)?,
                MockCell::I64(value) => writer.write_col(*value)?,
                MockCell::U64(value) => writer.write_col(*value)?,
                MockCell::F64(value) => writer.write_col(*value)?,
                MockCell::DateTime(value) => writer.write_col(*value)?,
                MockCell::Time(value) => writer.write_col(*value)?,
                MockCell::Bytes(value) => writer.write_col(*value)?,
            }
        }
        Ok(())
    }

    async fn write_multi_result_step<'a, W: AsyncWrite + Send + Unpin>(
        step: &'a MockMultiResultStep,
        columns: &'a [Column],
        results: QueryResultWriter<'a, W>,
    ) -> io::Result<()> {
        let results = write_leading_ok_packets(results, &step.leading_ok_affected).await?;
        let mut writer = results.start(columns).await?;
        Self::write_rows(&mut writer, &step.rows).await?;
        writer.finish().await
    }
}

fn find_by_query<'items, T>(
    items: &'items [T],
    query: &str,
    query_of: impl Fn(&T) -> &str,
) -> Option<&'items T> {
    let matches_query = query_matcher(query);
    items.iter().find(|item| matches_query(query_of(item)))
}

fn query_matcher(query: &str) -> impl Fn(&str) -> bool {
    let normalized = MockMySqlBackend::normalize_query(query);
    let template = normalized
        .split_whitespace()
        .map(statement_token)
        .collect::<Vec<_>>()
        .join(" ");
    move |expected| {
        let expected = MockMySqlBackend::normalize_query(expected);
        if expected.eq_ignore_ascii_case(&normalized) {
            return true;
        }
        expected.eq_ignore_ascii_case(&template)
    }
}

fn statement_token(token: &str) -> &str {
    const UUID_HEX_LENGTH: usize = 32;
    let alias = token.trim_end_matches(',').strip_prefix("read_");
    let generated = alias.is_some_and(|suffix| {
        suffix.len() == UUID_HEX_LENGTH && suffix.chars().all(|digit| digit.is_ascii_hexdigit())
    });
    match (generated, token.ends_with(',')) {
        (true, true) => "{read},",
        (true, false) => "{read}",
        _ => token,
    }
}

async fn write_leading_ok_packets<'a, W: AsyncWrite + Send + Unpin>(
    mut results: QueryResultWriter<'a, W>,
    affected_row_counts: &[u64],
) -> io::Result<QueryResultWriter<'a, W>> {
    for &affected_rows in affected_row_counts {
        results = results
            .complete_one(OkResponse {
                affected_rows,
                status_flags: StatusFlags::SERVER_MORE_RESULTS_EXISTS,
                ..Default::default()
            })
            .await?;
    }
    Ok(results)
}

fn is_version_query(normalized_query: &str) -> bool {
    normalized_query.eq_ignore_ascii_case(VERSION_QUERY)
}

fn version_columns() -> [Column; 1] {
    [Column {
        table: String::new(),
        column: "VERSION()".to_string(),
        coltype: ColumnType::MYSQL_TYPE_VAR_STRING,
        colflags: ColumnFlags::empty(),
    }]
}

async fn write_version_row<W: AsyncWrite + Send + Unpin, V: ToMysqlValue + Send>(
    results: QueryResultWriter<'_, W>,
    version: V,
) -> io::Result<()> {
    let columns = version_columns();
    let mut writer = results.start(&columns).await?;
    writer.write_col(version)?;
    writer.finish().await
}

fn with_opensrv_columns<S>(
    steps: Vec<S>,
    columns_of: impl Fn(&S) -> &[MockColumnDef],
) -> Arc<Vec<(S, Vec<Column>)>> {
    Arc::new(
        steps
            .into_iter()
            .map(|step| {
                let columns = MockMySqlBackend::mock_columns(columns_of(&step));
                (step, columns)
            })
            .collect(),
    )
}

#[async_trait]
impl<W: AsyncWrite + Send + Unpin> AsyncMysqlShim<W> for MockMySqlBackend {
    type Error = io::Error;

    fn version(&self) -> String {
        MOCK_SERVER_VERSION.to_string()
    }

    fn connect_id(&self) -> u32 {
        self.connection_id
    }

    async fn authenticate(
        &self,
        _auth_plugin: &str,
        username: &[u8],
        _salt: &[u8],
        _auth_data: &[u8],
    ) -> bool {
        let rejected = self.rejected_username.map(str::as_bytes);
        rejected != Some(username)
    }

    async fn on_prepare<'a>(
        &'a mut self,
        query: &'a str,
        info: StatementMetaWriter<'a, W>,
    ) -> Result<(), Self::Error> {
        let normalized = Self::normalize_query(query);
        self.record(MockQueryKind::Prepared, &normalized);

        if is_version_query(&normalized) {
            self.prepared_sql.insert(VERSION_STATEMENT_ID, query.into());
            return info
                .reply(VERSION_STATEMENT_ID, &[], &version_columns())
                .await;
        }

        if self.rejects_prepared_statement(query) {
            return info
                .error(
                    ErrorKind::ER_UNSUPPORTED_PS,
                    b"This command is not supported in the prepared statement protocol yet",
                )
                .await;
        }

        // mysql_async caches statements per connection; opensrv parses each execute by its id's params.
        let statement_id = self.next_statement_id;
        self.next_statement_id += 1;
        let params = Self::placeholder_params(query);
        self.prepared_sql.insert(statement_id, query.into());
        if let Some((_, columns)) = self.find_stream_step(query) {
            return info.reply(statement_id, &params, columns).await;
        }

        if let Some(step) = self.find_step(query) {
            let columns = Self::step_columns(&step);
            self.prepared_steps.insert(statement_id, step);
            return info.reply(statement_id, &params, &columns).await;
        }

        // A prepared execute carries only the statement id, so KILLs are recognised here.
        if is_kill_query(&normalized) {
            self.kill_statement_ids.insert(statement_id);
        }

        info.reply(statement_id, &params, &[]).await
    }

    async fn on_execute<'a>(
        &'a mut self,
        statement_id: u32,
        params: ParamParser<'a>,
        results: QueryResultWriter<'a, W>,
    ) -> Result<(), Self::Error> {
        let sql = self.prepared_sql.get(&statement_id).expect("prepared SQL");
        let binds = params
            .into_iter()
            .map(RecordedBind::from)
            .collect::<Vec<_>>();
        let execution = PreparedExecution {
            connection_id: self.connection_id,
            statement_id,
            sql: sql.clone(),
            binds,
        };
        let verified = self.kill.verified_thread(&execution.binds);
        self.kill
            .executions
            .lock()
            .expect("executions")
            .push(execution);
        if let Some(step) = self.take_one_shot_reply(MockQueryKind::Prepared, sql) {
            return Self::write_step(&step, results).await;
        }
        if let Some(prepared) = self.find_stream_step(sql) {
            let guard = self.kill.begin(u64::from(self.connection_id), sql);
            return Self::write_stream_step(prepared, guard, results).await;
        }
        if statement_id == VERSION_STATEMENT_ID {
            return write_version_row(results, MOCK_SERVER_VERSION.as_bytes()).await;
        }

        if let Some(step) = self.prepared_steps.get(&statement_id) {
            return Self::write_step(step, results).await;
        }

        if sql.starts_with(
            "SELECT ID FROM information_schema.PROCESSLIST WHERE ID = ? AND COMMAND IN",
        ) {
            let columns = [MockColumnDef::new(
                "ID",
                ColumnType::MYSQL_TYPE_LONGLONG,
                ColumnFlags::UNSIGNED_FLAG,
            )];
            let columns = Self::mock_columns(&columns);
            let mut writer = results.start(&columns).await?;
            if let Some(thread) = verified {
                writer.write_col(thread)?;
                writer.end_row().await?;
            }
            return writer.finish().await;
        }
        if self.kill_statement_ids.contains(&statement_id) {
            self.kill.record_kill(sql);
        }

        results.completed(OkResponse::default()).await
    }

    async fn on_close<'a>(&'a mut self, statement: u32) {
        self.prepared_sql.remove(&statement);
        self.prepared_steps.remove(&statement);
        self.kill_statement_ids.remove(&statement);
    }

    async fn on_init<'a>(
        &'a mut self,
        db: &'a str,
        writer: InitWriter<'a, W>,
    ) -> Result<(), Self::Error> {
        // opensrv routes both COM_INIT_DB and `USE db` queries here.
        let query = format!("USE {db}");
        self.record_text(&query);
        self.record(MockQueryKind::InitDb, &query);
        if let Some((kind, message)) = self.find_step(&query).and_then(|step| step.error) {
            return writer.error(kind, message).await;
        }
        writer.ok().await
    }

    async fn on_query<'a>(
        &'a mut self,
        query: &'a str,
        results: QueryResultWriter<'a, W>,
    ) -> Result<(), Self::Error> {
        let normalized = Self::normalize_query(query);
        self.record_text(&normalized);
        self.record(MockQueryKind::Text, &normalized);

        if is_kill_query(&normalized) {
            if let Some(step) = self.find_step(query) {
                return Self::write_step(&step, results).await;
            }
            self.kill.record_kill(&normalized);
            return results.completed(OkResponse::default()).await;
        }

        if self.kill.take_pending_kill_hit() {
            return results
                .error(ErrorKind::ER_QUERY_INTERRUPTED, QUERY_INTERRUPTED_MESSAGE)
                .await;
        }

        if let Some(step) = self.take_one_shot_reply(MockQueryKind::Text, &normalized) {
            return Self::write_step(&step, results).await;
        }

        if is_version_query(&normalized) {
            return write_version_row(results, MOCK_SERVER_VERSION).await;
        }

        if let Some((step, columns)) = self.find_multi_result_step(query) {
            return Self::write_multi_result_step(step, columns, results).await;
        }

        if let Some(prepared) = self.find_stream_step(query) {
            let guard = self.kill.begin(u64::from(self.connection_id), query);
            return Self::write_stream_step(prepared, guard, results).await;
        }

        if let Some(step) = self.find_step(query) {
            return Self::write_step(&step, results).await;
        }

        results.completed(OkResponse::default()).await
    }
}

pub struct MockMySqlServer {
    pub port: u16,
    one_shot_replies: Arc<Mutex<Vec<OneShotReply>>>,
    accept_task: tokio::task::JoinHandle<()>,
    connections: Arc<AtomicUsize>,
    live_connections: Arc<AtomicUsize>,
    connection_tasks: Arc<Mutex<Vec<tokio::task::JoinHandle<()>>>>,
    text_queries: Arc<Mutex<Vec<String>>>,
    recorded_queries: Arc<Mutex<Vec<RecordedQuery>>>,
    kill: Arc<MockKillState>,
}

impl MockMySqlServer {
    pub async fn start(response: MockQueryResponse) -> Self {
        Self::start_script(vec![response.into()]).await
    }

    pub async fn start_script(steps: Vec<MockQueryStep>) -> Self {
        Self::start_script_with_unsupported_prepared_prefixes(steps, vec![]).await
    }

    pub async fn start_script_with_multi_results(
        steps: Vec<MockQueryStep>,
        multi_result_steps: Vec<MockMultiResultStep>,
    ) -> Self {
        Self::start_with(MockScript {
            steps,
            multi_result_steps,
            ..MockScript::default()
        })
        .await
    }

    pub async fn start_with(script: MockScript) -> Self {
        Self::start_backend(Self::script_backend(script)).await
    }

    pub async fn start_with_tls(script: MockScript, tls_config: Arc<ServerConfig>) -> Self {
        Self::start_serving(Self::script_backend(script), Some(tls_config)).await
    }

    fn script_backend(script: MockScript) -> MockMySqlBackend {
        let mut backend = MockMySqlBackend::with_steps(script.steps);
        backend.multi_result_steps =
            with_opensrv_columns(script.multi_result_steps, |step| &step.columns);
        backend.stream_steps = with_opensrv_columns(script.stream_steps, |step| &step.columns);
        backend
            .kill
            .hits_next_statement
            .store(script.kill_hits_next_statement, Ordering::SeqCst);
        backend.rejected_username = script.rejected_username;
        backend.packet_overrides = PacketOverrides {
            columns: Arc::new(script.column_overrides),
            error_codes: Arc::new(script.error_codes),
        };
        backend
    }

    pub async fn start_script_with_unsupported_prepared_prefixes(
        steps: Vec<MockQueryStep>,
        unsupported_prepared_prefixes: Vec<&'static str>,
    ) -> Self {
        Self::start_backend(
            MockMySqlBackend::with_steps_and_unsupported_prepared_prefixes(
                steps,
                unsupported_prepared_prefixes
                    .into_iter()
                    .map(str::to_string)
                    .collect(),
            ),
        )
        .await
    }

    async fn start_backend(backend: MockMySqlBackend) -> Self {
        Self::start_serving(backend, None).await
    }

    async fn start_serving(backend: MockMySqlBackend, tls: Option<Arc<ServerConfig>>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .expect("should bind mock mysql server");
        let port = listener
            .local_addr()
            .expect("should read local addr")
            .port();

        let connections = Arc::new(AtomicUsize::new(0));
        let live_connections = Arc::new(AtomicUsize::new(0));
        let one_shot_replies = Arc::clone(&backend.one_shot_replies);
        let text_queries = Arc::clone(&backend.text_queries);
        let recorded_queries = Arc::clone(&backend.recorded_queries);
        let kill = Arc::clone(&backend.kill);
        let connection_tasks = Arc::new(Mutex::new(Vec::new()));
        let accept_loop = AcceptLoop {
            listener,
            backend,
            tls,
            accepted: Arc::clone(&connections),
            live: Arc::clone(&live_connections),
            tasks: Arc::clone(&connection_tasks),
        };
        let accept_task = tokio::spawn(accept_loop.run());

        Self {
            port,
            one_shot_replies,
            accept_task,
            connections,
            live_connections,
            connection_tasks,
            text_queries,
            recorded_queries,
            kill,
        }
    }

    pub fn reply_once_to_text(&self, step: MockQueryStep) {
        self.reply_once(MockQueryKind::Text, step);
    }

    pub fn reply_once_to_prepared(&self, step: MockQueryStep) {
        self.reply_once(MockQueryKind::Prepared, step);
    }

    fn reply_once(&self, kind: MockQueryKind, step: MockQueryStep) {
        self.one_shot_replies
            .lock()
            .expect("one-shot replies")
            .push(OneShotReply { kind, step });
    }

    pub fn prepared_executions(&self) -> Vec<PreparedExecution> {
        self.kill.executions.lock().expect("executions").clone()
    }

    pub fn active_streams(&self) -> HashMap<u64, String> {
        self.kill
            .active
            .lock()
            .expect("streams")
            .iter()
            .map(|(thread, stream)| (*thread, stream.sql.clone()))
            .collect()
    }

    pub fn kill_count(&self) -> usize {
        self.kill.received.load(Ordering::SeqCst)
    }

    pub fn killed_thread_ids(&self) -> Vec<u64> {
        self.kill
            .killed_thread_ids
            .lock()
            .expect("killed thread ids lock poisoned")
            .clone()
    }

    pub fn connection_count(&self) -> usize {
        self.connections.load(Ordering::SeqCst)
    }

    pub fn live_connection_count(&self) -> usize {
        self.live_connections.load(Ordering::SeqCst)
    }

    pub fn recorded_queries(&self) -> Vec<RecordedQuery> {
        self.recorded_queries
            .lock()
            .expect("recorded queries lock poisoned")
            .clone()
    }

    pub fn queries_on_connection(&self, connection_id: u32) -> Vec<RecordedQuery> {
        self.recorded_queries()
            .into_iter()
            .filter(|query| query.connection_id == connection_id)
            .collect()
    }

    pub fn connection_that_sent(&self, sql: &str) -> Option<u32> {
        let normalized = MockMySqlBackend::normalize_query(sql);
        self.recorded_queries()
            .into_iter()
            .find(|query| query.sql.eq_ignore_ascii_case(&normalized))
            .map(|query| query.connection_id)
    }

    pub fn drop_connection(&self, accept_order_index: usize) {
        self.connection_tasks
            .lock()
            .expect("connection tasks lock poisoned")
            .get(accept_order_index)
            .expect("connection index should exist")
            .abort();
    }

    pub fn text_queries(&self) -> Vec<String> {
        self.text_queries
            .lock()
            .expect("text queries lock poisoned")
            .clone()
    }
}

#[derive(PartialEq, Eq)]
enum StreamRowsEnd {
    Completed,
    Killed,
}

async fn write_stream_rows<W: AsyncWrite + Send + Unpin>(
    writer: &mut RowWriter<'_, W>,
    step: &MockStreamStep,
    stream: &ActiveStream,
) -> io::Result<StreamRowsEnd> {
    for index in 0..step.rows.count {
        let is_killed = step.stops_on_kill && stream.interrupted.load(Ordering::SeqCst);
        if is_killed {
            return Ok(StreamRowsEnd::Killed);
        }
        MockMySqlBackend::write_rows(writer, &[(step.rows.make_row)(index)]).await?;
        MockMySqlBackend::pause_after_throttled_row(step.throttle, index).await;
    }
    Ok(StreamRowsEnd::Completed)
}

struct AcceptLoop {
    listener: TcpListener,
    backend: MockMySqlBackend,
    tls: Option<Arc<ServerConfig>>,
    accepted: Arc<AtomicUsize>,
    live: Arc<AtomicUsize>,
    tasks: Arc<Mutex<Vec<tokio::task::JoinHandle<()>>>>,
}

struct LiveConnectionGuard {
    live: Arc<AtomicUsize>,
}

impl LiveConnectionGuard {
    fn open(live: &Arc<AtomicUsize>) -> Self {
        live.fetch_add(1, Ordering::SeqCst);
        Self {
            live: Arc::clone(live),
        }
    }
}

impl Drop for LiveConnectionGuard {
    fn drop(&mut self) {
        self.live.fetch_sub(1, Ordering::SeqCst);
    }
}

impl AcceptLoop {
    async fn run(self) {
        while let Ok((stream, _)) = self.listener.accept().await {
            let accepted_before = self.accepted.fetch_add(1, Ordering::SeqCst);
            let mut backend = self.backend.clone();
            backend.connection_id = FIRST_MOCK_CONNECTION_ID
                + u32::try_from(accepted_before).expect("connection count fits in u32");
            let live_guard = LiveConnectionGuard::open(&self.live);
            let task = tokio::spawn(serve_connection(
                backend,
                stream,
                ConnectionExtras {
                    tls: self.tls.clone(),
                    live_guard,
                },
            ));
            self.tasks
                .lock()
                .expect("connection tasks lock poisoned")
                .push(task);
        }
    }
}

struct ConnectionExtras {
    tls: Option<Arc<ServerConfig>>,
    live_guard: LiveConnectionGuard,
}

async fn serve_connection(backend: MockMySqlBackend, stream: TcpStream, extras: ConnectionExtras) {
    let ConnectionExtras { tls, live_guard } = extras;
    if let Err(error) = serve_mysql_protocol(backend, stream, tls).await {
        eprintln!("mock mysql server error: {error}");
    }
    drop(live_guard);
}

type PlainReader = FirstPacketReader<OwnedReadHalf>;
type PlainWriter = BufWriter<OwnedWriteHalf>;

async fn serve_mysql_protocol(
    mut backend: MockMySqlBackend,
    stream: TcpStream,
    tls: Option<Arc<ServerConfig>>,
) -> io::Result<()> {
    let (reader, writer) = stream.into_split();
    // opensrv only flushes at the end of a command, so zero capacity sends throttled rows one by one.
    let mut writer = BufWriter::with_capacity(0, writer);
    let (client_wants_tls, handshake) =
        AsyncMysqlIntermediary::<MockMySqlBackend, PlainReader, PlainWriter>::init_before_ssl(
            &mut backend,
            FirstPacketReader::new(reader),
            &mut writer,
            &tls,
        )
        .await?;
    let options = IntermediaryOptions::default();
    let tls_config = tls.filter(|_| client_wants_tls);
    let Some(tls_config) = tls_config else {
        let patched_writer = ColumnDefinitionPatch::new(writer, backend.packet_overrides.clone());
        return plain_run_with_options(backend, patched_writer, options, handshake).await;
    };
    secure_run_with_options(backend, writer, options, tls_config, handshake).await
}

impl Drop for MockMySqlServer {
    fn drop(&mut self) {
        self.accept_task.abort();
    }
}
