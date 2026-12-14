use super::{DETAILS, DIRECT, MEMORY, SEMANTIC, read_request};
use crate::ai::harness::hooks::MAX_SEARCH_QUERY_CHARS;
use crate::ai::tools::contracts::{SearchMatching, SearchRequest, ValidatedInput};
use serde_json::{Value, json};

const IDENTIFIER_LIMIT: usize = 64;
const CURSOR_LIMIT: usize = 128;

pub(super) fn schema(tool: &str) -> Value {
    let mut properties = json!({});
    if tool != DETAILS {
        properties["query"] =
            json!({"type":"string","minLength":1,"maxLength":MAX_SEARCH_QUERY_CHARS});
    }
    if matches!(tool, DIRECT | DETAILS) {
        let identifier = json!({"type":"string","minLength":1,"maxLength":IDENTIFIER_LIMIT,"description":"Exact visible name"});
        properties["database"] = identifier.clone();
        properties["table"] = identifier;
        properties["column"] = json!({"type":"string","minLength":1,"maxLength":IDENTIFIER_LIMIT,"description":"Literal column name substring"});
    }
    let mut schema = json!({"type":"object","additionalProperties":false,"properties":properties});
    if tool == MEMORY {
        schema["required"] = json!(["query"]);
        return schema;
    }
    schema["properties"]["cursor"] = json!({"type":"string","maxLength":CURSOR_LIMIT,"description":"Copy the next cursor alone"});
    let required = match tool {
        DETAILS => json!(["database", "table"]),
        _ => json!(["query"]),
    };
    schema["oneOf"] = json!([{"required":required,"not":{"required":["cursor"]}},{"required":["cursor"],"maxProperties":1}]);
    schema
}

fn field(value: &Value, limit: usize) -> Result<&str, String> {
    let text = value.as_str().ok_or("Use text values only.")?;
    let invalid = text.trim().is_empty() || text.chars().count() > limit;
    if invalid {
        return Err(format!("Use 1 to {limit} characters."));
    }
    Ok(text)
}

fn validate_filter(tool: &str, key: &str, value: &Value) -> Result<(), String> {
    if key == "query" && tool != DETAILS {
        return field(value, MAX_SEARCH_QUERY_CHARS).map(drop);
    }
    if !matches!(tool, DIRECT | DETAILS) {
        return Err("Use query alone.".into());
    }
    let text = field(value, IDENTIFIER_LIMIT)?;
    match key {
        "database" | "table" => read_request::identifier(text).map(drop),
        "column" => Ok(()),
        _ => Err("Remove the unknown filter.".into()),
    }
}

pub(super) fn table(arguments: &Value) -> Result<read_request::Table, String> {
    Ok(read_request::Table {
        database: arguments["database"]
            .as_str()
            .ok_or("Supply database.")?
            .into(),
        table: arguments["table"].as_str().ok_or("Supply table.")?.into(),
    })
}

pub(super) fn validate(tool: &str, input: ValidatedInput) -> Result<ValidatedInput, String> {
    let arguments = input.canonical.as_object().ok_or("Use an object.")?;
    if let Some(cursor) = arguments.get("cursor") {
        let mixed = arguments.len() != 1 || tool == MEMORY;
        if mixed {
            return Err("Send cursor alone for a discovery page.".into());
        }
        field(cursor, CURSOR_LIMIT)?;
        return Ok(input);
    }
    for (key, value) in arguments {
        validate_filter(tool, key, value)?;
    }
    if tool == DETAILS {
        let target = table(&input.canonical)?.qualified()?;
        return Ok(input.with_target(target));
    }
    let query = input.canonical["query"]
        .as_str()
        .ok_or("Supply query.")?
        .to_owned();
    let scope = match tool {
        DIRECT if arguments.len() > 1 => {
            let mut filters = arguments.clone();
            filters.remove("query");
            format!("{DIRECT}:{}", Value::Object(filters))
        }
        DIRECT | MEMORY | SEMANTIC => tool.into(),
        _ => return Err("Unknown search.".into()),
    };
    let matching = match tool {
        DIRECT => SearchMatching::Substring,
        _ => SearchMatching::Concept,
    };
    Ok(input.with_search(SearchRequest {
        scope,
        query,
        matching,
    }))
}
