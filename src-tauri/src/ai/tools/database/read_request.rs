use crate::mysql::schema_queries::safe_identifier;
use serde::Deserialize;
use serde_json::{Value, json};

pub const ROW_LIMIT: usize = 100;
const MAX_SOURCES: usize = 8;
const MAX_TERMS: usize = 32;
const MAX_LITERAL_BYTES: usize = 4096;

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Hash)]
#[serde(deny_unknown_fields)]
pub struct Table {
    pub database: String,
    pub table: String,
}

pub fn identifier(name: &str) -> Result<String, String> {
    let unsafe_name = name.trim() != name
        || name.chars().any(char::is_control)
        || name.contains([';', '?', '\\']);
    if unsafe_name {
        return Err("Invalid identifier".into());
    }
    safe_identifier(name)
}

impl Table {
    pub fn qualified(&self) -> Result<String, String> {
        Ok(format!(
            "{}.{}",
            identifier(&self.database)?,
            identifier(&self.table)?
        ))
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Hash)]
#[serde(deny_unknown_fields)]
pub struct Column {
    pub source: usize,
    pub name: String,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Aggregate {
    Count,
    Sum,
    Min,
    Max,
    Average,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Projection {
    pub column: Column,
    pub aggregate: Option<Aggregate>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Join {
    pub left: Column,
    pub right: Column,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Comparison {
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
}

#[derive(Deserialize)]
#[serde(
    rename_all = "camelCase",
    tag = "type",
    content = "value",
    deny_unknown_fields
)]
pub enum Literal {
    Text(String),
    Integer(i64),
    Unsigned(u64),
    Number(f64),
    Boolean(bool),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Filter {
    pub column: Column,
    pub comparison: Comparison,
    pub literal: Literal,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Order {
    pub column: Column,
    pub descending: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReadRequest {
    pub sources: Vec<Table>,
    pub projections: Vec<Projection>,
    #[serde(default)]
    pub joins: Vec<Join>,
    #[serde(default)]
    pub filters: Vec<Filter>,
    #[serde(default)]
    pub match_any: bool,
    #[serde(default)]
    pub group_by: Vec<Column>,
    #[serde(default)]
    pub order_by: Vec<Order>,
    pub limit: usize,
}

const ARRAY_ARGUMENTS: &[&str] = &[
    "sources",
    "projections",
    "filters",
    "joins",
    "groupBy",
    "orderBy",
];
const REQUIRED_ARGUMENTS: &[&str] = &["sources", "projections", "limit"];
const COLUMN_EXAMPLE: &str = r#"{"source":0,"name":"id"}"#;

fn invalid_column_path(arguments: &Value, field: &str) -> Option<String> {
    let items = arguments.get(field)?.as_array()?;
    let index = items
        .iter()
        .position(|item| Column::deserialize(&item["column"]).is_err())?;
    Some(format!("{field}[{index}].column"))
}

fn read_format_error(arguments: &Value) -> String {
    let invalid_array = ARRAY_ARGUMENTS
        .iter()
        .copied()
        .find(|field| arguments.get(field).is_some_and(|value| !value.is_array()));
    if let Some(field) = invalid_array {
        return format!(
            "Invalid {field}: expected a JSON array. Pass each argument separately, not inside a string. Always include sources, projections and limit."
        );
    }
    let invalid_column = ["filters", "projections", "orderBy"]
        .into_iter()
        .find_map(|field| invalid_column_path(arguments, field));
    if let Some(path) = invalid_column {
        return format!(
            "Invalid {path}: expected an object like {COLUMN_EXAMPLE}. Use the zero-based index in sources and the inspected column name."
        );
    }
    let missing = REQUIRED_ARGUMENTS
        .iter()
        .copied()
        .find(|field| arguments.get(field).is_none());
    if let Some(field) = missing {
        return format!(
            "Missing {field}: pass sources, projections and limit as separate top-level arguments."
        );
    }
    "Invalid structured read: check field names and types against the read_data schema. Use only the listed fields.".into()
}

impl ReadRequest {
    pub fn parse(arguments: &Value) -> Result<Self, String> {
        let request: Self =
            serde_json::from_value(arguments.clone()).map_err(|_| read_format_error(arguments))?;
        request.validate_shape()?;
        request.validate_grouping()?;
        Ok(request)
    }

    pub fn columns(&self) -> impl Iterator<Item = &Column> {
        self.projections
            .iter()
            .map(|item| &item.column)
            .chain(self.joins.iter().flat_map(|join| [&join.left, &join.right]))
            .chain(self.filters.iter().map(|filter| &filter.column))
            .chain(&self.group_by)
            .chain(self.order_by.iter().map(|order| &order.column))
    }

    fn validate_shape(&self) -> Result<(), String> {
        let invalid_size = self.sources.is_empty()
            || self.sources.len() > MAX_SOURCES
            || self.projections.is_empty()
            || self.columns().count() > MAX_TERMS
            || !(1..=ROW_LIMIT).contains(&self.limit)
            || self.joins.len() + 1 != self.sources.len();
        if invalid_size {
            return Err("Invalid read size".into());
        }
        self.target()?;
        let invalid_join = self
            .joins
            .iter()
            .enumerate()
            .any(|(index, join)| join.left.source > index || join.right.source != index + 1);
        if invalid_join {
            return Err("Join each new source to an earlier source".into());
        }
        for column in self.columns() {
            self.sources.get(column.source).ok_or("Unknown source")?;
            identifier(&column.name)?;
        }
        let oversized = self.filters.iter().any(|filter| matches!(&filter.literal, Literal::Text(value) if value.len() > MAX_LITERAL_BYTES));
        if oversized {
            return Err("Oversized literal".into());
        }
        Ok(())
    }

    fn validate_grouping(&self) -> Result<(), String> {
        let grouped = !self.group_by.is_empty()
            || self.projections.iter().any(|item| item.aggregate.is_some());
        if !grouped {
            return Ok(());
        }
        let ungrouped = self
            .projections
            .iter()
            .filter(|item| item.aggregate.is_none())
            .map(|item| &item.column)
            .chain(self.order_by.iter().map(|order| &order.column))
            .any(|column| !self.group_by.contains(column));
        if ungrouped {
            return Err("Ambiguous grouped read".into());
        }
        Ok(())
    }

    pub fn target(&self) -> Result<String, String> {
        let names = self
            .sources
            .iter()
            .map(Table::qualified)
            .collect::<Result<Vec<_>, _>>()?;
        Ok(names.join(", "))
    }
}

pub fn table_schema() -> Value {
    json!({"type":"object","additionalProperties":false,"required":["database","table"],"properties":{"database":{"type":"string"},"table":{"type":"string"}}})
}

pub fn schema() -> Value {
    let column = json!({"type":"object","additionalProperties":false,"required":["source","name"],"properties":{"source":{"type":"integer","minimum":0},"name":{"type":"string"}}});
    let literal = json!({"type":"object","additionalProperties":false,"required":["type","value"],"properties":{"type":{"enum":["text","integer","unsigned","number","boolean"]},"value":{"type":["string","number","boolean"]}}});
    json!({"type":"object","additionalProperties":false,"required":REQUIRED_ARGUMENTS,"properties":{
        "sources":{"type":"array","items":table_schema(),"minItems":1,"maxItems":MAX_SOURCES},
        "projections":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["column"],"properties":{"column":column,"aggregate":{"enum":["count","sum","min","max","average"]}}}},
        "joins":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["left","right"],"properties":{"left":column,"right":column}}},
        "filters":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["column","comparison","literal"],"properties":{"column":column,"comparison":{"enum":["eq","ne","lt","le","gt","ge"]},"literal":literal}}},
        "matchAny":{"type":"boolean"},"groupBy":{"type":"array","items":column},
        "orderBy":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["column","descending"],"properties":{"column":column,"descending":{"type":"boolean"}}}},
        "limit":{"type":"integer","minimum":1,"maximum":ROW_LIMIT}
    }})
}
