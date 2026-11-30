use sqllumen_lib::schema_index::search::multi_query_search;
use sqllumen_lib::schema_index::storage;

use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::DEFAULT_DATABASE;
use crate::common::schema_index_chunks::{
    RRF_SCORE_TOLERANCE, SOLE_HIT_RRF_SCORE, TEST_VECTOR_DIMENSION, TestTableChunk,
    insert_table_chunk, setup_vec_db, unit_vec,
};

#[test]
fn test_vec_table_uses_cosine_distance_metric() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    let table_name = storage::vec_table_name(DEFAULT_CONNECTION_ID);

    let sql: String = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=?1",
            rusqlite::params![table_name],
            |row| row.get(0),
        )
        .expect("should find vec table in sqlite_master");

    let sql_lower = sql.to_lowercase();
    assert!(
        sql_lower.contains("distance_metric=cosine")
            || sql_lower.contains("distance_metric = cosine"),
        "vec0 table should be created with distance_metric=cosine for bge-m3 compatibility, \
         but the CREATE TABLE SQL is: {sql}"
    );
}

#[test]
fn test_orthogonal_vector_still_returns_sole_chunk_with_rank_one_rrf_score() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "users",
            embedding: unit_vec(0),
        },
    );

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

    let expected_rrf_rank1 = SOLE_HIT_RRF_SCORE;
    let matched: Vec<_> = results
        .iter()
        .map(|result| {
            (
                result.table_name.as_str(),
                (result.score - expected_rrf_rank1).abs() < RRF_SCORE_TOLERANCE,
            )
        })
        .collect();
    assert_eq!(
        matched,
        vec![("users", true)],
        "Orthogonal unit vectors should return the single chunk with RRF score ≈ {expected_rrf_rank1:.4}, got: {results:?}"
    );
}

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
    let forty_five_degrees_off_query = vec![component, component, 0.0, 0.0];
    let short_vector_along_query = vec![0.1_f32, 0.0, 0.0, 0.0];

    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "table_a",
            embedding: forty_five_degrees_off_query,
        },
    );
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "table_b",
            embedding: short_vector_along_query,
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
