use sqllumen_lib::schema_index::search::{SearchConfig, multi_query_search_configured};
use sqllumen_lib::schema_index::storage;

use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::schema_index_chunks::{
    TEST_VECTOR_DIMENSION, insert_default_table_chunk, setup_vec_db, unit_vec,
};

const DECISIVE_LEXICAL_WEIGHT: f64 = 1.0;

#[test]
fn test_segment_df_table_populated_and_queryable() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    let entries = vec![
        ("id".to_string(), 50usize),
        ("user".to_string(), 3),
        ("order".to_string(), 5),
        ("itinerary".to_string(), 1),
    ];
    storage::replace_segment_df_for_connection(&conn, DEFAULT_CONNECTION_ID, &entries)
        .expect("replace segment df");

    let df = storage::get_segment_df_for_connection(&conn, DEFAULT_CONNECTION_ID)
        .expect("get segment df");
    assert_eq!(df.get("id"), Some(&50));
    assert_eq!(df.get("user"), Some(&3));
    assert_eq!(df.get("itinerary"), Some(&1));
}

#[test]
fn test_idf_downweights_universal_segments() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "order_date", unit_vec(2));
    insert_default_table_chunk(&conn, "created_date", unit_vec(2));
    insert_default_table_chunk(&conn, "update_date", unit_vec(2));
    insert_default_table_chunk(&conn, "itinerary_schedule", unit_vec(2));
    insert_default_table_chunk(&conn, "products", unit_vec(0));

    let entries = vec![
        ("date".to_string(), 3usize),
        ("itinerary".to_string(), 1),
        ("order".to_string(), 2),
        ("created".to_string(), 1),
        ("update".to_string(), 1),
        ("schedule".to_string(), 1),
        ("products".to_string(), 1),
    ];
    storage::replace_segment_df_for_connection(&conn, DEFAULT_CONNECTION_ID, &entries)
        .expect("replace segment df");

    let points_at_products = unit_vec(0);
    let query_vectors = vec![points_at_products];
    let query_texts = vec!["find itinerary date information".to_string()];

    let config = SearchConfig {
        top_k_per_query: 10,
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
    .expect("search");

    let itinerary_result = results
        .iter()
        .find(|result| result.table_name == "itinerary_schedule");
    let order_date_result = results
        .iter()
        .find(|result| result.table_name == "order_date");

    if let (Some(itinerary), Some(order_date)) = (itinerary_result, order_date_result) {
        assert!(
            itinerary.score >= order_date.score,
            "rare segment 'itinerary' (score={}) should score >= common segment 'date' (score={})",
            itinerary.score,
            order_date.score
        );
    }
}

#[test]
fn test_delete_all_chunks_also_clears_segment_df() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    let entries = vec![("user".to_string(), 3usize)];
    storage::replace_segment_df_for_connection(&conn, DEFAULT_CONNECTION_ID, &entries)
        .expect("replace segment df");

    storage::delete_all_chunks(&conn, DEFAULT_CONNECTION_ID).expect("delete all chunks");

    let df = storage::get_segment_df_for_connection(&conn, DEFAULT_CONNECTION_ID)
        .expect("get segment df");
    assert!(
        df.is_empty(),
        "segment DF should be cleared after delete_all_chunks"
    );
}

#[test]
fn test_count_table_chunks() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    assert_eq!(
        storage::count_table_chunks(&conn, DEFAULT_CONNECTION_ID).unwrap(),
        0
    );

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", unit_vec(1));

    assert_eq!(
        storage::count_table_chunks(&conn, DEFAULT_CONNECTION_ID).unwrap(),
        2
    );
}
