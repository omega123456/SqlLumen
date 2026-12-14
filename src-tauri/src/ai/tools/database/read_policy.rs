use super::metadata::{self, Field, Metadata};
use super::read_request::{Aggregate, Column, Literal, ReadRequest};
use mysql_async::Conn;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Category {
    Numeric,
    Temporal,
    Character,
}

impl Field {
    fn category(&self) -> Result<Category, String> {
        let generated =
            self.generated || crate::mysql::table_data::is_generated_column_extra(&self.extra);
        let unsafe_field = generated || !self.selectable || !self.complete;
        if unsafe_field {
            return Err("Unsafe or inaccessible column".into());
        }
        match self.kind.as_str() {
            "tinyint" | "smallint" | "mediumint" | "int" | "bigint" | "decimal" | "float"
            | "double" => Ok(Category::Numeric),
            "year" | "date" | "datetime" | "timestamp" | "time" => Ok(Category::Temporal),
            "char" | "varchar" | "tinytext" | "text" | "mediumtext" | "longtext"
                if self
                    .charset
                    .as_deref()
                    .is_some_and(|charset| charset != "binary") =>
            {
                Ok(Category::Character)
            }
            _ => Err("Unsupported column type".into()),
        }
    }
}

#[derive(PartialEq, Eq)]
pub struct Verified(pub Vec<Metadata>);

fn require(allowed: bool, reason: &str) -> Result<(), String> {
    if !allowed {
        return Err(reason.into());
    }
    Ok(())
}

impl Verified {
    pub async fn inspect(connection: &mut Conn, request: &ReadRequest) -> Result<Self, String> {
        let mut tables = Vec::new();
        for table in &request.sources {
            let metadata = metadata::lookup(connection, table).await?;
            let ordinary = metadata.object_type == "BASE TABLE"
                && metadata.engine.as_deref() == Some("InnoDB");
            require(ordinary, "Only ordinary InnoDB tables are supported")?;
            tables.push(metadata);
        }
        let verified = Self(tables);
        verified.validate(request)?;
        Ok(verified)
    }

    pub fn category(&self, column: &Column) -> Result<Category, String> {
        let table = self.0.get(column.source).ok_or("Unknown source")?;
        let field = table
            .columns
            .iter()
            .find(|field| field.name == column.name)
            .ok_or("Unknown column")?;
        field.category()
    }

    pub fn validate(&self, request: &ReadRequest) -> Result<(), String> {
        for column in request.columns() {
            self.category(column)?;
        }
        for join in &request.joins {
            let compatible = self.category(&join.left)? == self.category(&join.right)?;
            require(compatible, "Incompatible join")?;
        }
        for filter in &request.filters {
            let category = self.category(&filter.column)?;
            let numeric = !matches!(filter.literal, Literal::Text(_));
            let compatible = numeric == (category == Category::Numeric);
            require(compatible, "Incompatible comparison")?;
        }
        for projection in &request.projections {
            let numeric = matches!(
                projection.aggregate,
                Some(Aggregate::Average | Aggregate::Sum)
            );
            let unsupported = numeric && self.category(&projection.column)? != Category::Numeric;
            require(
                !unsupported,
                "A numeric aggregate requires a numeric column",
            )?;
        }
        Ok(())
    }
}
