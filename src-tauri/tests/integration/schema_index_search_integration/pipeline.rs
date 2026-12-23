use crate::common::log_capture::LogCaptureGuard;
use sqllumen_lib::schema_index::search::SearchQueries;

use super::{
    Connection, DEFAULT_CONNECTION_ID, SearchConfig, SearchResult, TEST_VECTOR_DIMENSION,
    blend_vec, chunk_keys, insert_conn1_table_chunk, insert_default_table_chunk,
    multi_query_search_configured, setup_vec_db, unit_vec,
};

const PRIMARY_AXIS: usize = 0;
const SECONDARY_AXIS: usize = 1;
const STRONG_MATCH_WEIGHT: f32 = 0.8;
const WEAKER_MATCH_WEIGHT: f32 = 0.6;
const SALES_ORDERS: &str = "sales.orders";
const SUPPORT_ORDERS: &str = "support.orders";
const SALES_SHIPMENTS: &str = "sales.shipments";
const QUALIFIED_ORDER_QUERY: &str = "SELECT id FROM support.orders";
const REMOVED_TABLE: &str = "retired_orders";
const NEAREST_LIVE_TABLE: &str = "orders";
const NEXT_LIVE_TABLE: &str = "shipments";
const DELETE_CHUNK_ONLY: &str = "DELETE FROM schema_index_chunks WHERE id = ?1";
const EXPECTED: &str = include_str!("../../fixtures/schema_index_search/ranking.json");

#[derive(serde::Deserialize)]
struct ExpectedRanking {
    near_score_duplicates: Vec<String>,
    distinct_score_matches: Vec<String>,
    before_chunk_removal: Vec<String>,
    after_chunk_removal: Vec<String>,
    ranked_search_diagnostics: Vec<String>,
}

fn search(conn: &Connection, query_texts: &[String]) -> Vec<SearchResult> {
    multi_query_search_configured(
        conn,
        &SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts,
            query_vectors: &[unit_vec(PRIMARY_AXIS)],
        },
        &SearchConfig::default(),
    )
    .expect("search schema index")
}

#[test]
fn cross_database_duplicates_are_skipped_only_when_scores_are_close() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    let expected: ExpectedRanking = serde_json::from_str(EXPECTED).expect("load expected ranking");

    insert_conn1_table_chunk(&conn, SALES_ORDERS, unit_vec(PRIMARY_AXIS));
    insert_conn1_table_chunk(
        &conn,
        SUPPORT_ORDERS,
        blend_vec(PRIMARY_AXIS, SECONDARY_AXIS, STRONG_MATCH_WEIGHT),
    );
    insert_conn1_table_chunk(
        &conn,
        SALES_SHIPMENTS,
        blend_vec(PRIMARY_AXIS, SECONDARY_AXIS, WEAKER_MATCH_WEIGHT),
    );

    let semantic_only = search(&conn, &[]);
    assert_eq!(chunk_keys(&semantic_only), expected.near_score_duplicates);

    let diagnostics = LogCaptureGuard::start();
    let qualified_match = search(&conn, &[QUALIFIED_ORDER_QUERY.to_string()]);
    assert_eq!(
        chunk_keys(&qualified_match),
        expected.distinct_score_matches
    );
    let captured = diagnostics.contents();
    for message in expected.ranked_search_diagnostics {
        assert!(captured.contains(&message), "{captured}");
    }
}

#[test]
fn a_ranked_vector_without_a_chunk_does_not_hide_live_matches() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    let expected: ExpectedRanking = serde_json::from_str(EXPECTED).expect("load expected ranking");

    let removed_chunk = insert_default_table_chunk(&conn, REMOVED_TABLE, unit_vec(PRIMARY_AXIS));
    insert_default_table_chunk(
        &conn,
        NEAREST_LIVE_TABLE,
        blend_vec(PRIMARY_AXIS, SECONDARY_AXIS, STRONG_MATCH_WEIGHT),
    );
    insert_default_table_chunk(
        &conn,
        NEXT_LIVE_TABLE,
        blend_vec(PRIMARY_AXIS, SECONDARY_AXIS, WEAKER_MATCH_WEIGHT),
    );

    let before_removal = search(&conn, &[]);
    assert_eq!(chunk_keys(&before_removal), expected.before_chunk_removal);

    conn.execute(DELETE_CHUNK_ONLY, [removed_chunk])
        .expect("delete chunk metadata without deleting its vector");

    let after_removal = search(&conn, &[]);
    assert_eq!(chunk_keys(&after_removal), expected.after_chunk_removal);
}
