use super::read_policy::Refusal;
use crate::mysql::schema_queries::safe_identifier;
use serde::{Deserialize, Deserializer};
use serde_json::{Map, Value, json};

pub const ROW_LIMIT: usize = 1_000;
const MAX_SOURCES: usize = 8;
const MAX_TERMS: usize = 32;
const MAX_LITERAL_BYTES: usize = 4096;
const MAX_LONGER_LIMIT_REASON_CHARACTERS: usize = 200;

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

impl Join {
    fn adds_source(&self, new_source: usize) -> bool {
        self.left.source < new_source && self.right.source == new_source
    }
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
#[serde(deny_unknown_fields)]
pub struct LongerLimit {
    pub reason: String,
}

fn deserialize_longer_limit<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<LongerLimit>, D::Error> {
    LongerLimit::deserialize(deserializer).map(Some)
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
    #[serde(default, deserialize_with = "deserialize_longer_limit")]
    pub longer_limit: Option<LongerLimit>,
}

const ALLOWED_ARGUMENTS: &[&str] = &[
    "sources",
    "projections",
    "joins",
    "filters",
    "matchAny",
    "groupBy",
    "orderBy",
    "limit",
    "longerLimit",
];
const ARRAY_ARGUMENTS: &[&str] = &[
    "sources",
    "projections",
    "filters",
    "joins",
    "groupBy",
    "orderBy",
];
const REQUIRED_ARGUMENTS: &[&str] = &["sources", "projections", "limit"];
const COMPARISONS: &[&str] = &["eq", "ne", "lt", "le", "gt", "ge"];
const JOINS_DESCRIPTION: &str = "One entry for each source after the first. left is the key column in an earlier source. right is the matching key column in the new source. Use column names, never table names.";
const JOIN_SIDES: &[&str] = &["left", "right"];
const COLUMN_EXAMPLE: &str = r#"{"source":0,"name":"id"}"#;
const RESEND_STEP: &str = "Fix this and send the whole read_data call again.";

fn unknown_argument_problems(arguments: &Value) -> Vec<String> {
    let names = arguments.as_object().into_iter().flat_map(Map::keys);
    names
        .filter(|name| !ALLOWED_ARGUMENTS.contains(&name.as_str()))
        .map(|name| {
            format!(
                "Remove {name}: read_data has no such argument. Database and table names go only inside sources."
            )
        })
        .collect()
}

fn argument_type_problems(arguments: &Value) -> Vec<String> {
    ARRAY_ARGUMENTS
        .iter()
        .filter(|field| arguments.get(field).is_some_and(|value| !value.is_array()))
        .map(|field| {
            format!(
                "Invalid {field}: expected a JSON array. Pass each argument separately, not inside a string."
            )
        })
        .collect()
}

fn missing_argument_problems(arguments: &Value) -> Vec<String> {
    REQUIRED_ARGUMENTS
        .iter()
        .filter(|field| arguments.get(field).is_none())
        .map(|field| format!("Missing {field}: always send sources, projections and limit."))
        .collect()
}

fn array_items<'a>(arguments: &'a Value, field: &str) -> impl Iterator<Item = (usize, &'a Value)> {
    arguments
        .get(field)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
}

fn is_column(value: &Value) -> bool {
    Column::deserialize(value).is_ok()
}

fn wrapped_column_problems(arguments: &Value, field: &str) -> Vec<String> {
    array_items(arguments, field)
        .filter(|(_, item)| !is_column(&item["column"]))
        .map(|(index, _)| {
            format!(
                "Invalid {field}[{index}].column: expected an object like {COLUMN_EXAMPLE}. Use the zero-based index in sources and the inspected column name."
            )
        })
        .collect()
}

fn group_column_problems(arguments: &Value) -> Vec<String> {
    array_items(arguments, "groupBy")
        .filter(|(_, item)| !is_column(item))
        .map(|(index, _)| {
            format!("Invalid groupBy[{index}]: expected only a column, like {COLUMN_EXAMPLE}.")
        })
        .collect()
}

fn join_problems(arguments: &Value) -> Vec<String> {
    array_items(arguments, "joins")
        .flat_map(|(index, join)| join_side_problems(index, join))
        .collect()
}

fn join_side_problems(index: usize, join: &Value) -> Vec<String> {
    JOIN_SIDES
        .iter()
        .filter(|side| !is_column(&join[**side]))
        .map(|side| {
            format!(
                "Invalid joins[{index}].{side}: expected only a key column, like {COLUMN_EXAMPLE}. Use the zero-based index in sources and a column name, not a table name."
            )
        })
        .collect()
}

fn is_comparison(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|name| COMPARISONS.contains(&name))
}

fn comparison_problems(arguments: &Value) -> Vec<String> {
    array_items(arguments, "filters")
        .filter(|(_, filter)| !is_comparison(&filter["comparison"]))
        .map(|(index, _)| {
            format!(
                "Invalid filters[{index}].comparison: use eq, ne, lt, le, gt or ge. There is no in, like or between. To look up names for many IDs, join the tables in one read."
            )
        })
        .collect()
}

fn read_format_error(arguments: &Value, parse_error: &serde_json::Error) -> String {
    let problems = [
        unknown_argument_problems(arguments),
        argument_type_problems(arguments),
        wrapped_column_problems(arguments, "projections"),
        join_problems(arguments),
        wrapped_column_problems(arguments, "filters"),
        comparison_problems(arguments),
        group_column_problems(arguments),
        wrapped_column_problems(arguments, "orderBy"),
        missing_argument_problems(arguments),
    ]
    .concat();
    if problems.is_empty() {
        return format!("Invalid read_data arguments: {parse_error}. {RESEND_STEP}");
    }
    format!("{}\n{RESEND_STEP}", problems.join("\n"))
}

impl ReadRequest {
    pub fn parse(arguments: &Value) -> Result<Self, String> {
        let request = Self::deserialize(arguments)
            .map_err(|parse_error| read_format_error(arguments, &parse_error))?;
        request.validate_shape()?;
        request.validate_grouping()?;
        let oversized_reason = request.longer_limit.as_ref().is_some_and(|longer_limit| {
            longer_limit.reason.chars().count() > MAX_LONGER_LIMIT_REASON_CHARACTERS
        });
        if oversized_reason {
            return Err(format!(
                "longerLimit.reason cannot exceed {MAX_LONGER_LIMIT_REASON_CHARACTERS} characters."
            ));
        }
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

    fn validate_size(&self) -> Result<(), String> {
        let has_valid_source_count = (1..=MAX_SOURCES).contains(&self.sources.len());
        if !has_valid_source_count {
            return Err(format!("sources needs 1 to {MAX_SOURCES} tables."));
        }
        if self.projections.is_empty() {
            return Err("projections needs at least one column.".into());
        }
        if self.columns().count() > MAX_TERMS {
            return Err(format!(
                "Too many columns: use at most {MAX_TERMS} across projections, joins, filters, groupBy and orderBy."
            ));
        }
        let has_valid_limit = (1..=ROW_LIMIT).contains(&self.limit);
        if !has_valid_limit {
            return Err(format!("limit must be from 1 to {ROW_LIMIT}."));
        }
        Ok(())
    }

    fn validate_joins(&self) -> Result<(), String> {
        let needed_joins = self.sources.len() - 1;
        if self.joins.len() != needed_joins {
            return Err(format!(
                "joins needs {needed_joins} entries for {} sources, but has {}. Add one entry for each source after the first.",
                self.sources.len(),
                self.joins.len()
            ));
        }
        let misplaced_join = self
            .joins
            .iter()
            .enumerate()
            .position(|(index, join)| !join.adds_source(index + 1));
        if let Some(index) = misplaced_join {
            let new_source = index + 1;
            return Err(format!(
                "Invalid joins[{index}]: right.source must be {new_source} and left.source must be lower than {new_source}."
            ));
        }
        Ok(())
    }

    fn validate_column(&self, column: &Column) -> Result<(), String> {
        if column.source >= self.sources.len() {
            return Err(format!(
                "Unknown source {} for column {}: sources are numbered from 0 in the order you list them.",
                column.source, column.name
            ));
        }
        identifier(&column.name)?;
        Ok(())
    }

    fn validate_shape(&self) -> Result<(), String> {
        self.validate_size()?;
        self.target()?;
        self.validate_joins()?;
        for column in self.columns() {
            self.validate_column(column)?;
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
        let ungrouped_projection = self.projections.iter().position(|projection| {
            projection.aggregate.is_none() && !self.group_by.contains(&projection.column)
        });
        if let Some(index) = ungrouped_projection {
            return Err(format!(
                "projections[{index}].column is not grouped. Add that column to groupBy or remove the projection."
            ));
        }
        let ungrouped_order = self
            .order_by
            .iter()
            .position(|order| !self.group_by.contains(&order.column));
        if let Some(index) = ungrouped_order {
            return Err(format!(
                "orderBy[{index}].column is not grouped. Reads cannot order by a count or other aggregate. Order by a groupBy column or remove the order entry."
            ));
        }
        Ok(())
    }

    pub fn grouping_warning(&self) -> Option<String> {
        let missing_keys: Vec<_> = self
            .group_by
            .iter()
            .enumerate()
            .filter(|(_, key)| !self.has_plain_projection(key))
            .map(|(index, _)| format!("groupBy[{index}]"))
            .collect();
        if missing_keys.is_empty() {
            return None;
        }
        let keys = missing_keys.join(", ");
        Some(format!(
            "Grouped read: the rows cannot identify groups with these missing keys: {keys}. Add each missing key to projections as a column without an aggregate."
        ))
    }

    fn has_plain_projection(&self, key: &Column) -> bool {
        self.projections
            .iter()
            .any(|projection| projection.aggregate.is_none() && &projection.column == key)
    }

    pub(super) fn refusal(&self, reason: String) -> Refusal {
        let tables: Vec<String> = self
            .sources
            .iter()
            .map(|source| format!("{}.{}", source.database, source.table))
            .collect();
        Refusal {
            subject: tables.join(", "),
            kind: None,
            reason,
        }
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
        "joins":{"type":"array","description":JOINS_DESCRIPTION,"items":{"type":"object","additionalProperties":false,"required":["left","right"],"properties":{"left":column,"right":column}}},
        "filters":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["column","comparison","literal"],"properties":{"column":column,"comparison":{"enum":COMPARISONS},"literal":literal}}},
        "matchAny":{"type":"boolean"},"groupBy":{"type":"array","items":column},
        "orderBy":{"type":"array","items":{"type":"object","additionalProperties":false,"required":["column","descending"],"properties":{"column":column,"descending":{"type":"boolean"}}}},
        "limit":{"type":"integer","minimum":1,"maximum":ROW_LIMIT},
        "longerLimit":{"type":"object","additionalProperties":false,"required":["reason"],"properties":{"reason":{"type":"string","maxLength":MAX_LONGER_LIMIT_REASON_CHARACTERS}}}
    }})
}
