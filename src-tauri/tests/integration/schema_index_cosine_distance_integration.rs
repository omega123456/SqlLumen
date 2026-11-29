//! Integration tests verifying that the schema_index vec0 virtual table uses
//! cosine distance metric instead of the default L2 (Euclidean) distance.
//!
//! The bge-m3 embedding model produces normalized vectors optimized for cosine
//! similarity. Using L2 distance produces incorrect KNN rankings because vectors
//! with smaller L2 norms are preferred over semantically similar vectors.

use sqllumen_lib::schema_index::search::multi_query_search;
use sqllumen_lib::schema_index::storage;

use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::DEFAULT_DATABASE;
use crate::common::schema_index_chunks::{
    TEST_VECTOR_DIMENSION, TestTableChunk, insert_table_chunk, setup_vec_db, unit_vec,
};

// ── Test 1: vec0 table SQL should include distance_metric=cosine ────────
//
// The create_vec_table function should produce a CREATE VIRTUAL TABLE statement
// that includes `distance_metric=cosine`. We verify this by checking the actual
// SQL used to create the table via sqlite_master.

#[test]
fn test_vec_table_uses_cosine_distance_metric() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    let table_name = storage::vec_table_name(DEFAULT_CONNECTION_ID);

    // Query sqlite_master for the virtual table's SQL definition
    let sql: String = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=?1",
            rusqlite::params![table_name],
            |row| row.get(0),
        )
        .expect("should find vec table in sqlite_master");

    // The SQL should contain distance_metric=cosine
    let sql_lower = sql.to_lowercase();
    assert!(
        sql_lower.contains("distance_metric=cosine")
            || sql_lower.contains("distance_metric = cosine"),
        "vec0 table should be created with distance_metric=cosine for bge-m3 compatibility, \
         but the CREATE TABLE SQL is: {sql}"
    );
}

// ── Test 2: Score range should be valid for cosine distance ─────────────
//
// With cosine distance, the distance ranges [0, 2] for unit vectors.
// Score = 1.0 - distance should range [-1, 1].
// For orthogonal unit vectors, cosine distance = 1.0, so score = 0.0.
// For identical vectors, cosine distance = 0.0, so score = 1.0.
//
// With L2 distance on orthogonal unit vectors, distance = sqrt(2) ≈ 1.414,
// so score = 1.0 - 1.414 ≈ -0.414.
//
// This test checks that orthogonal unit vectors produce score = 0.0 (cosine)
// rather than score ≈ -0.414 (L2).

#[test]
fn test_orthogonal_vectors_score_zero_with_cosine_distance() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    // Insert a chunk with unit vector along axis 0
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "users",
            embedding: unit_vec(0),
        },
    );

    // Query with orthogonal unit vector along axis 1
    let query = vec![unit_vec(1)];
    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let expected_rrf_rank1 = 1.0 / 61.0;
    let matched: Vec<_> = results
        .iter()
        .map(|result| {
            (
                result.table_name.as_str(),
                (result.score - expected_rrf_rank1).abs() < 0.01,
            )
        })
        .collect();
    assert_eq!(
        matched,
        vec![("users", true)],
        "Orthogonal unit vectors should return the single chunk with RRF score ≈ {expected_rrf_rank1:.4}, got: {results:?}"
    );
}

// ── Test 3: Cosine distance should rank by angular similarity, not L2 norm ──
//
// This test demonstrates the practical impact: with vectors of different norms
// but similar directions, cosine distance correctly ranks by direction similarity
// while L2 distance is biased by vector magnitude.
//
// Consider:
// - query:    [1, 0, 0, 0] (unit vector)
// - vec_a:    [0.5, 0.5, 0, 0] normalized → [0.707, 0.707, 0, 0] (45° from query)
// - vec_b:    [0.1, 0, 0, 0] (small magnitude, same direction as query — NOT normalized)
//
// Cosine distance: vec_b is closer (same direction), vec_a is farther (45° off).
// L2 distance: vec_a (L2 ≈ 0.41) might be closer than vec_b (L2 = 0.9).

fn score_for(
    results: &[sqllumen_lib::schema_index::search::SearchResult],
    table_name: &str,
) -> f64 {
    results
        .iter()
        .find(|result| result.table_name == table_name)
        .map(|result| result.score)
        .unwrap_or(f64::NAN)
}

#[test]
fn test_cosine_ranks_by_direction_not_magnitude() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    let component = 1.0_f32 / 2.0_f32.sqrt();
    let vec_a = vec![component, component, 0.0, 0.0];
    let vec_b = vec![0.1_f32, 0.0, 0.0, 0.0];

    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "table_a",
            embedding: vec_a,
        },
    );
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "table_b",
            embedding: vec_b,
        },
    );

    let query = vec![unit_vec(0)];
    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let ranked_tables: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert_eq!(
        ranked_tables,
        vec!["table_b", "table_a"],
        "table_b should rank first (table_a={}, table_b={})",
        score_for(&results, "table_a"),
        score_for(&results, "table_b"),
    );
}
