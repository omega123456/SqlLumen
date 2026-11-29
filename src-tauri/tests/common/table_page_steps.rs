//! Mock query steps for the table-metadata reads behind table-data page fetches.

#![cfg(not(coverage))]

use crate::common::mock_mysql_server::{MockCell, MockColumnDef, MockQueryStep};
use crate::common::mock_session::{required_text_column, text_column};

pub const INFO_SCHEMA_COLUMNS_QUERY: &str = "SELECT COLUMN_NAME, DATA_TYPE, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION";
pub const PRIMARY_KEY_QUERY: &str = "SELECT kcu.COLUMN_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu JOIN INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc ON kcu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME AND kcu.TABLE_SCHEMA = tc.TABLE_SCHEMA AND kcu.TABLE_NAME = tc.TABLE_NAME WHERE kcu.TABLE_SCHEMA = ? AND kcu.TABLE_NAME = ? AND tc.CONSTRAINT_TYPE = 'PRIMARY KEY' ORDER BY kcu.ORDINAL_POSITION";

fn info_schema_columns() -> Vec<MockColumnDef> {
    vec![
        required_text_column("COLUMN_NAME"),
        required_text_column("DATA_TYPE"),
        required_text_column("COLUMN_TYPE"),
        required_text_column("IS_NULLABLE"),
        text_column("COLUMN_KEY"),
        text_column("COLUMN_DEFAULT"),
        required_text_column("EXTRA"),
    ]
}

pub fn info_schema_columns_step(rows: Vec<Vec<MockCell>>) -> MockQueryStep {
    MockQueryStep::with_rows(INFO_SCHEMA_COLUMNS_QUERY, info_schema_columns(), rows)
}

pub fn nullable_column_row(
    name: &'static [u8],
    data_type: &'static [u8],
    column_type: &'static [u8],
) -> Vec<MockCell> {
    vec![
        MockCell::Bytes(name),
        MockCell::Bytes(data_type),
        MockCell::Bytes(column_type),
        MockCell::Bytes(b"YES"),
        MockCell::Bytes(b""),
        MockCell::Null,
        MockCell::Bytes(b""),
    ]
}

pub fn auto_increment_id_row() -> Vec<MockCell> {
    vec![
        MockCell::Bytes(b"id"),
        MockCell::Bytes(b"int"),
        MockCell::Bytes(b"int(11)"),
        MockCell::Bytes(b"NO"),
        MockCell::Bytes(b"PRI"),
        MockCell::Null,
        MockCell::Bytes(b"auto_increment"),
    ]
}

pub fn primary_key_step(pk_column: &'static [u8]) -> MockQueryStep {
    MockQueryStep::with_rows(
        PRIMARY_KEY_QUERY,
        vec![required_text_column("COLUMN_NAME")],
        vec![vec![MockCell::Bytes(pk_column)]],
    )
}
