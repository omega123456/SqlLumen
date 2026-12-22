use super::execution::{MAX_BYTES, format_read_limit};
use super::read_policy::{Category, Verified};
use super::read_request::{
    Aggregate, Column, Comparison, Literal, Projection, ROW_LIMIT, ReadRequest, identifier,
};
use crate::ai::harness::access::{ApprovalRequest, BoundValueDisplay, ReadExtension, fingerprint};
use crate::ai::harness::session::CallIdentity;
use crate::ai::tool_results::KIB;
use crate::mysql::logged_query::LoggedStatement;
use mysql_async::Value;
use serde::Serialize;
use std::time::Duration;

const PREVIEW: usize = 512;
const MAX_ESCAPED_CHARACTER: usize = 6;
const MAX_SCALAR_BYTES: usize = 384;
const ENVELOPE_BYTES: usize = 512;
const FIELD_OVERHEAD: usize = 128;
const MORE_ROWS_PROBE: usize = 1;
const MARKER_PLACEHOLDER: char = '\0';

pub struct StatementInput<'a> {
    pub request: &'a ReadRequest,
    pub verified: &'a Verified,
    pub identity: &'a CallIdentity,
    pub deadline: Duration,
    pub extension: Option<ReadExtension>,
}

impl StatementInput<'_> {
    fn review(
        &self,
        statement: String,
        bound_values: Vec<BoundValueDisplay>,
    ) -> Result<ApprovalRequest, String> {
        let identity = self.identity.clone();
        let target = self.request.target()?;
        let limits = Self::limits_text(self.deadline, self.extension.as_ref());
        let extension = self.extension.clone();
        Ok(ApprovalRequest {
            identity,
            target,
            statement,
            bound_values,
            limits,
            extension,
        })
    }

    fn limits_text(deadline: Duration, extension: Option<&ReadExtension>) -> String {
        let rows = ROW_LIMIT;
        let kibibytes = MAX_BYTES / KIB;
        let deadline = format_read_limit(deadline);
        if let Some(extension) = extension {
            let original =
                format_read_limit(Duration::from_secs(extension.timed_out_after_seconds));
            return format!("Up to {deadline} (was {original}) · {rows} rows · {kibibytes} KiB");
        }
        format!("{rows} rows · {kibibytes} KiB · {deadline}")
    }
}

pub struct Statement {
    pub review: ApprovalRequest,
    pub marker: String,
    pub fields: Vec<FieldShape>,
    values: Vec<Value>,
    retry_key: String,
}

#[derive(Serialize)]
struct RetryStatement<'a> {
    sql: &'a str,
    bound_values: &'a [BoundValueDisplay],
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FieldShape {
    pub label: String,
    pub preview: bool,
}

impl Aggregate {
    fn label_prefix(self) -> &'static str {
        match self {
            Self::Count => "count",
            Self::Sum => "sum",
            Self::Average => "average",
            Self::Min => "min",
            Self::Max => "max",
        }
    }
}

impl Column {
    fn sql(&self) -> Result<String, String> {
        Ok(format!("s{}.{}", self.source, identifier(&self.name)?))
    }
}

impl Projection {
    fn label(&self) -> String {
        let Some(aggregate) = self.aggregate else {
            return self.column.name.clone();
        };
        format!("{}_{}", aggregate.label_prefix(), self.column.name)
    }

    fn expression(&self) -> Result<String, String> {
        let column = self.column.sql()?;
        let function = match self.aggregate {
            None => return Ok(column),
            Some(Aggregate::Count) => "COUNT",
            Some(Aggregate::Sum) => "SUM",
            Some(Aggregate::Average) => "AVG",
            Some(Aggregate::Min) => "MIN",
            Some(Aggregate::Max) => "MAX",
        };
        Ok(format!("{function}({column})"))
    }
}

impl Comparison {
    fn sql(&self) -> &'static str {
        match self {
            Self::Eq => "=",
            Self::Ne => "<>",
            Self::Lt => "<",
            Self::Le => "<=",
            Self::Gt => ">",
            Self::Ge => ">=",
        }
    }
}

struct Bind {
    value: Value,
    display: BoundValueDisplay,
}
impl Bind {
    fn new(kind: &str, value: impl Into<Value> + ToString) -> Self {
        let display = BoundValueDisplay {
            type_name: kind.into(),
            value: value.to_string(),
        };
        Self {
            value: value.into(),
            display,
        }
    }
}

impl Literal {
    fn bind(&self) -> Bind {
        match self {
            Self::Text(value) => Bind::new("text", value.as_str()),
            Self::Integer(value) => Bind::new("integer", *value),
            Self::Unsigned(value) => Bind::new("unsigned", *value),
            Self::Number(value) => Bind::new("number", *value),
            Self::Boolean(value) => Bind::new("boolean", *value),
        }
    }
}

fn is_label_taken(label: &str, fields: &[FieldShape]) -> bool {
    fields.iter().any(|field| field.label == label)
}

fn unique_label(projection: &Projection, fields: &[FieldShape]) -> String {
    let plain = projection.label();
    if !is_label_taken(&plain, fields) {
        return plain;
    }
    let qualified = format!("s{}.{plain}", projection.column.source);
    if !is_label_taken(&qualified, fields) {
        return qualified;
    }
    format!("{qualified}_{}", fields.len())
}

fn worst_case_label_bytes(field: &FieldShape) -> usize {
    let escaped_label = MAX_ESCAPED_CHARACTER * field.label.len();
    match field.preview {
        true => 2 * escaped_label,
        false => escaped_label,
    }
}

struct FieldOutput {
    shape: FieldShape,
    alias: String,
}
struct SelectList {
    expressions: Vec<String>,
    fields: Vec<FieldShape>,
    worst_case: usize,
}
impl SelectList {
    fn build(request: &ReadRequest, verified: &Verified) -> Result<Self, String> {
        let mut list = Self {
            expressions: Vec::new(),
            fields: Vec::new(),
            worst_case: ENVELOPE_BYTES,
        };
        for projection in &request.projections {
            let category = verified
                .category(&projection.column)
                .map_err(|refusal| refusal.to_string())?;
            let preview =
                category == Category::Character && projection.aggregate != Some(Aggregate::Count);
            let alias = match list.fields.len() {
                0 => MARKER_PLACEHOLDER.to_string(),
                index => format!("v{index}"),
            };
            let shape = FieldShape {
                label: unique_label(projection, &list.fields),
                preview,
            };
            list.add(projection.expression()?, FieldOutput { shape, alias });
        }
        if list.worst_case > MAX_BYTES {
            return Err("the projected row is too large, so select fewer columns".into());
        }
        Ok(list)
    }
    fn add(&mut self, expression: String, output: FieldOutput) {
        let FieldOutput { shape, alias } = output;
        let index = self.fields.len();
        let preview = shape.preview;
        self.worst_case += FIELD_OVERHEAD + worst_case_label_bytes(&shape);
        self.fields.push(shape);
        if preview {
            self.worst_case += MAX_ESCAPED_CHARACTER * PREVIEW;
            self.expressions.push(format!("LEFT({expression}, {PREVIEW}) AS {alias}, COALESCE(CHAR_LENGTH({expression}) > {PREVIEW}, 0) AS shortened{index}"));
            return;
        }
        self.worst_case += MAX_SCALAR_BYTES;
        self.expressions.push(format!("{expression} AS {alias}"));
    }
}

impl Statement {
    pub fn build(input: &StatementInput<'_>) -> Result<Self, String> {
        let request = input.request;
        let verified = input.verified;
        let marker = format!("read_{}", uuid::Uuid::new_v4().simple());
        let list = SelectList::build(request, verified)?;
        let projection = list.expressions.join(", ");
        let mut sql = format!(
            "SELECT {projection} FROM {} AS s0",
            request.sources[0].qualified()?
        );
        for join in &request.joins {
            let index = join.right.source;
            let table = request.sources[index].qualified()?;
            sql.push_str(&format!(
                " JOIN {table} AS s{index} ON {} = {}",
                join.left.sql()?,
                join.right.sql()?
            ));
        }
        let mut values = Vec::new();
        let mut bound_values = Vec::new();
        let mut predicates = Vec::new();
        for filter in &request.filters {
            predicates.push(format!(
                "{} {} ?",
                filter.column.sql()?,
                filter.comparison.sql()
            ));
            let bind = filter.literal.bind();
            values.push(bind.value);
            bound_values.push(bind.display);
        }
        let conjunction = match request.match_any {
            true => " OR ",
            false => " AND ",
        };
        append(&mut sql, " WHERE ", predicates.join(conjunction));
        let groups = request
            .group_by
            .iter()
            .map(Column::sql)
            .collect::<Result<Vec<_>, _>>()?;
        append(&mut sql, " GROUP BY ", groups.join(", "));
        append(&mut sql, " ORDER BY ", ordering(request)?);
        sql.push_str(&format!(" LIMIT {}", request.limit + MORE_ROWS_PROBE));
        let retry_key = fingerprint(&RetryStatement {
            sql: &sql,
            bound_values: &bound_values,
        });
        let sql = sql.replacen(MARKER_PLACEHOLDER, &marker, 1);
        let review = input.review(sql, bound_values)?;
        let fields = list.fields;
        Ok(Self {
            review,
            values,
            marker,
            fields,
            retry_key,
        })
    }

    pub(super) fn extend_limit(&mut self, extension: ReadExtension) {
        let deadline = Duration::from_secs(extension.requested_seconds);
        self.review.limits = StatementInput::limits_text(deadline, Some(&extension));
        self.review.extension = Some(extension);
    }

    pub fn retry_key(&self) -> &str {
        &self.retry_key
    }

    pub fn logged(&self) -> LoggedStatement<'_> {
        if self.values.is_empty() {
            return LoggedStatement::text(&self.review.statement);
        }
        LoggedStatement::bound(&self.review.statement, self.values.clone())
    }
}

fn ordering(request: &ReadRequest) -> Result<String, String> {
    let mut ordering = Vec::new();
    for order in &request.order_by {
        let direction = match order.descending {
            true => "DESC",
            false => "ASC",
        };
        ordering.push(format!("{} {direction}", order.column.sql()?));
    }
    Ok(ordering.join(", "))
}

fn append(sql: &mut String, keyword: &str, clause: String) {
    if clause.is_empty() {
        return;
    }
    sql.push_str(keyword);
    sql.push_str(&clause);
}
