use super::discovery::{Discovery, Hint, Record};
use crate::mysql::logged_query::{LoggedStatement, fetch_decoded_pooled};
use crate::mysql::registry::PoolLease;
use serde_json::Value;

const SEARCH: &str = "WITH matched AS (
    SELECT TABLE_SCHEMA, TABLE_NAME,
           MIN(CASE WHEN TABLE_NAME = ? THEN 0
                    WHEN COLUMN_NAME = ? THEN 1
                    WHEN LOCATE(?, TABLE_NAME) = 1 THEN 2
                    WHEN LOCATE(?, COLUMN_NAME) = 1 THEN 3
                    WHEN LOCATE(?, TABLE_NAME) > 0 THEN 4
                    WHEN LOCATE(?, COLUMN_NAME) > 0 THEN 5 ELSE 6 END) AS relevance,
           CAST(TABLE_SCHEMA AS BINARY) = CAST(? AS BINARY) AS preferred
    FROM information_schema.COLUMNS
    WHERE (? IS NULL OR CAST(TABLE_SCHEMA AS BINARY) = CAST(? AS BINARY))
      AND (? IS NULL OR CAST(TABLE_NAME AS BINARY) = CAST(? AS BINARY))
      AND (? IS NULL OR LOCATE(?, COLUMN_NAME) > 0)
      AND (LOCATE(?, TABLE_NAME) > 0 OR LOCATE(?, COLUMN_NAME) > 0 OR LOCATE(?, TABLE_SCHEMA) > 0)
    GROUP BY TABLE_SCHEMA, TABLE_NAME, CAST(TABLE_SCHEMA AS BINARY), CAST(TABLE_NAME AS BINARY)
    ORDER BY relevance, preferred DESC, CAST(TABLE_SCHEMA AS BINARY), CAST(TABLE_NAME AS BINARY)
    LIMIT 100
), classified AS (
    SELECT m.*, c.COLUMN_NAME, c.DATA_TYPE, c.COLUMN_KEY, c.ORDINAL_POSITION,
           CASE WHEN LOCATE(?, c.COLUMN_NAME) > 0 THEN 0
                WHEN LOCATE(?, c.COLUMN_NAME) > 0 THEN 1
                WHEN c.COLUMN_KEY = 'PRI' THEN 2
                WHEN c.DATA_TYPE IN ('timestamp','datetime','date') THEN 3
                WHEN c.COLUMN_KEY <> '' THEN 4 ELSE 5 END AS category
    FROM matched m JOIN information_schema.COLUMNS c
      ON c.TABLE_SCHEMA = m.TABLE_SCHEMA AND c.TABLE_NAME = m.TABLE_NAME
     AND CAST(c.TABLE_SCHEMA AS BINARY) = CAST(m.TABLE_SCHEMA AS BINARY)
     AND CAST(c.TABLE_NAME AS BINARY) = CAST(m.TABLE_NAME AS BINARY)
), hints AS (
    SELECT classified.*, ROW_NUMBER() OVER (
        PARTITION BY CAST(TABLE_SCHEMA AS BINARY), CAST(TABLE_NAME AS BINARY), category
        ORDER BY ORDINAL_POSITION) AS position_in_category
    FROM classified
)
SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE, COLUMN_KEY, relevance
FROM hints WHERE position_in_category = 1
ORDER BY relevance, preferred DESC, CAST(TABLE_SCHEMA AS BINARY), CAST(TABLE_NAME AS BINARY), category";

const REASONS: [&str; 7] = [
    "exact table",
    "exact column",
    "table prefix",
    "column prefix",
    "table substring",
    "column substring",
    "database substring",
];
const MAX_HINTS: usize = 4;

pub(super) async fn search(lease: &PoolLease, arguments: &Value) -> Result<Discovery, String> {
    let query = arguments["query"].as_str().ok_or("Missing query")?;
    let database = arguments["database"].as_str();
    let table = arguments["table"].as_str();
    let column = arguments["column"].as_str();
    let preferred = lease.params.default_database.as_deref();
    let binds = vec![
        query.into(),
        query.into(),
        query.into(),
        query.into(),
        query.into(),
        query.into(),
        preferred.into(),
        database.into(),
        database.into(),
        table.into(),
        table.into(),
        column.into(),
        column.into(),
        query.into(),
        query.into(),
        query.into(),
        query.into(),
        column.into(),
    ];
    let statement = LoggedStatement::bound(SEARCH, binds);
    let rows = fetch_decoded_pooled(&lease.pool, statement)
        .await
        .map_err(|error| error.to_string())?;
    decode_rows(rows)
}

pub fn decode_rows(rows: Vec<crate::mysql::cell_values::DecodedRow>) -> Result<Discovery, String> {
    let mut records = Vec::new();
    for row in rows {
        let name = format!("{}.{}", row.required_text(0)?, row.required_text(1)?);
        let same_table =
            matches!(records.last(), Some(Record::Candidate {table,..}) if table == &name);
        if !same_table {
            let rank = usize::try_from(row.unsigned(5)?).map_err(|_| "Invalid rank")?;
            let reason = *REASONS.get(rank).ok_or("Invalid rank")?;
            records.push(Record::Candidate {
                table: name,
                reason: reason.into(),
                columns: Vec::new(),
            });
        }
        let Some(Record::Candidate { columns, .. }) = records.last_mut() else {
            return Err("Missing candidate".into());
        };
        if columns.len() < MAX_HINTS {
            columns.push(Hint {
                name: row.required_text(2)?,
                kind: row.required_text(3)?,
                key: row.required_text(4)?,
            });
        }
    }
    Ok(Discovery {
        exhaustive: records.len() < super::SEARCH_LIMIT,
        records,
    })
}
