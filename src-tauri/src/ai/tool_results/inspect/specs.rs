use serde_json::{Value, json};

use super::pages::MAX_RANGES;
use super::query::{MAX_CONDITIONS, MAX_FIELDS, MAX_OUTPUTS, MAX_POINTER_CHARS};
use super::search::MAX_ALL_TERMS;
use super::{
    DEFAULT_MAX_MATCHES, MAX_CONTEXT_LINES, MAX_MATCHES, MAX_QUERY_CHARS, RESULT_METADATA_TOOL,
    RESULT_QUERY_TOOL, RESULT_READ_BYTES_TOOL, RESULT_READ_CHUNK_TOOL, RESULT_READ_LINES_TOOL,
    RESULT_SEARCH_TOOL,
};
use crate::ai::provider::ToolDefinition;
use crate::ai::tools::contracts::{ToolKind, ToolSpec};

const CONDITION_OPS: [&str; 9] = [
    "eq", "ne", "contains", "gt", "gte", "lt", "lte", "exists", "missing",
];

fn reference_property() -> Value {
    json!({ "type": "string", "description": "A res_… reference returned earlier in this chat." })
}

fn pointer_property(description: &str) -> Value {
    json!({ "type": "string", "maxLength": MAX_POINTER_CHARS, "description": description })
}

fn object_schema(properties: Value, required: &[&str]) -> Value {
    json!({"type": "object", "properties": properties, "required": required, "additionalProperties": false})
}

fn ranges_property(item: Value) -> Value {
    json!({ "type": "array", "minItems": 1, "maxItems": MAX_RANGES, "items": item })
}

fn metadata_definition() -> ToolDefinition {
    ToolDefinition {
        name: RESULT_METADATA_TOOL.to_string(),
        description: "Check a stored reference's format, retained size, completeness, line and chunk totals. Use these bounds for a range read.".to_string(),
        parameters: object_schema(json!({"reference": reference_property()}), &["reference"]),
    }
}

fn search_definition() -> ToolDefinition {
    ToolDefinition {
        name: RESULT_SEARCH_TOOL.to_string(),
        description: r#"Find text anywhere in a stored res_… result, ignoring case. Use it for logs, documents and other text, or to locate a value; for counting or filtering JSON records use result_query. Exact text: {"reference":"res_…","query":"timeout"}. Pattern: {"reference":"res_…","query":"^ERROR [0-9]+","mode":"regex"}. all_terms keeps lines that have every term; count_only returns only the total. Up to 50 excerpts or 8 KiB; continue at the returned start_byte."#.to_string(),
        parameters: object_schema(json!({
            "reference": reference_property(),
            "query": {"type":"string", "minLength":1, "maxLength":MAX_QUERY_CHARS, "description":"Text, or a regex in regex mode. Outer spaces are trimmed."},
            "mode": {"type":"string", "enum":["literal", "regex"]},
            "all_terms": {"type":"array", "maxItems":MAX_ALL_TERMS, "items":{"type":"string", "minLength":1}},
            "count_only": {"type":"boolean"},
            "max_matches": {"type":"integer", "minimum":1, "maximum":MAX_MATCHES, "default":DEFAULT_MAX_MATCHES},
            "context_lines": {"type":"integer", "minimum":0, "maximum":MAX_CONTEXT_LINES, "description":"Nearby lines on each side, as space permits."},
            "start_byte": {"type":"integer", "minimum":0, "description":"First eligible match offset, starting at 0."}
        }), &["reference", "query"]),
    }
}

fn read_lines_definition() -> ToolDefinition {
    let line_range = object_schema(
        json!({"start_line": {"type":"integer", "minimum":1}, "end_line": {"type":"integer", "minimum":1}}),
        &["start_line", "end_line"],
    );
    ToolDefinition {
        name: RESULT_READ_LINES_TOOL.to_string(),
        description: r#"Only to view raw text that result_query and result_search cannot answer. Reads inclusive line ranges, numbered from 1, from a stored res_… result: {"reference":"res_…","ranges":[{"start_line":1,"end_line":40}]}. Up to 8 ranges share 8 KiB. A JSON result is often one long line, so query it instead. Finish a partial line with result_read_bytes."#.to_string(),
        parameters: object_schema(
            json!({"reference": reference_property(), "ranges": ranges_property(line_range)}),
            &["reference", "ranges"],
        ),
    }
}

fn read_bytes_definition() -> ToolDefinition {
    let byte_range = object_schema(
        json!({"start_byte": {"type":"integer", "minimum":0}, "end_byte": {"type":"integer", "minimum":1}}),
        &["start_byte", "end_byte"],
    );
    ToolDefinition {
        name: RESULT_READ_BYTES_TOOL.to_string(),
        description: r#"Only to view raw text that result_query and result_search cannot answer. Reads byte ranges of a stored res_… result as whole UTF-8 characters; offsets are zero-based, end exclusive: {"reference":"res_…","ranges":[{"start_byte":0,"end_byte":4000}]}. Up to 8 ranges share 8 KiB. Continue at the returned start_byte."#.to_string(),
        parameters: object_schema(
            json!({"reference": reference_property(), "ranges": ranges_property(byte_range)}),
            &["reference", "ranges"],
        ),
    }
}

fn read_chunk_definition() -> ToolDefinition {
    ToolDefinition {
        name: RESULT_READ_CHUNK_TOOL.to_string(),
        description: r#"Only to view raw text that result_query and result_search cannot answer. Reads a stored res_… result by chunk number starting at 0, at most 8 KiB: {"reference":"res_…","chunk":0}. Finish any partial chunk with result_read_bytes before the next chunk."#.to_string(),
        parameters: object_schema(json!({
            "reference": reference_property(), "chunk": {"type":"integer", "minimum":0}
        }), &["reference", "chunk"]),
    }
}

fn query_definition() -> ToolDefinition {
    let condition = object_schema(
        json!({
            "field": pointer_property("Pointer in the record, like /status."),
            "op": {"type":"string", "enum":CONDITION_OPS, "description":"eq, ne: numbers by value, text exactly. contains: text in any case. gt, gte, lt, lte: numbers or text. exists, missing: no value."},
            "value": {"type":["string", "number", "boolean", "null"]}
        }),
        &["field", "op"],
    );
    ToolDefinition {
        name: RESULT_QUERY_TOOL.to_string(),
        description: r#"First choice for a stored JSON or JSON lines res_… result: count, group or filter its records without reading raw text. Copy path from the preview line "Use result_query with path …". A field is a pointer to a key in one record: /status. Count per value: {"reference":"res_…","path":"/rows","group_by":"/status"}. Filter: {"reference":"res_…","path":"/rows","where":[{"field":"/status","op":"eq","value":"paid"}],"fields":["/id","/total"]}. Only the total: add "count_only":true. All where conditions must match. Up to max_outputs or 8 KiB; continue at the returned next skip. It sees only stored records: if moreRows is true, use read_data with groupBy and a count for whole-table totals."#.to_string(),
        parameters: object_schema(json!({
            "reference": reference_property(),
            "path": pointer_property("Pointer to the records array, copied from the preview, like /rows. Empty is the root; always empty for JSON lines."),
            "where": {"type":"array", "maxItems":MAX_CONDITIONS, "items":condition},
            "fields": {"type":"array", "maxItems":MAX_FIELDS, "items":{"type":"string"}, "description":"Return only these pointers from each record, like [\"/id\", \"/status\"]."},
            "group_by": pointer_property("Count matching records per value of this pointer, most common first."),
            "skip": {"type":"integer", "minimum":0},
            "max_outputs": {"type":"integer", "minimum":1, "maximum":MAX_OUTPUTS},
            "count_only": {"type":"boolean"}
        }), &["reference"]),
    }
}

pub fn inspection_tool_specs() -> Vec<ToolSpec> {
    let definitions = [
        metadata_definition(),
        search_definition(),
        read_lines_definition(),
        read_bytes_definition(),
        read_chunk_definition(),
        query_definition(),
    ];
    definitions
        .into_iter()
        .map(|definition| ToolSpec {
            definition,
            kind: ToolKind::ResultInspection,
        })
        .collect()
}
