use rusqlite::Connection;
use sqllumen_lib::init_sqlite_vec;
use sqllumen_lib::schema_index::storage;
use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType};

use crate::common::{DEFAULT_CONNECTION_ID, DEFAULT_DATABASE};

const RRF_K: f64 = 60.0;
pub const SOLE_HIT_RRF_SCORE: f64 = 1.0 / (RRF_K + 1.0);
pub const RRF_SCORE_TOLERANCE: f64 = 0.01;

pub struct TestTableChunk<'a> {
    pub connection_id: &'a str,
    pub db_name: &'a str,
    pub table_name: &'a str,
    pub embedding: Vec<f32>,
}

pub fn insert_table_chunk(conn: &Connection, chunk: TestTableChunk<'_>) -> i64 {
    let TestTableChunk {
        connection_id,
        db_name,
        table_name,
        embedding,
    } = chunk;
    let insert = ChunkInsert {
        connection_id: connection_id.to_string(),
        chunk_key: format!("table:{db_name}.{table_name}"),
        db_name: db_name.to_string(),
        table_name: table_name.to_string(),
        chunk_type: ChunkType::Table,
        ddl_text: format!("CREATE TABLE `{table_name}` (id INT PRIMARY KEY)"),
        ddl_hash: format!("hash_{table_name}"),
        model_id: "test-model".to_string(),
        ref_db_name: None,
        ref_table_name: None,
        embedding,
        text_for_embedding: None,
        row_count_approx: None,
    };
    storage::insert_chunk(conn, &insert).expect("insert table chunk")
}

pub const TEST_VECTOR_DIMENSION: usize = 4;
const TEST_EMBEDDING_STEP: f32 = 0.1;

pub fn setup_vec_db_for(connection_id: &str, dimension: usize) -> Connection {
    init_sqlite_vec();
    let conn = crate::common::migrated_test_db_without_foreign_keys();
    storage::create_vec_table(&conn, connection_id, dimension).expect("create vec table");
    conn
}

pub fn setup_vec_db(dimension: usize) -> Connection {
    setup_vec_db_for(DEFAULT_CONNECTION_ID, dimension)
}

pub fn unit_vec(axis: usize) -> Vec<f32> {
    let mut vector = vec![0.0f32; TEST_VECTOR_DIMENSION];
    if let Some(component) = vector.get_mut(axis) {
        *component = 1.0;
    }
    vector
}

pub fn blend_vec(first_axis: usize, second_axis: usize, first_axis_weight: f32) -> Vec<f32> {
    let mut vector = vec![0.0f32; TEST_VECTOR_DIMENSION];
    if let Some(component) = vector.get_mut(first_axis) {
        *component = first_axis_weight;
    }
    if let Some(component) = vector.get_mut(second_axis) {
        *component = 1.0 - first_axis_weight;
    }
    normalized(vector)
}

fn normalized(mut vector: Vec<f32>) -> Vec<f32> {
    let length: f32 = vector
        .iter()
        .map(|component| component * component)
        .sum::<f32>()
        .sqrt();
    if length > 0.0 {
        vector.iter_mut().for_each(|component| *component /= length);
    }
    vector
}

pub fn test_embedding(dimension: usize, seed: f32) -> Vec<f32> {
    let limit = u16::try_from(dimension).expect("embedding dimension fits u16");
    (0..limit)
        .map(|index| seed + f32::from(index) * TEST_EMBEDDING_STEP)
        .collect()
}

pub fn insert_default_table_chunk(conn: &Connection, table_name: &str, embedding: Vec<f32>) -> i64 {
    insert_table_chunk(
        conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name,
            embedding,
        },
    )
}
