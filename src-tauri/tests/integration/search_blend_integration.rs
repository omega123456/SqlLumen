use sqllumen_lib::schema_index::search::{SearchConfig, multi_query_search_configured};

use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::DEFAULT_DATABASE;
use crate::common::schema_index_chunks::{
    TEST_VECTOR_DIMENSION, TestTableChunk, blend_vec, insert_table_chunk, setup_vec_db, unit_vec,
};

const LEXICAL_WEIGHT_OFF: f64 = 0.0;
const DECISIVE_LEXICAL_WEIGHT: f64 = 1.0;

#[test]
fn test_cosine_beats_low_lexical_on_nl_queries() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "users",
            embedding: unit_vec(3),
        },
    );
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "accounts",
            embedding: unit_vec(0),
        },
    );

    let query_vectors = vec![unit_vec(0)];
    let query_texts = vec!["show me the users table".to_string()];

    let config = SearchConfig {
        top_k_per_query: 5,
        top_n_results: 10,
        max_fk_chunks: 0,
        lexical_weight: LEXICAL_WEIGHT_OFF,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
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
        vec!["accounts", "users"]
    );
    assert_eq!(results[0].table_name, "accounts");
}

#[test]
fn test_direct_from_table_wins_with_decisive_lexical_weight() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            embedding: unit_vec(3),
        },
    );
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "products",
            embedding: blend_vec(0, 1, 0.3),
        },
    );

    let query_vectors = vec![unit_vec(0)];
    let query_texts = vec!["SELECT * FROM orders WHERE total > 100".to_string()];

    let config = SearchConfig {
        top_k_per_query: 5,
        top_n_results: 10,
        max_fk_chunks: 0,
        lexical_weight: DECISIVE_LEXICAL_WEIGHT,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vectors,
        },
        &config,
    )
    .expect("search should succeed");

    let orders_idx = results
        .iter()
        .position(|result| result.table_name == "orders");
    assert!(orders_idx.is_some(), "orders should be in results");
    assert_eq!(
        results[0].table_name, "orders",
        "FROM orders should rank first with high lexical weight"
    );
}

#[test]
fn test_blended_score_is_additive_not_overwriting() {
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
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            embedding: blend_vec(0, 1, 0.95),
        },
    );

    let query_vectors = vec![unit_vec(0)];
    let query_texts = vec!["SELECT * FROM users".to_string()];

    let config = SearchConfig {
        top_k_per_query: 5,
        top_n_results: 10,
        max_fk_chunks: 0,
        lexical_weight: 0.2,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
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
        vec!["users", "orders"]
    );
    assert_eq!(results[0].table_name, "users");
    assert!(results[0].score > results[1].score);
}

#[test]
fn test_lexical_weight_zero_means_pure_cosine() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "users",
            embedding: unit_vec(3),
        },
    );
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "accounts",
            embedding: unit_vec(0),
        },
    );

    let query_vectors = vec![unit_vec(0)];
    let query_texts = vec!["SELECT * FROM users".to_string()];

    let config = SearchConfig {
        top_k_per_query: 5,
        top_n_results: 10,
        max_fk_chunks: 0,
        lexical_weight: LEXICAL_WEIGHT_OFF,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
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
        vec!["accounts", "users"]
    );
    assert_eq!(results[0].table_name, "accounts");
}
