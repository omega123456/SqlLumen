use super::discovery::{Discovery, Record};
use super::read_request::Table;
use crate::mysql::cell_values::DecodedRow;
use crate::mysql::logged_query::{LoggedStatement, fetch_decoded};
use mysql_async::Conn;
use serde::{Deserialize, Serialize};
use std::fmt;

const COLUMNS: &str = "SELECT c.TABLE_SCHEMA, c.TABLE_NAME, t.TABLE_TYPE, t.ENGINE, c.COLUMN_NAME, c.DATA_TYPE, LEFT(c.COLUMN_TYPE, 256), c.CHARACTER_SET_NAME, c.COLLATION_NAME, c.EXTRA, COALESCE(CHAR_LENGTH(c.GENERATION_EXPRESSION), 0), c.PRIVILEGES, c.IS_NULLABLE, c.COLUMN_KEY, CHAR_LENGTH(c.COLUMN_TYPE) FROM information_schema.COLUMNS c JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME WHERE c.TABLE_SCHEMA = ? AND c.TABLE_NAME = ? ORDER BY c.ORDINAL_POSITION LIMIT 1025";
const RELATIONS: &str = "SELECT k.COLUMN_NAME, k.REFERENCED_TABLE_SCHEMA, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = k.REFERENCED_TABLE_SCHEMA AND c.TABLE_NAME = k.REFERENCED_TABLE_NAME AND c.COLUMN_NAME = k.REFERENCED_COLUMN_NAME WHERE k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ? ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION LIMIT 256";
const MAX_COLUMNS: usize = 1024;
pub const MAX_TYPE_LENGTH: u64 = 256;
const NOT_VISIBLE: &str = "no such table is visible to this login";
const UNVERIFIABLE: &str = "the table metadata could not be verified";
const AMBIGUOUS: &str = "the table metadata is ambiguous";

#[derive(Debug)]
pub enum LookupError {
    Database(mysql_async::Error),
    Unverifiable(String),
}

impl fmt::Display for LookupError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Database(error) => error.fmt(formatter),
            Self::Unverifiable(reason) => formatter.write_str(reason),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Field {
    pub name: String,
    pub kind: String,
    pub declaration: String,
    pub charset: Option<String>,
    pub collation: Option<String>,
    pub extra: String,
    pub generated: bool,
    pub selectable: bool,
    pub nullable: String,
    pub key: String,
    pub complete: bool,
}

impl Field {
    fn decode(row: &DecodedRow) -> Result<Self, String> {
        let privileges = row.required_text(11)?;
        Ok(Self {
            name: row.required_text(4)?,
            kind: row.required_text(5)?,
            declaration: row.required_text(6)?,
            charset: row.optional_text(7)?,
            collation: row.optional_text(8)?,
            extra: row.required_text(9)?,
            generated: row.unsigned(10)? != 0,
            selectable: privileges
                .split(',')
                .any(|permission| permission.eq_ignore_ascii_case("select")),
            nullable: row.required_text(12)?,
            key: row.required_text(13)?,
            complete: row.unsigned(14)? <= MAX_TYPE_LENGTH,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    pub database: String,
    pub table: String,
    pub object_type: String,
    pub engine: Option<String>,
    pub columns: Vec<Field>,
}

fn statement<'a>(sql: &'a str, table: &Table) -> LoggedStatement<'a> {
    LoggedStatement::bound(
        sql,
        vec![table.database.as_str().into(), table.table.as_str().into()],
    )
}

pub fn decode_metadata(rows: Vec<DecodedRow>, table: &Table) -> Result<Metadata, String> {
    let first = rows.first().ok_or(NOT_VISIBLE)?;
    let mut metadata = Metadata {
        database: first.required_text(0)?,
        table: first.required_text(1)?,
        object_type: first.required_text(2)?,
        engine: first.optional_text(3)?,
        columns: Vec::new(),
    };
    let invalid = metadata.database != table.database
        || metadata.table != table.table
        || rows.len() > MAX_COLUMNS;
    if invalid {
        return Err(UNVERIFIABLE.into());
    }
    let mut names = std::collections::HashSet::new();
    for row in rows {
        let field = Field::decode(&row)?;
        let ambiguous = row.required_text(0)? != metadata.database
            || row.required_text(1)? != metadata.table
            || row.required_text(2)? != metadata.object_type
            || row.optional_text(3)? != metadata.engine
            || !names.insert(field.name.to_lowercase());
        if ambiguous {
            return Err(AMBIGUOUS.into());
        }
        metadata.columns.push(field);
    }
    Ok(metadata)
}

pub async fn lookup(connection: &mut Conn, table: &Table) -> Result<Metadata, LookupError> {
    let rows = fetch_decoded(connection, statement(COLUMNS, table))
        .await
        .map_err(LookupError::Database)?;
    decode_metadata(rows, table).map_err(LookupError::Unverifiable)
}

pub(super) async fn details(
    connection: &mut Conn,
    table: &Table,
    column: Option<&str>,
) -> Result<Discovery, String> {
    let metadata = lookup(connection, table)
        .await
        .map_err(|error| error.to_string())?;
    let rows = fetch_decoded(connection, statement(RELATIONS, table))
        .await
        .map_err(|error| error.to_string())?;
    render_details(metadata, rows, column)
}

pub fn render_details(
    metadata: Metadata,
    rows: Vec<DecodedRow>,
    column: Option<&str>,
) -> Result<Discovery, String> {
    let filter = column.unwrap_or_default().to_lowercase();
    let qualified = format!("{}.{}", metadata.database, metadata.table);
    let exhaustive = rows.len() < RELATIONSHIP_LIMIT;
    let mut relationships = relationships(rows, &qualified)?;
    let mut records = Vec::new();
    for field in &metadata.columns {
        if !field.name.to_lowercase().contains(&filter) {
            continue;
        }
        records.push(Record::Field {
            table: qualified.clone(),
            column: field.name.clone(),
            kind: field.kind.clone(),
            nullable: field.nullable == "YES",
            key: field.key.clone(),
            generated: field.generated,
            selectable: metadata.is_readable(field),
        });
        records.extend(relationships.remove(&field.name).unwrap_or_default());
    }
    Ok(Discovery {
        records,
        exhaustive,
    })
}

const RELATIONSHIP_LIMIT: usize = 256;

fn relationships(
    rows: Vec<DecodedRow>,
    table: &str,
) -> Result<std::collections::HashMap<String, Vec<Record>>, String> {
    let mut records = std::collections::HashMap::new();
    for row in rows {
        let column = row.required_text(0)?;
        records
            .entry(column.clone())
            .or_insert_with(Vec::new)
            .push(Record::Relationship {
                table: table.into(),
                column,
                references: format!(
                    "{}.{}.{}",
                    row.required_text(1)?,
                    row.required_text(2)?,
                    row.required_text(3)?
                ),
            });
    }
    Ok(records)
}
