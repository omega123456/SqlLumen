use std::cmp::Ordering;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::grouping::GroupCounts;
use super::{
    Completeness, InspectError, InspectTarget, Inspection, OpenedEntry, StoredEntry, evidence_id,
    read_error, source_note,
};
use crate::ai::tool_results::ResultFormat;
use crate::ai::tool_results::preview::shortened_json;

pub const MAX_CONDITIONS: usize = 8;
pub const MAX_FIELDS: usize = 16;
pub const DEFAULT_MAX_OUTPUTS: usize = 20;
pub const MAX_OUTPUTS: usize = 100;
pub const MAX_POINTER_CHARS: usize = 200;
const HEADER_RESERVE_BYTES: usize = 160;
const RECORD_SEPARATOR: &str = "\n";
const ROOT_LABEL: &str = "(root)";
const SHORTENED_MARKER: &str = " (shortened)";
const NOT_JSON_MESSAGE: &str = "This result is not JSON; use result_search.";
const PATH_ONLY_FOR_JSON_MESSAGE: &str = "path applies only to a single JSON document. JSON lines are queried one line at a time, so leave path empty.";
const UNREADABLE_JSON_MESSAGE: &str =
    "The stored JSON could not be parsed. Report the missing evidence.";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConditionOp {
    Eq,
    Ne,
    Contains,
    Gt,
    Gte,
    Lt,
    Lte,
    Exists,
    Missing,
}

impl ConditionOp {
    fn takes_value(self) -> bool {
        !matches!(self, Self::Exists | Self::Missing)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Condition {
    pub field: String,
    pub op: ConditionOp,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
}

impl Condition {
    pub fn validate(&self) -> Result<(), String> {
        validate_pointer(&self.field)?;
        let value_is_scalar = self
            .value
            .as_ref()
            .is_some_and(|value| !value.is_array() && !value.is_object());
        let lacks_scalar_value = self.op.takes_value() && !value_is_scalar;
        if lacks_scalar_value {
            return Err(format!(
                "The condition on {} needs a string, number, boolean or null value.",
                self.field
            ));
        }
        let has_unused_value = !self.op.takes_value() && self.value.is_some();
        if has_unused_value {
            return Err("exists and missing conditions take no value.".to_string());
        }
        Ok(())
    }

    fn matches(&self, record: &Value) -> bool {
        let found = record.pointer(&self.field);
        let expected = self.value.as_ref().unwrap_or(&Value::Null);
        match self.op {
            ConditionOp::Exists => found.is_some(),
            ConditionOp::Missing => found.is_none(),
            ConditionOp::Eq => found.is_some_and(|actual| values_equal(actual, expected)),
            ConditionOp::Ne => !found.is_some_and(|actual| values_equal(actual, expected)),
            ConditionOp::Contains => found.is_some_and(|actual| contains_text(actual, expected)),
            ConditionOp::Gt => ordered(found, expected, Ordering::is_gt),
            ConditionOp::Gte => ordered(found, expected, Ordering::is_ge),
            ConditionOp::Lt => ordered(found, expected, Ordering::is_lt),
            ConditionOp::Lte => ordered(found, expected, Ordering::is_le),
        }
    }
}

pub fn validate_pointer(pointer: &str) -> Result<(), String> {
    let is_pointer = pointer.is_empty() || pointer.starts_with('/');
    if !is_pointer {
        return Err(format!(
            "{} is not a JSON pointer; write it like /items or /owner/name.",
            Value::from(pointer)
        ));
    }
    if pointer.chars().count() > MAX_POINTER_CHARS {
        return Err(format!(
            "JSON pointers must be at most {MAX_POINTER_CHARS} characters."
        ));
    }
    Ok(())
}

fn compare(actual: &Value, expected: &Value) -> Option<Ordering> {
    match (actual, expected) {
        (Value::Number(left), Value::Number(right)) => left.as_f64()?.partial_cmp(&right.as_f64()?),
        (Value::String(left), Value::String(right)) => Some(left.cmp(right)),
        _ => None,
    }
}

fn values_equal(actual: &Value, expected: &Value) -> bool {
    compare(actual, expected).map_or_else(|| actual == expected, Ordering::is_eq)
}

fn ordered(found: Option<&Value>, expected: &Value, accepts: fn(Ordering) -> bool) -> bool {
    found
        .and_then(|actual| compare(actual, expected))
        .is_some_and(accepts)
}

fn rendered_text(value: &Value) -> String {
    let Value::String(text) = value else {
        return value.to_string();
    };
    text.clone()
}

fn contains_text(actual: &Value, expected: &Value) -> bool {
    let haystack = rendered_text(actual).to_lowercase();
    haystack.contains(&rendered_text(expected).to_lowercase())
}

pub struct QueryPage {
    pub skip: usize,
    pub max_outputs: usize,
    pub count_only: bool,
}

pub struct RecordQuery<'a> {
    pub path: &'a str,
    pub conditions: &'a [Condition],
    pub fields: &'a [String],
    pub group_by: Option<&'a str>,
    pub page: QueryPage,
}

struct Record {
    location: String,
    value: Value,
}

type Records = Box<dyn Iterator<Item = Record>>;

fn record_source(opened: &OpenedEntry, path: &str) -> Result<Records, InspectError> {
    match opened.entry.format {
        ResultFormat::Json => json_records(&opened.path, path),
        ResultFormat::JsonLines => json_lines_records(&opened.path, path),
        ResultFormat::Text => Err(InspectError::InvalidRange(NOT_JSON_MESSAGE.to_string())),
    }
}

fn json_records(file_path: &Path, pointer: &str) -> Result<Records, InspectError> {
    let file = File::open(file_path).map_err(read_error)?;
    let mut document: Value = serde_json::from_reader(BufReader::new(file)).map_err(|error| {
        tracing::warn!(error = %error, "failed to parse a stored assistant JSON result");
        InspectError::InvalidRange(UNREADABLE_JSON_MESSAGE.to_string())
    })?;
    let Some(target) = document.pointer_mut(pointer) else {
        return Err(InspectError::InvalidRange(format!(
            "Nothing exists at path {}.",
            Value::from(pointer)
        )));
    };
    let records = target.take();
    let location = pointer.to_string();
    let Value::Array(items) = records else {
        return Ok(Box::new(std::iter::once(Record {
            location: display_location(location),
            value: records,
        })));
    };
    Ok(Box::new(items.into_iter().enumerate().map(
        move |(index, value)| Record {
            location: format!("{location}/{index}"),
            value,
        },
    )))
}

fn display_location(pointer: String) -> String {
    if pointer.is_empty() {
        return ROOT_LABEL.to_string();
    }
    pointer
}

fn json_lines_records(file_path: &Path, pointer: &str) -> Result<Records, InspectError> {
    if !pointer.is_empty() {
        return Err(InspectError::InvalidRange(
            PATH_ONLY_FOR_JSON_MESSAGE.to_string(),
        ));
    }
    let file = File::open(file_path).map_err(read_error)?;
    let records = BufReader::new(file)
        .lines()
        .map_while(Result::ok)
        .enumerate()
        .filter_map(|(index, line)| line_record(index, &line));
    Ok(Box::new(records))
}

fn line_record(index: usize, line: &str) -> Option<Record> {
    let value = serde_json::from_str(line.trim()).ok()?;
    Some(Record {
        location: format!("line {}", index + 1),
        value,
    })
}

fn project(record: Value, fields: &[String]) -> Value {
    if fields.is_empty() {
        return record;
    }
    let projected = fields
        .iter()
        .map(|field| {
            let found = record.pointer(field).cloned().unwrap_or(Value::Null);
            (field.clone(), found)
        })
        .collect();
    Value::Object(projected)
}

#[derive(Default)]
pub(super) struct MatchCounts {
    records: usize,
    matched: usize,
}

impl MatchCounts {
    pub(super) fn observe(&mut self, conditions: &[Condition], record: &Value) -> bool {
        self.records += 1;
        let matches = conditions.iter().all(|condition| condition.matches(record));
        if matches {
            self.matched += 1;
        }
        matches
    }

    pub(super) fn label(&self) -> String {
        format!("Records: {}; matched: {}", self.records, self.matched)
    }
}

pub(super) trait PageItem {
    fn line(&self) -> String;
    fn shortened_line(&self, room: usize) -> String;
}

struct ShownRecord<'a> {
    location: &'a str,
    projected: &'a Value,
}

impl PageItem for ShownRecord<'_> {
    fn line(&self) -> String {
        format!("{} {}", self.location, self.projected)
    }

    fn shortened_line(&self, room: usize) -> String {
        let label = format!("{}{SHORTENED_MARKER} ", self.location);
        let shortened = shortened_json(self.projected, room.saturating_sub(label.len()));
        format!("{label}{shortened}")
    }
}

pub(super) struct PageTotals<'a> {
    pub(super) entry: &'a StoredEntry,
    pub(super) counts_label: String,
    pub(super) total: usize,
}

pub(super) struct PageLines<'a> {
    page: &'a QueryPage,
    budget: usize,
    lines: Vec<String>,
    evidence: Vec<String>,
    full: bool,
    shortened: bool,
}

impl<'a> PageLines<'a> {
    pub(super) fn new(target: &InspectTarget<'_>, page: &'a QueryPage) -> Self {
        Self {
            page,
            budget: target.limit().saturating_sub(HEADER_RESERVE_BYTES),
            lines: Vec::new(),
            evidence: Vec::new(),
            full: false,
            shortened: false,
        }
    }

    fn accepts_more(&self) -> bool {
        let below_max = self.lines.len() < self.page.max_outputs;
        !self.full && !self.page.count_only && below_max
    }

    fn used_bytes(&self) -> usize {
        self.lines
            .iter()
            .map(|line| line.len() + RECORD_SEPARATOR.len())
            .sum()
    }

    pub(super) fn offer(&mut self, position: usize, item: &impl PageItem) {
        if !self.accepts_more() {
            return;
        }
        let room = self.budget.saturating_sub(self.used_bytes());
        let line = item.line();
        if line.len() <= room {
            self.push(position, line);
            return;
        }
        self.full = true;
        if !self.lines.is_empty() {
            return;
        }
        self.push(position, item.shortened_line(room));
        self.shortened = true;
    }

    fn push(&mut self, position: usize, line: String) {
        self.evidence.push(evidence_id(position, &line));
        self.lines.push(line);
    }

    fn has_more(&self, total: usize) -> bool {
        let shown_through = self.page.skip + self.lines.len();
        !self.page.count_only && total > shown_through
    }

    fn page_label(&self, total: usize) -> String {
        if self.page.count_only {
            return String::new();
        }
        let shown = self.lines.len();
        let label = format!("; shown: {shown}");
        if !self.has_more(total) {
            return label;
        }
        format!("{label}; next skip={}", self.page.skip + shown)
    }

    pub(super) fn inspection(self, totals: PageTotals<'_>) -> Inspection {
        let entry = totals.entry;
        let partial = self.has_more(totals.total) || self.shortened;
        let completeness = match partial {
            true => Completeness::Incomplete,
            false => entry.completeness,
        };
        let result_count = match self.page.count_only {
            true => totals.total,
            false => self.lines.len(),
        };
        let mut text = format!(
            "{}{}{}",
            totals.counts_label,
            self.page_label(totals.total),
            source_note(entry)
        );
        for line in &self.lines {
            text.push_str(RECORD_SEPARATOR);
            text.push_str(line);
        }
        Inspection {
            reference: entry.reference.clone(),
            text,
            result_count,
            evidence: self.evidence,
            completeness,
        }
    }
}

struct QueryResults<'a> {
    counts: MatchCounts,
    output: PageLines<'a>,
}

impl<'a> QueryResults<'a> {
    fn new(target: &InspectTarget<'_>, page: &'a QueryPage) -> Self {
        Self {
            counts: MatchCounts::default(),
            output: PageLines::new(target, page),
        }
    }

    fn consider(&mut self, request: &RecordQuery<'_>, record: Record) {
        let matches = self.counts.observe(request.conditions, &record.value);
        if !matches {
            return;
        }
        let before_page = self.counts.matched <= request.page.skip;
        let not_shown = before_page || !self.output.accepts_more();
        if not_shown {
            return;
        }
        let projected = project(record.value, request.fields);
        let shown = ShownRecord {
            location: &record.location,
            projected: &projected,
        };
        self.output.offer(self.counts.records - 1, &shown);
    }

    fn finish(self, entry: &StoredEntry) -> Inspection {
        let counts_label = self.counts.label();
        let total = self.counts.matched;
        self.output.inspection(PageTotals {
            entry,
            counts_label,
            total,
        })
    }
}

fn counted_groups<'a>(
    request: &'a RecordQuery<'a>,
    pointer: &'a str,
    records: Records,
) -> Result<GroupCounts<'a>, InspectError> {
    let mut groups = GroupCounts::new(pointer, &request.page);
    for record in records {
        groups.consider(request.conditions, &record.value)?;
    }
    Ok(groups)
}

pub fn query_records(
    target: &InspectTarget<'_>,
    request: &RecordQuery<'_>,
) -> Result<Inspection, InspectError> {
    let opened = target.open()?;
    let records = record_source(&opened, request.path)?;
    if let Some(pointer) = request.group_by {
        let groups = counted_groups(request, pointer, records)?;
        return target.bounded(groups.finish(target, &opened.entry));
    }
    let mut results = QueryResults::new(target, &request.page);
    for record in records {
        results.consider(request, record);
    }
    target.bounded(results.finish(&opened.entry))
}
