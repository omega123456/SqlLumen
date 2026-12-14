use super::execution::MAX_BYTES;
use super::read_policy::{Category, Verified};
use super::read_request::{
    Aggregate, Column, Comparison, Literal, Projection, ReadRequest, identifier,
};
use crate::ai::harness::access::{ApprovalRequest, BoundValueDisplay};
use crate::ai::harness::session::CallIdentity;
use crate::mysql::logged_query::LoggedStatement;
use mysql_async::Value;

const PREVIEW: usize = 512;
const MAX_ESCAPED_CHARACTER: usize = 6;
const MAX_SCALAR_BYTES: usize = 384;
const ENVELOPE_BYTES: usize = 512;
const FIELD_OVERHEAD: usize = 128;
const MORE_ROWS_PROBE: usize = 1;

pub struct StatementInput<'a> {
    pub request: &'a ReadRequest,
    pub verified: &'a Verified,
    pub identity: &'a CallIdentity,
    pub deadline: std::time::Duration,
}

pub struct Statement {
    pub review: ApprovalRequest,
    pub marker: String,
    pub previews: Vec<bool>,
    values: Vec<Value>,
}

impl Column {
    fn sql(&self) -> Result<String, String> {
        Ok(format!("s{}.{}", self.source, identifier(&self.name)?))
    }
}

impl Projection {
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

struct FieldOutput {
    character: bool,
    alias: String,
}
struct SelectList {
    expressions: Vec<String>,
    previews: Vec<bool>,
    worst_case: usize,
}
impl SelectList {
    fn build(request: &ReadRequest, verified: &Verified, marker: &str) -> Result<Self, String> {
        let mut list = Self {
            expressions: Vec::new(),
            previews: Vec::new(),
            worst_case: ENVELOPE_BYTES,
        };
        for projection in &request.projections {
            let character = verified.category(&projection.column)? == Category::Character
                && projection.aggregate != Some(Aggregate::Count);
            let alias = match list.previews.len() {
                0 => marker.to_owned(),
                index => format!("v{index}"),
            };
            list.add(projection.expression()?, FieldOutput { character, alias });
        }
        if list.worst_case > MAX_BYTES {
            return Err("Projected row exceeds the result limit".into());
        }
        Ok(list)
    }
    fn add(&mut self, expression: String, output: FieldOutput) {
        let FieldOutput {
            character: preview,
            alias,
        } = output;
        let index = self.previews.len();
        self.previews.push(preview);
        self.worst_case += FIELD_OVERHEAD;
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
        let identity = input.identity;
        let marker = format!("read_{}", uuid::Uuid::new_v4().simple());
        let list = SelectList::build(request, verified, &marker)?;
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
        let review = ApprovalRequest {
            identity: identity.clone(),
            target: request.target()?,
            statement: sql,
            bound_values,
            limits: format!("100 rows · 64 KiB · {} s", input.deadline.as_secs()),
        };
        Ok(Self {
            review,
            values,
            marker,
            previews: list.previews,
        })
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
