use super::coordinator::Failure;
use super::metadata::{self, Field, LookupError, MAX_TYPE_LENGTH, Metadata};
use super::read_request::{Aggregate, Column, Filter, Join, Literal, Projection, ReadRequest};
use mysql_async::Conn;
use std::fmt;

const GENERATED_REASON: &str = "generated columns cannot be read";
const NO_PRIVILEGE_REASON: &str = "this login has no SELECT privilege on the column";
const SET_COLUMN_REASON: &str = "SET columns cannot be read";
const JSON_COLUMN_REASON: &str = "JSON columns cannot be read";
const BINARY_COLUMN_REASON: &str = "binary columns cannot be read";
const OTHER_TYPE_REASON: &str = "columns of this type cannot be read";
const NOT_ORDINARY_REASON: &str = "only ordinary InnoDB tables can be read";
const UNKNOWN_COLUMN_REASON: &str = "the table has no such column";
const TABLE_NAME_REASON: &str = "this is a table name, not a column. Use an inspected column name; joins need the key column on each side";
const JOIN_MISMATCH_REASON: &str = "these columns cannot be joined because their types differ";
const NEEDS_NUMBER_REASON: &str = "compare this column with a number";
const NEEDS_TEXT_REASON: &str = "compare this column with text";
const NEEDS_NUMERIC_COLUMN_REASON: &str = "sum and average need a numeric column";
const ORDINARY_OBJECT: &str = "BASE TABLE";
const ORDINARY_ENGINE: &str = "InnoDB";
const BINARY_CHARSET: &str = "binary";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Category {
    Numeric,
    Temporal,
    Character,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Refusal {
    pub subject: String,
    pub kind: Option<String>,
    pub reason: String,
}

impl fmt::Display for Refusal {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.kind {
            Some(kind) => write!(formatter, "{} ({kind}): {}", self.subject, self.reason),
            None => write!(formatter, "{}: {}", self.subject, self.reason),
        }
    }
}

#[derive(Debug)]
pub enum InspectError {
    Refused(Refusal),
    Database(mysql_async::Error),
}

impl From<Refusal> for InspectError {
    fn from(refusal: Refusal) -> Self {
        Self::Refused(refusal)
    }
}

impl From<InspectError> for Failure {
    fn from(error: InspectError) -> Self {
        match error {
            InspectError::Refused(refusal) => Self::refused(refusal),
            InspectError::Database(error) => Self::mysql(error),
        }
    }
}

impl Field {
    fn category(&self) -> Result<Category, String> {
        let generated =
            self.generated || crate::mysql::table_data::is_generated_column_extra(&self.extra);
        if generated {
            return Err(GENERATED_REASON.into());
        }
        if !self.selectable {
            return Err(NO_PRIVILEGE_REASON.into());
        }
        if !self.complete {
            return Err(format!(
                "the type declaration is longer than {MAX_TYPE_LENGTH} characters"
            ));
        }
        self.type_category().map_err(str::to_owned)
    }

    fn type_category(&self) -> Result<Category, &'static str> {
        match self.kind.as_str() {
            "tinyint" | "smallint" | "mediumint" | "int" | "bigint" | "decimal" | "float"
            | "double" => Ok(Category::Numeric),
            "year" | "date" | "datetime" | "timestamp" | "time" => Ok(Category::Temporal),
            "char" | "varchar" | "tinytext" | "text" | "mediumtext" | "longtext" | "enum" => {
                self.character_category()
            }
            "set" => Err(SET_COLUMN_REASON),
            "json" => Err(JSON_COLUMN_REASON),
            "binary" | "varbinary" | "tinyblob" | "blob" | "mediumblob" | "longblob" => {
                Err(BINARY_COLUMN_REASON)
            }
            _ => Err(OTHER_TYPE_REASON),
        }
    }

    fn character_category(&self) -> Result<Category, &'static str> {
        let is_text = self
            .charset
            .as_deref()
            .is_some_and(|charset| charset != BINARY_CHARSET);
        if !is_text {
            return Err(BINARY_COLUMN_REASON);
        }
        Ok(Category::Character)
    }
}

impl Metadata {
    fn is_ordinary(&self) -> bool {
        self.object_type == ORDINARY_OBJECT && self.engine.as_deref() == Some(ORDINARY_ENGINE)
    }

    pub fn is_readable(&self, field: &Field) -> bool {
        self.is_ordinary() && field.category().is_ok()
    }

    fn require_ordinary(&self) -> Result<(), Refusal> {
        if self.is_ordinary() {
            return Ok(());
        }
        let kind = match &self.engine {
            Some(engine) => format!("{}, {engine}", self.object_type),
            None => self.object_type.clone(),
        };
        Err(Refusal {
            subject: format!("{}.{}", self.database, self.table),
            kind: Some(kind),
            reason: NOT_ORDINARY_REASON.into(),
        })
    }

    fn field(&self, name: &str) -> Option<&Field> {
        self.columns.iter().find(|field| field.name == name)
    }
}

#[derive(PartialEq, Eq)]
pub struct Verified(pub Vec<Metadata>);

fn require(allowed: bool, refusal: impl FnOnce() -> Refusal) -> Result<(), Refusal> {
    if allowed {
        return Ok(());
    }
    Err(refusal())
}

impl Verified {
    pub async fn inspect(
        connection: &mut Conn,
        request: &ReadRequest,
    ) -> Result<Self, InspectError> {
        let mut tables = Vec::new();
        for table in &request.sources {
            let metadata =
                metadata::lookup(connection, table)
                    .await
                    .map_err(|error| match error {
                        LookupError::Database(error) => InspectError::Database(error),
                        LookupError::Unverifiable(reason) => InspectError::Refused(Refusal {
                            subject: format!("{}.{}", table.database, table.table),
                            kind: None,
                            reason,
                        }),
                    })?;
            metadata.require_ordinary()?;
            tables.push(metadata);
        }
        let verified = Self(tables);
        verified.validate(request)?;
        Ok(verified)
    }

    pub fn category(&self, column: &Column) -> Result<Category, Refusal> {
        let Some(field) = self.field(column) else {
            return Err(self.refusal(column, self.missing_column_reason(column).into()));
        };
        field
            .category()
            .map_err(|reason| self.refusal(column, reason))
    }

    fn missing_column_reason(&self, column: &Column) -> &'static str {
        let names_a_source_table = self.0.iter().any(|metadata| metadata.table == column.name);
        if names_a_source_table {
            return TABLE_NAME_REASON;
        }
        UNKNOWN_COLUMN_REASON
    }

    fn field(&self, column: &Column) -> Option<&Field> {
        self.0.get(column.source)?.field(&column.name)
    }

    fn subject(&self, column: &Column) -> String {
        let Some(table) = self.0.get(column.source) else {
            return column.name.clone();
        };
        format!("{}.{}.{}", table.database, table.table, column.name)
    }

    fn refusal(&self, column: &Column, reason: String) -> Refusal {
        Refusal {
            subject: self.subject(column),
            kind: self.field(column).map(|field| field.kind.clone()),
            reason,
        }
    }

    pub fn validate(&self, request: &ReadRequest) -> Result<(), Refusal> {
        for column in request.columns() {
            self.category(column)?;
        }
        for join in &request.joins {
            self.validate_join(join)?;
        }
        for filter in &request.filters {
            self.validate_filter(filter)?;
        }
        for projection in &request.projections {
            self.validate_aggregate(projection)?;
        }
        Ok(())
    }

    fn validate_join(&self, join: &Join) -> Result<(), Refusal> {
        let compatible = self.category(&join.left)? == self.category(&join.right)?;
        require(compatible, || Refusal {
            subject: format!(
                "{} and {}",
                self.subject(&join.left),
                self.subject(&join.right)
            ),
            kind: None,
            reason: JOIN_MISMATCH_REASON.into(),
        })
    }

    fn validate_filter(&self, filter: &Filter) -> Result<(), Refusal> {
        let needs_number = self.category(&filter.column)? == Category::Numeric;
        let is_number = !matches!(filter.literal, Literal::Text(_));
        let reason = match needs_number {
            true => NEEDS_NUMBER_REASON,
            false => NEEDS_TEXT_REASON,
        };
        require(is_number == needs_number, || {
            self.refusal(&filter.column, reason.into())
        })
    }

    fn validate_aggregate(&self, projection: &Projection) -> Result<(), Refusal> {
        let needs_numeric_column = matches!(
            projection.aggregate,
            Some(Aggregate::Average | Aggregate::Sum)
        );
        let is_numeric = self.category(&projection.column)? == Category::Numeric;
        require(is_numeric || !needs_numeric_column, || {
            self.refusal(&projection.column, NEEDS_NUMERIC_COLUMN_REASON.into())
        })
    }
}
