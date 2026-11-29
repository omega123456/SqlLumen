//! Integration tests for RRF (Reciprocal Rank Fusion) scoring in multi-query search.
//!
//! Validates that:
//! - A chunk hit by multiple queries accumulates a higher RRF score
//! - A chunk hit by 3 queries at rank 5 beats a chunk hit once at rank 1
//! - Single-query degenerates to rank-based ordering consistent with cosine

use sqllumen_lib::schema_index::search::{SearchConfig, multi_query_search_configured};

use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::schema_index_chunks::{
    TEST_VECTOR_DIMENSION, blend_vec, insert_default_table_chunk, setup_vec_db, unit_vec,
};

#[test]
fn test_search_config_default_uses_updated_retrieval_limits() {
    let config = SearchConfig::default();
    assert_eq!(config.top_k_per_query, 30);
    assert_eq!(config.top_n_results, 20);
}

#[test]
fn test_rrf_multi_query_hit_beats_single_query_top_rank() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    // "users" is close to query vectors 0, 1, 2 (moderate match on each)
    // "orders" is a perfect match for query 0 only
    insert_default_table_chunk(&conn, "users", blend_vec(0, 1, 0.6));
    insert_default_table_chunk(&conn, "orders", unit_vec(0));
    // Add a filler chunk so ranks are meaningful
    insert_default_table_chunk(&conn, "products", unit_vec(3));

    // 3 query vectors — "users" will be hit by all 3, "orders" only by query 0
    let query_vectors = vec![
        unit_vec(0),          // orders=rank1, users=rank2
        unit_vec(1),          // users=rank1
        blend_vec(0, 1, 0.5), // users=rank1, orders=rank2
    ];

    let config = SearchConfig {
        top_k_per_query: 5,
        top_n_results: 10,
        max_fk_chunks: 0,
        lexical_weight: 0.0,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query_vectors,
        },
        &config,
    )
    .expect("search should succeed");

    assert_eq!(
        results
            .iter()
            .map(|result| result.table_name.as_str())
            .collect::<Vec<_>>(),
        vec!["users", "orders", "products"],
        "expected at least 2 results"
    );

    // "users" hit by 3 queries should beat "orders" hit by ~2 queries
    // RRF(users) = 1/(60+1) + 1/(60+1) + 1/(60+2) ≈ higher
    // RRF(orders) = 1/(60+1) + 1/(60+2) ≈ lower
    // The exact ranking depends on the cosine distances, but the multi-hit advantage should dominate
    let users_idx = results
        .iter()
        .position(|result| result.table_name == "users");
    let orders_idx = results
        .iter()
        .position(|result| result.table_name == "orders");
    assert!(users_idx.is_some(), "users should be in results");
    assert!(orders_idx.is_some(), "orders should be in results");

    // Users should rank at or above orders due to RRF accumulation from 3 queries
    assert!(
        users_idx.unwrap() <= orders_idx.unwrap(),
        "users (hit by 3 queries) should rank at or above orders (hit by fewer queries), \
         users_idx={}, orders_idx={}",
        users_idx.unwrap(),
        orders_idx.unwrap()
    );
}

#[test]
fn test_rrf_single_query_preserves_cosine_order() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    // With a single query, RRF degenerates to rank-based ordering which should
    // match cosine distance ordering.
    insert_default_table_chunk(&conn, "best_match", unit_vec(0));
    insert_default_table_chunk(&conn, "medium_match", blend_vec(0, 1, 0.7));
    insert_default_table_chunk(&conn, "poor_match", unit_vec(2));

    let query_vectors = vec![unit_vec(0)];

    let config = SearchConfig {
        top_k_per_query: 5,
        top_n_results: 10,
        max_fk_chunks: 0,
        lexical_weight: 0.0,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query_vectors,
        },
        &config,
    )
    .expect("search should succeed");

    assert_eq!(
        results
            .iter()
            .map(|result| result.table_name.as_str())
            .collect::<Vec<_>>(),
        vec!["best_match", "medium_match", "poor_match"],
        "expected at least 2 results"
    );
    // best_match (cosine=1.0) should be first
    assert_eq!(results[0].table_name, "best_match");
    // medium_match should be second
    assert_eq!(results[1].table_name, "medium_match");
}

#[test]
fn test_rrf_empty_queries_returns_empty() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    insert_default_table_chunk(&conn, "users", unit_vec(0));

    let config = SearchConfig {
        top_k_per_query: 5,
        top_n_results: 10,
        max_fk_chunks: 0,
        lexical_weight: 0.0,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &[],
        },
        &config,
    )
    .expect("search should succeed");

    assert!(
        results.is_empty(),
        "expected empty results for empty queries"
    );
}
