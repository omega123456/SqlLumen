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

    insert_default_table_chunk(&conn, "users", blend_vec(0, 1, 0.6));
    insert_default_table_chunk(&conn, "orders", unit_vec(0));
    insert_default_table_chunk(&conn, "products", unit_vec(3));

    let hits_orders_then_users = unit_vec(0);
    let hits_users_only = unit_vec(1);
    let hits_users_then_orders = blend_vec(0, 1, 0.5);
    let query_vectors = vec![
        hits_orders_then_users,
        hits_users_only,
        hits_users_then_orders,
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

    let users_idx = results
        .iter()
        .position(|result| result.table_name == "users");
    let orders_idx = results
        .iter()
        .position(|result| result.table_name == "orders");
    assert!(users_idx.is_some(), "users should be in results");
    assert!(orders_idx.is_some(), "orders should be in results");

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
    assert_eq!(results[0].table_name, "best_match");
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
