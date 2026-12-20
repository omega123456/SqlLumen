use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::pages::{self, ByteRange, LineRange};
use super::query::{
    Condition, DEFAULT_MAX_OUTPUTS, MAX_CONDITIONS, MAX_FIELDS, MAX_OUTPUTS, QueryPage,
    RecordQuery, query_records, validate_pointer,
};
use super::search::{
    SearchMode, SearchQuery, build_matcher, search_from, validate_query, validate_terms,
};
use super::{
    DEFAULT_MAX_MATCHES, InspectError, InspectTarget, Inspection, MAX_CONTEXT_LINES, MAX_MATCHES,
    RESULT_METADATA_TOOL, RESULT_QUERY_TOOL, RESULT_READ_BYTES_TOOL, RESULT_READ_CHUNK_TOOL,
    RESULT_READ_LINES_TOOL, RESULT_SEARCH_TOOL,
};
use crate::ai::tool_results::ResultReference;
use crate::ai::tools::contracts::{SearchMatching, SearchRequest, ValidatedInput};

const SCOPE_SEPARATOR: &str = ":";
const TERMS_SCOPE_PREFIX: &str = "all_terms=";
const TERMS_SCOPE_SEPARATOR: &str = ",";
const GROUPED_FIELDS_MESSAGE: &str = "group_by returns counts; leave fields empty.";

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ReferenceArguments {
    reference: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct SearchArguments {
    reference: String,
    query: String,
    #[serde(default)]
    mode: SearchMode,
    #[serde(default = "default_matches")]
    max_matches: usize,
    #[serde(default)]
    context_lines: usize,
    #[serde(default)]
    start_byte: usize,
    #[serde(default)]
    all_terms: Vec<String>,
    #[serde(default)]
    count_only: bool,
}

fn default_matches() -> usize {
    DEFAULT_MAX_MATCHES
}

impl SearchArguments {
    fn scope(&self, reference: &ResultReference) -> String {
        let position = format!("{}{SCOPE_SEPARATOR}{}", reference.as_str(), self.start_byte);
        if self.all_terms.is_empty() {
            return position;
        }
        let terms = self.all_terms.join(TERMS_SCOPE_SEPARATOR);
        format!("{position}{SCOPE_SEPARATOR}{TERMS_SCOPE_PREFIX}{terms}")
    }

    fn matching(&self) -> SearchMatching {
        match self.mode {
            SearchMode::Literal => SearchMatching::Substring,
            SearchMode::Regex => SearchMatching::Pattern,
        }
    }

    fn query(&self) -> SearchQuery<'_> {
        SearchQuery {
            query: &self.query,
            mode: self.mode,
            max_matches: self.max_matches,
            context_lines: self.context_lines,
            all_terms: &self.all_terms,
            count_only: self.count_only,
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct LineArguments {
    reference: String,
    ranges: Vec<LineRange>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ByteArguments {
    reference: String,
    ranges: Vec<ByteRange>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ChunkArguments {
    reference: String,
    chunk: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct QueryArguments {
    reference: String,
    #[serde(default)]
    path: String,
    #[serde(default, rename = "where")]
    conditions: Vec<Condition>,
    #[serde(default)]
    fields: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    group_by: Option<String>,
    #[serde(default)]
    skip: usize,
    #[serde(default = "default_outputs")]
    max_outputs: usize,
    #[serde(default)]
    count_only: bool,
}

fn default_outputs() -> usize {
    DEFAULT_MAX_OUTPUTS
}

impl QueryArguments {
    fn validate(&self) -> Result<(), String> {
        validate_pointer(&self.path)?;
        let too_many_conditions = self.conditions.len() > MAX_CONDITIONS;
        if too_many_conditions {
            return Err(format!("Give at most {MAX_CONDITIONS} where conditions."));
        }
        let too_many_fields = self.fields.len() > MAX_FIELDS;
        if too_many_fields {
            return Err(format!("Give at most {MAX_FIELDS} fields."));
        }
        self.conditions.iter().try_for_each(Condition::validate)?;
        self.fields
            .iter()
            .try_for_each(|field| validate_pointer(field))?;
        self.validate_grouping()
    }

    fn validate_grouping(&self) -> Result<(), String> {
        let Some(pointer) = &self.group_by else {
            return Ok(());
        };
        validate_pointer(pointer)?;
        if !self.fields.is_empty() {
            return Err(GROUPED_FIELDS_MESSAGE.to_string());
        }
        Ok(())
    }

    fn query(&self) -> RecordQuery<'_> {
        RecordQuery {
            path: &self.path,
            conditions: &self.conditions,
            fields: &self.fields,
            group_by: self.group_by.as_deref(),
            page: QueryPage {
                skip: self.skip,
                max_outputs: self.max_outputs,
                count_only: self.count_only,
            },
        }
    }
}

#[derive(Serialize)]
#[serde(untagged)]
pub(super) enum InspectRequest {
    Metadata(ReferenceArguments),
    Search(SearchArguments),
    Lines(LineArguments),
    Bytes(ByteArguments),
    Chunk(ChunkArguments),
    Query(QueryArguments),
}

impl InspectRequest {
    pub(super) fn reference(&self) -> Result<ResultReference, String> {
        let token = match self {
            Self::Metadata(arguments) => &arguments.reference,
            Self::Search(arguments) => &arguments.reference,
            Self::Lines(arguments) => &arguments.reference,
            Self::Bytes(arguments) => &arguments.reference,
            Self::Chunk(arguments) => &arguments.reference,
            Self::Query(arguments) => &arguments.reference,
        };
        ResultReference::parse(token)
            .ok_or_else(|| "The reference must be a res_… token from this chat.".to_string())
    }

    pub(super) fn canonical(&self) -> Result<ValidatedInput, String> {
        let reference = self.reference()?;
        let mut canonical = json!(self);
        canonical["reference"] = json!(reference.as_str());
        let input = ValidatedInput::new(canonical).with_target(reference.as_str());
        let Self::Search(arguments) = self else {
            return Ok(input);
        };
        Ok(input.with_search(SearchRequest {
            scope: arguments.scope(&reference),
            query: arguments.query.clone(),
            matching: arguments.matching(),
        }))
    }

    pub(super) fn run(&self, target: &InspectTarget<'_>) -> Result<Inspection, InspectError> {
        match self {
            Self::Metadata(_) => pages::metadata_inspection(target),
            Self::Search(arguments) => {
                search_from(target, &arguments.query(), arguments.start_byte)
            }
            Self::Lines(arguments) => pages::read_lines(target, &arguments.ranges),
            Self::Bytes(arguments) => pages::read_bytes(target, &arguments.ranges),
            Self::Chunk(arguments) => pages::read_chunk(target, arguments.chunk),
            Self::Query(arguments) => query_records(target, &arguments.query()),
        }
    }
}

fn decode<Arguments: serde::de::DeserializeOwned>(arguments: &Value) -> Result<Arguments, String> {
    serde_json::from_value(arguments.clone()).map_err(|error| format!("Invalid arguments: {error}"))
}

fn parse_search(arguments: &Value) -> Result<InspectRequest, String> {
    let mut decoded: SearchArguments = decode(arguments)?;
    decoded.query = decoded.query.trim().to_string();
    validate_query(&decoded.query)?;
    build_matcher(&decoded.query, decoded.mode)?;
    decoded.all_terms = trimmed_terms(&decoded.all_terms);
    validate_terms(&decoded.all_terms)?;
    decoded.max_matches = decoded.max_matches.clamp(1, MAX_MATCHES);
    decoded.context_lines = decoded.context_lines.min(MAX_CONTEXT_LINES);
    Ok(InspectRequest::Search(decoded))
}

fn trimmed_terms(terms: &[String]) -> Vec<String> {
    terms.iter().map(|term| term.trim().to_string()).collect()
}

fn parse_query(arguments: &Value) -> Result<InspectRequest, String> {
    let mut decoded: QueryArguments = decode(arguments)?;
    decoded.validate()?;
    decoded.max_outputs = decoded.max_outputs.clamp(1, MAX_OUTPUTS);
    Ok(InspectRequest::Query(decoded))
}

type RequestParser = fn(&Value) -> Result<InspectRequest, String>;
const REQUEST_PARSERS: [(&str, RequestParser); 6] = [
    (RESULT_METADATA_TOOL, |input| {
        decode(input).map(InspectRequest::Metadata)
    }),
    (RESULT_SEARCH_TOOL, parse_search),
    (RESULT_READ_LINES_TOOL, |input| {
        decode(input).map(InspectRequest::Lines)
    }),
    (RESULT_READ_BYTES_TOOL, |input| {
        decode(input).map(InspectRequest::Bytes)
    }),
    (RESULT_READ_CHUNK_TOOL, |input| {
        decode(input).map(InspectRequest::Chunk)
    }),
    (RESULT_QUERY_TOOL, parse_query),
];

pub(super) fn parse_request(tool: &str, arguments: &Value) -> Result<InspectRequest, String> {
    let parser = REQUEST_PARSERS
        .iter()
        .find(|(name, _)| *name == tool)
        .map(|(_, parser)| *parser)
        .ok_or_else(|| format!("Unknown result tool {tool}"))?;
    parser(arguments)
}
