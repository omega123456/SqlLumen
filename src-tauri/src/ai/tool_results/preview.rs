use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::Path;

use serde::Serialize;
use serde::de::IgnoredAny;
use serde_json::{Map, Value, json};

use super::inspect::{ByteRange, ByteWindow, read_byte_window};
use super::{PREVIEW_LIMIT_BYTES, SHAPE_PARSE_LIMIT_BYTES, longest_utf8_prefix};

const SHAPE_DEPTH: usize = 2;
const TEXT_HEAD_BYTES: usize = 640;
const TEXT_TAIL_BYTES: u64 = 320;
const RECORD_PREVIEW_BYTES: usize = 360;
const SCALAR_PREVIEW_BYTES: usize = 48;
const KEYS_PREVIEW_BYTES: usize = 320;
const SHORTENED_STRING_CHARS: usize = 64;
const SHORTENED_ARRAY_ITEMS: usize = 3;
const MINIMUM_JSON_LINES: usize = 2;
const OMITTED_KEYS_RESERVE_BYTES: usize = 32;
const ELLIPSIS: &str = "…";
const KEY_SEPARATOR: &str = ", ";
const ROOT_LABEL: &str = "(root)";
const JSON_HEADING: &str = "JSON document. Shape:\n";
const NO_RECORDS_HINT: &str = "Use result_query with a path to read values by JSON pointer.\n";
const JSON_LINES_HINT: &str = "Use result_query to filter these records.\n";
const QUERY_EXAMPLES_HEADING: &str = "result_query examples (also pass the reference):\n";
const NO_PATH: &str = "";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ResultFormat {
    Json,
    JsonLines,
    Text,
}

pub struct RetainedText<'a> {
    pub path: &'a Path,
    pub retained_bytes: u64,
    pub line_count: u64,
    pub truncated: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DescribedText {
    pub format: ResultFormat,
    pub preview: String,
}

pub fn describe(text: &RetainedText<'_>) -> DescribedText {
    let format = detect_format(text);
    DescribedText {
        format,
        preview: build_preview(text, format),
    }
}

pub fn detect_format(text: &RetainedText<'_>) -> ResultFormat {
    if is_one_json_value(text.path) {
        return ResultFormat::Json;
    }
    if is_json_lines(text) {
        return ResultFormat::JsonLines;
    }
    ResultFormat::Text
}

pub fn build_preview(text: &RetainedText<'_>, format: ResultFormat) -> String {
    let whole_text_fits =
        usize::try_from(text.retained_bytes).is_ok_and(|bytes| bytes <= PREVIEW_LIMIT_BYTES);
    if whole_text_fits {
        return read_whole(text.path);
    }
    let preview = match format {
        ResultFormat::Json => json_preview(text),
        ResultFormat::JsonLines => json_lines_preview(text),
        ResultFormat::Text => text_preview(text),
    };
    longest_utf8_prefix(&preview, PREVIEW_LIMIT_BYTES).to_string()
}

pub fn shortened_json(value: &Value, max_bytes: usize) -> String {
    let full = value.to_string();
    if full.len() <= max_bytes {
        return full;
    }
    let condensed = condensed(value).to_string();
    if condensed.len() <= max_bytes {
        return condensed;
    }
    let room = max_bytes.saturating_sub(ELLIPSIS.len());
    format!("{}{ELLIPSIS}", longest_utf8_prefix(&condensed, room))
}

fn condensed(value: &Value) -> Value {
    match value {
        Value::String(text) => Value::from(shortened_text(text)),
        Value::Array(items) => condensed_array(items),
        Value::Object(members) => Value::Object(
            members
                .iter()
                .map(|(key, member)| (key.clone(), condensed(member)))
                .collect(),
        ),
        scalar => scalar.clone(),
    }
}

fn shortened_text(text: &str) -> String {
    if text.chars().count() <= SHORTENED_STRING_CHARS {
        return text.to_string();
    }
    let kept: String = text.chars().take(SHORTENED_STRING_CHARS).collect();
    format!("{kept}{ELLIPSIS}")
}

fn condensed_array(items: &[Value]) -> Value {
    let mut kept: Vec<Value> = items
        .iter()
        .take(SHORTENED_ARRAY_ITEMS)
        .map(condensed)
        .collect();
    let omitted = items.len().saturating_sub(SHORTENED_ARRAY_ITEMS);
    if omitted > 0 {
        kept.push(Value::from(format!("{ELLIPSIS} {omitted} more")));
    }
    Value::Array(kept)
}

fn open_retained(path: &Path) -> Option<File> {
    File::open(path)
        .inspect_err(|error| {
            tracing::warn!(error = %error.kind(), "failed to open a stored assistant result for its preview");
        })
        .ok()
}

fn read_whole(path: &Path) -> String {
    fs::read_to_string(path)
        .inspect_err(|error| {
            tracing::warn!(error = %error.kind(), "failed to read a stored assistant result for its preview");
        })
        .unwrap_or_default()
}

fn is_one_json_value(path: &Path) -> bool {
    let Some(file) = open_retained(path) else {
        return false;
    };
    serde_json::from_reader::<_, IgnoredAny>(BufReader::new(file)).is_ok()
}

#[derive(Default)]
struct LineScan {
    records: usize,
    broken_lines: usize,
    last_line_broken: bool,
}

impl LineScan {
    fn record(mut self, line: String) -> Self {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return self;
        }
        let parsed = is_json_record(trimmed);
        self.records += usize::from(parsed);
        self.broken_lines += usize::from(!parsed);
        self.last_line_broken = !parsed;
        self
    }

    fn is_json_lines(&self, truncated: bool) -> bool {
        let only_the_cut_last_line_is_broken =
            truncated && self.broken_lines == 1 && self.last_line_broken;
        let lines_parse = self.broken_lines == 0 || only_the_cut_last_line_is_broken;
        let enough_records = self.records >= MINIMUM_JSON_LINES;
        enough_records && lines_parse
    }
}

fn is_json_record(line: &str) -> bool {
    let opens_container = line.starts_with('{') || line.starts_with('[');
    opens_container && serde_json::from_str::<IgnoredAny>(line).is_ok()
}

fn is_json_lines(text: &RetainedText<'_>) -> bool {
    let Some(file) = open_retained(text.path) else {
        return false;
    };
    let scan = BufReader::new(file)
        .lines()
        .map_while(Result::ok)
        .fold(LineScan::default(), LineScan::record);
    scan.is_json_lines(text.truncated)
}

fn json_preview(text: &RetainedText<'_>) -> String {
    let too_large_to_parse = text.retained_bytes > SHAPE_PARSE_LIMIT_BYTES;
    if too_large_to_parse {
        return text_preview(text);
    }
    let Some(file) = open_retained(text.path) else {
        return String::new();
    };
    let Ok(document) = serde_json::from_reader::<_, Value>(BufReader::new(file)) else {
        return text_preview(text);
    };
    let mut collector = ShapeCollector::default();
    collector.visit(ShapeNode {
        value: &document,
        pointer: String::new(),
        depth: 0,
    });
    collector.render()
}

struct ShapeNode<'a> {
    value: &'a Value,
    pointer: String,
    depth: usize,
}

struct ShapeEntry {
    pointer: String,
    description: String,
}

impl ShapeEntry {
    fn line(&self) -> String {
        format!("{}: {}\n", display_pointer(&self.pointer), self.description)
    }
}

struct RecordArray<'a> {
    pointer: String,
    items: &'a [Value],
}

#[derive(Default)]
struct ShapeCollector<'a> {
    entries: Vec<ShapeEntry>,
    records: Option<RecordArray<'a>>,
}

impl<'a> ShapeCollector<'a> {
    fn visit(&mut self, node: ShapeNode<'a>) {
        self.consider_records(&node);
        self.entries.push(ShapeEntry {
            pointer: node.pointer.clone(),
            description: describe_value(node.value),
        });
        let Value::Object(members) = node.value else {
            return;
        };
        if node.depth >= SHAPE_DEPTH {
            return;
        }
        for (key, member) in members {
            self.visit(ShapeNode {
                value: member,
                pointer: child_pointer(&node.pointer, key),
                depth: node.depth + 1,
            });
        }
    }

    fn consider_records(&mut self, node: &ShapeNode<'a>) {
        let Value::Array(items) = node.value else {
            return;
        };
        if items.is_empty() {
            return;
        }
        let longer_than_current = self
            .records
            .as_ref()
            .is_none_or(|current| items.len() > current.items.len());
        if longer_than_current {
            self.records = Some(RecordArray {
                pointer: node.pointer.clone(),
                items,
            });
        }
    }

    fn render(&self) -> String {
        let closing = self.closing_lines();
        let room = PREVIEW_LIMIT_BYTES.saturating_sub(closing.len());
        format!("{}{closing}", self.listing(room))
    }

    fn listing(&self, room: usize) -> String {
        let lines: Vec<String> = self.entries.iter().map(ShapeEntry::line).collect();
        let mut used_bytes = JSON_HEADING.len() + OMITTED_KEYS_RESERVE_BYTES;
        let shown = lines
            .iter()
            .take_while(|line| {
                used_bytes += line.len();
                used_bytes <= room
            })
            .count();
        let mut listing = format!("{JSON_HEADING}{}", lines[..shown].concat());
        let omitted = lines.len() - shown;
        if omitted > 0 {
            listing.push_str(&format!("{ELLIPSIS} {omitted} more keys\n"));
        }
        listing
    }

    fn closing_lines(&self) -> String {
        let Some(records) = &self.records else {
            return NO_RECORDS_HINT.to_string();
        };
        let first = records
            .items
            .first()
            .map(|item| {
                format!(
                    "First record {}/0: {}\n",
                    records.pointer,
                    shortened_json(item, RECORD_PREVIEW_BYTES)
                )
            })
            .unwrap_or_default();
        let examples = records
            .items
            .first()
            .map(|item| query_examples(&records.pointer, item))
            .unwrap_or_default();
        format!(
            "{first}Use result_query with path {} to filter these {} records.\n{examples}",
            Value::from(records.pointer.as_str()),
            records.items.len()
        )
    }
}

fn is_short_text(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|text| text.len() <= SCALAR_PREVIEW_BYTES)
}

fn is_number_or_flag(value: &Value) -> bool {
    value.is_number() || value.is_boolean()
}

fn example_member(members: &Map<String, Value>) -> Option<(&String, &Value)> {
    members
        .iter()
        .find(|(_, value)| is_short_text(value))
        .or_else(|| members.iter().find(|(_, value)| is_number_or_flag(value)))
}

struct ExampleQuery<'a> {
    path: &'a str,
    parameter: &'static str,
    value: Value,
}

fn example_arguments(example: ExampleQuery<'_>) -> Value {
    let mut arguments = Map::new();
    if !example.path.is_empty() {
        arguments.insert("path".to_string(), Value::from(example.path));
    }
    arguments.insert(example.parameter.to_string(), example.value);
    Value::Object(arguments)
}

fn query_examples(path: &str, record: &Value) -> String {
    let Some(members) = record.as_object() else {
        return String::new();
    };
    let Some((key, value)) = example_member(members) else {
        return String::new();
    };
    let field = child_pointer(NO_PATH, key);
    let grouping = example_arguments(ExampleQuery {
        path,
        parameter: "group_by",
        value: Value::from(field.as_str()),
    });
    let filter = example_arguments(ExampleQuery {
        path,
        parameter: "where",
        value: json!([{"field": field, "op": "eq", "value": value}]),
    });
    format!(
        "{QUERY_EXAMPLES_HEADING}{grouping} counts records per {key}\n{filter} keeps matching records\n"
    )
}

fn child_pointer(parent: &str, key: &str) -> String {
    let escaped = key.replace('~', "~0").replace('/', "~1");
    format!("{parent}/{escaped}")
}

fn display_pointer(pointer: &str) -> &str {
    if pointer.is_empty() {
        return ROOT_LABEL;
    }
    pointer
}

fn describe_value(value: &Value) -> String {
    match value {
        Value::Object(members) => format!("object with {} keys", members.len()),
        Value::Array(items) => describe_array(items),
        scalar => shortened_json(scalar, SCALAR_PREVIEW_BYTES),
    }
}

fn describe_array(items: &[Value]) -> String {
    let Some(first) = items.first() else {
        return "empty array".to_string();
    };
    format!(
        "array of {} (first is {})",
        items.len(),
        json_type_name(first)
    )
}

fn json_type_name(value: &Value) -> &'static str {
    match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "number",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

fn json_lines_preview(text: &RetainedText<'_>) -> String {
    let Some(first) = first_json_record(text.path) else {
        return text_preview(text);
    };
    let heading = format!(
        "JSON lines: {} lines, one record per line.\nKeys of the first record: {}\n",
        text.line_count,
        record_keys(&first)
    );
    let examples = query_examples(NO_PATH, &first);
    let closing_bytes = JSON_LINES_HINT.len() + examples.len();
    let room = PREVIEW_LIMIT_BYTES.saturating_sub(heading.len() + closing_bytes);
    let record_room = room.saturating_sub("First record: \n".len());
    format!(
        "{heading}First record: {}\n{JSON_LINES_HINT}{examples}",
        shortened_json(&first, record_room)
    )
}

fn first_json_record(path: &Path) -> Option<Value> {
    let file = open_retained(path)?;
    let first_line = BufReader::new(file)
        .lines()
        .map_while(Result::ok)
        .find(|line| !line.trim().is_empty())?;
    serde_json::from_str(&first_line).ok()
}

fn record_keys(record: &Value) -> String {
    let Value::Object(members) = record else {
        return json_type_name(record).to_string();
    };
    let joined = members
        .keys()
        .map(String::as_str)
        .collect::<Vec<&str>>()
        .join(KEY_SEPARATOR);
    longest_utf8_prefix(&joined, KEYS_PREVIEW_BYTES).to_string()
}

fn text_preview(text: &RetainedText<'_>) -> String {
    let head = read_window(
        text.path,
        ByteRange {
            start_byte: 0,
            end_byte: u64::try_from(TEXT_HEAD_BYTES).unwrap_or_default(),
        },
    );
    let tail = read_window(
        text.path,
        ByteRange {
            start_byte: text.retained_bytes.saturating_sub(TEXT_TAIL_BYTES),
            end_byte: text.retained_bytes,
        },
    );
    let head_lines = whole_leading_lines(&head.text);
    let tail_lines = whole_trailing_lines(&tail);
    let head_end = u64::try_from(head_lines.len()).unwrap_or_default();
    let omitted_bytes = tail_lines.start_byte.saturating_sub(head_end);
    format!(
        "{head_lines}\n{ELLIPSIS} {omitted_bytes} bytes omitted; line count {} {ELLIPSIS}\n{}",
        text.line_count, tail_lines.text
    )
}

fn read_window(path: &Path, range: ByteRange) -> ByteWindow {
    let length = usize::try_from(range.end_byte - range.start_byte).unwrap_or_default();
    read_byte_window(path, range, length).unwrap_or(ByteWindow {
        text: String::new(),
        start_byte: range.start_byte,
        end_byte: range.start_byte,
    })
}

fn whole_leading_lines(head: &str) -> &str {
    let Some(last_newline) = head.rfind('\n') else {
        return head;
    };
    &head[..last_newline]
}

struct TrailingLines<'a> {
    text: &'a str,
    start_byte: u64,
}

fn whole_trailing_lines(tail: &ByteWindow) -> TrailingLines<'_> {
    let whole = TrailingLines {
        text: &tail.text,
        start_byte: tail.start_byte,
    };
    let Some(first_newline) = tail.text.find('\n') else {
        return whole;
    };
    let after_newline = first_newline + 1;
    if after_newline >= tail.text.len() {
        return whole;
    }
    TrailingLines {
        text: &tail.text[after_newline..],
        start_byte: tail.start_byte + u64::try_from(after_newline).unwrap_or_default(),
    }
}
