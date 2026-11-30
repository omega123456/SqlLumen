use rusqlite::Connection;
use sqllumen_lib::schema_index::search::{
    RetrievalHints, SearchConfig, SearchConfigExt, SearchResult, TableHint, TableRef,
    apply_graph_expansion, multi_query_search, multi_query_search_configured,
    multi_query_search_extended, multi_query_search_with_hints,
};
use sqllumen_lib::schema_index::storage;
use sqllumen_lib::schema_index::types::{ChunkInsert, ChunkType, FkEdge};

use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::DEFAULT_DATABASE;
use crate::common::schema_index_chunks::{
    RRF_SCORE_TOLERANCE, SOLE_HIT_RRF_SCORE, TEST_VECTOR_DIMENSION, TestTableChunk, blend_vec,
    insert_default_table_chunk, insert_table_chunk, setup_vec_db, unit_vec,
};

const GRAPH_WALK_DISABLED: u32 = 0;
const STRONG_FEEDBACK_BOOST: f64 = 1.0;
const VERY_STRONG_FEEDBACK_BOOST: f64 = 2.0;
const ONE_HOP_SCORE_DECAY: f64 = 0.5;
struct FkChunkFixture<'a> {
    connection_id: &'a str,
    db_name: &'a str,
    table_name: &'a str,
    constraint_name: &'a str,
    ref_db_name: &'a str,
    ref_table_name: &'a str,
    embedding: Vec<f32>,
}

fn chunk_keys(results: &[SearchResult]) -> Vec<&str> {
    results
        .iter()
        .map(|result| result.chunk_key.as_str())
        .collect()
}

fn table_names(results: &[SearchResult]) -> Vec<&str> {
    results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect()
}

fn insert_fk_chunk(conn: &Connection, fixture: FkChunkFixture<'_>) -> i64 {
    let FkChunkFixture {
        connection_id,
        db_name,
        table_name,
        constraint_name,
        ref_db_name,
        ref_table_name,
        embedding,
    } = fixture;
    let chunk = ChunkInsert {
        connection_id: connection_id.to_string(),
        chunk_key: format!("fk:{db_name}.{table_name}:{constraint_name}"),
        db_name: db_name.to_string(),
        table_name: table_name.to_string(),
        chunk_type: ChunkType::Fk,
        ddl_text: format!(
            "Table {db_name}.{table_name} has a foreign key referencing {ref_db_name}.{ref_table_name}"
        ),
        ddl_hash: format!("fk_hash_{table_name}_{constraint_name}"),
        model_id: "test-model".to_string(),
        ref_db_name: Some(ref_db_name.to_string()),
        ref_table_name: Some(ref_table_name.to_string()),
        embedding,
        text_for_embedding: None,
        row_count_approx: None,
    };
    storage::insert_chunk(conn, &chunk).expect("insert fk chunk")
}

struct FkEdgeFixture<'a> {
    connection_id: &'a str,
    src_db: &'a str,
    src_tbl: &'a str,
    src_col: &'a str,
    dst_db: &'a str,
    dst_tbl: &'a str,
    dst_col: &'a str,
    constraint_name: &'a str,
}

fn insert_fk_edge(conn: &Connection, fixture: FkEdgeFixture<'_>) {
    let FkEdgeFixture {
        connection_id,
        src_db,
        src_tbl,
        src_col,
        dst_db,
        dst_tbl,
        dst_col,
        constraint_name,
    } = fixture;
    let edge = FkEdge {
        connection_id: connection_id.to_string(),
        src_db: src_db.to_string(),
        src_tbl: src_tbl.to_string(),
        src_col: src_col.to_string(),
        dst_db: dst_db.to_string(),
        dst_tbl: dst_tbl.to_string(),
        dst_col: dst_col.to_string(),
        constraint_name: constraint_name.to_string(),
        on_delete: Some("RESTRICT".to_string()),
        on_update: Some("RESTRICT".to_string()),
    };
    storage::replace_fk_edges_for_table(
        conn,
        &sqllumen_lib::schema_index::storage::IndexedTableRef {
            connection_id,
            db_name: src_db,
            table_name: src_tbl,
        },
        &[edge],
    )
    .expect("insert fk edge");
}

fn insert_conn1_table_chunk(conn: &Connection, qualified_table: &str, embedding: Vec<f32>) -> i64 {
    let (db_name, table_name) = qualified_table
        .split_once('.')
        .expect("qualified table is db.table");
    insert_table_chunk(
        conn,
        TestTableChunk {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name,
            table_name,
            embedding,
        },
    )
}

struct QualifiedForeignKey<'a> {
    from: &'a str,
    to: &'a str,
    constraint_name: &'a str,
}

struct QualifiedColumn<'a> {
    db_name: &'a str,
    table_name: &'a str,
    column_name: &'a str,
}

fn qualified_column(qualified: &str) -> QualifiedColumn<'_> {
    let mut parts = qualified.splitn(3, '.');
    let db_name = parts.next().expect("database name");
    let table_name = parts.next().expect("table name");
    let column_name = parts.next().expect("column name");
    QualifiedColumn {
        db_name,
        table_name,
        column_name,
    }
}

fn insert_conn1_fk_edge(conn: &Connection, foreign_key: QualifiedForeignKey<'_>) {
    let source = qualified_column(foreign_key.from);
    let target = qualified_column(foreign_key.to);
    insert_fk_edge(
        conn,
        FkEdgeFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            src_db: source.db_name,
            src_tbl: source.table_name,
            src_col: source.column_name,
            dst_db: target.db_name,
            dst_tbl: target.table_name,
            dst_col: target.column_name,
            constraint_name: foreign_key.constraint_name,
        },
    );
}

fn insert_conn1_fk_edge_without_rules(conn: &Connection, foreign_key: QualifiedForeignKey<'_>) {
    let source = qualified_column(foreign_key.from);
    let target = qualified_column(foreign_key.to);
    let edge = FkEdge {
        connection_id: DEFAULT_CONNECTION_ID.to_string(),
        src_db: source.db_name.to_string(),
        src_tbl: source.table_name.to_string(),
        src_col: source.column_name.to_string(),
        dst_db: target.db_name.to_string(),
        dst_tbl: target.table_name.to_string(),
        dst_col: target.column_name.to_string(),
        constraint_name: foreign_key.constraint_name.to_string(),
        on_delete: None,
        on_update: None,
    };
    storage::replace_fk_edges_for_table(
        conn,
        &sqllumen_lib::schema_index::storage::IndexedTableRef {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: source.db_name,
            table_name: source.table_name,
        },
        &[edge],
    )
    .unwrap();
}

#[test]
fn test_empty_index_returns_empty() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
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
    assert!(results.is_empty(), "empty index should return no results");
}

#[test]
fn test_empty_queries_returns_empty() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    insert_default_table_chunk(&conn, "users", unit_vec(0));
    let results: Vec<SearchResult> = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &[],
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");
    assert!(results.is_empty(), "empty queries should return no results");
}

#[test]
fn test_single_query_returns_top_k() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", unit_vec(1));
    insert_default_table_chunk(&conn, "products", unit_vec(2));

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

    assert_eq!(
        chunk_keys(&results),
        vec![
            "table:testdb.users",
            "table:testdb.products",
            "table:testdb.orders"
        ]
    );

    assert_eq!(results[0].table_name, "users");
    assert_eq!(results[0].db_name, DEFAULT_DATABASE);
    assert!(
        results[0]
            .ddl_text
            .starts_with("CREATE TABLE `testdb`.`users`"),
        "table search results should expose database-qualified DDL, got: {}",
        results[0].ddl_text
    );
    assert!(
        results[0].score > results.last().unwrap().score,
        "first result should have highest score"
    );
}

#[test]
fn test_multi_query_dedup_keeps_best_score() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", unit_vec(1));

    let query_exact = unit_vec(0);
    let query_blend = blend_vec(0, 1, 0.9);

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &[query_exact, query_blend],
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let users_results: Vec<&SearchResult> = results
        .iter()
        .filter(|result| result.table_name == "users")
        .collect();
    assert_eq!(
        chunk_keys(&results),
        vec!["table:testdb.users", "table:testdb.orders"],
        "users should appear exactly once after dedup"
    );
    assert_eq!(users_results[0].table_name, "users");

    assert!(
        users_results[0].score > 0.01,
        "should have a positive RRF score: got {}",
        users_results[0].score
    );
}

#[test]
fn test_top_n_selection() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "t0", unit_vec(0));
    insert_default_table_chunk(&conn, "t1", unit_vec(1));
    insert_default_table_chunk(&conn, "t2", unit_vec(2));
    insert_default_table_chunk(&conn, "t3", unit_vec(3));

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
            top_n_results: 2,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let table_chunks: Vec<&SearchResult> = results
        .iter()
        .filter(|result| result.chunk_type == "table")
        .collect();
    assert_eq!(
        chunk_keys(&results),
        vec!["table:testdb.t0", "table:testdb.t3"],
        "should have at most 2 table chunks in top-N"
    );
    assert!(table_chunks.iter().all(|chunk| chunk.chunk_type == "table"));
}

#[test]
fn test_fk_fanout_includes_related_fk_chunks() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", unit_vec(1));

    insert_conn1_fk_edge(
        &conn,
        QualifiedForeignKey {
            from: "testdb.orders.user_id",
            to: "testdb.users.id",
            constraint_name: "fk_user_id",
        },
    );

    insert_default_table_chunk(&conn, "order_items", unit_vec(3));
    insert_conn1_fk_edge(
        &conn,
        QualifiedForeignKey {
            from: "testdb.order_items.order_id",
            to: "testdb.orders.id",
            constraint_name: "fk_order_id",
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

    let has_users = results.iter().any(|result| result.table_name == "users");
    let has_orders = results.iter().any(|result| result.table_name == "orders");
    assert!(has_users, "users should be in results");
    assert!(has_orders, "orders should be included via FK edge fan-out");
}

#[test]
fn test_fk_fanout_is_capped() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));

    for index in 0..3 {
        let tbl_name = format!("related_table_{index}");
        insert_default_table_chunk(&conn, &tbl_name, unit_vec(3));
        insert_fk_edge(
            &conn,
            FkEdgeFixture {
                connection_id: DEFAULT_CONNECTION_ID,
                src_db: DEFAULT_DATABASE,
                src_tbl: &tbl_name,
                src_col: "user_id",
                dst_db: DEFAULT_DATABASE,
                dst_tbl: "users",
                dst_col: "id",
                constraint_name: &format!("fk_constraint_{index}"),
            },
        );
    }

    let query = vec![unit_vec(0)];
    let config = SearchConfigExt {
        base: SearchConfig {
            top_k_per_query: 5,
            top_n_results: 1,
            max_fk_chunks: 1,
            lexical_weight: 0.0,
        },
        graph_depth: 1,
        feedback_boost: 0.0,
        hints: RetrievalHints::default(),
    };

    let results = multi_query_search_extended(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        &config,
    )
    .expect("search");

    assert_eq!(results[0].chunk_type, "table");
    assert_eq!(results[0].table_name, "users");

    let fanout_chunks: Vec<&SearchResult> = results
        .iter()
        .filter(|result| result.table_name != "users")
        .collect();
    assert_eq!(
        chunk_keys(&results),
        vec!["table:testdb.users", "table:testdb.related_table_0"],
        "Graph expansion should be capped at max_fk_chunks=1"
    );
    assert!(
        fanout_chunks
            .iter()
            .all(|chunk| chunk.table_name != "users")
    );
}

#[test]
fn test_result_ordering() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", blend_vec(0, 1, 0.7));

    let far_from_query = unit_vec(3);
    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_user_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: far_from_query,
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

    let first_fk_position = results
        .iter()
        .position(|result| result.chunk_type == "fk")
        .unwrap_or(results.len());
    let only_fk_chunks_follow = results[first_fk_position..]
        .iter()
        .all(|result| result.chunk_type == "fk");
    assert!(
        only_fk_chunks_follow,
        "Table chunk found after FK chunk — ordering violated"
    );

    let table_chunks: Vec<&SearchResult> = results
        .iter()
        .filter(|result| result.chunk_type == "table")
        .collect();
    for window in table_chunks.windows(2) {
        assert!(
            window[0].score >= window[1].score,
            "Table chunks should be sorted by score desc: {} >= {}",
            window[0].score,
            window[1].score
        );
    }
}

#[test]
fn test_connection_isolation() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    storage::create_vec_table(&conn, "conn-2", TEST_VECTOR_DIMENSION)
        .expect("create vec table for conn-2");

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: "conn-2",
            db_name: DEFAULT_DATABASE,
            table_name: "secret_table",
            embedding: unit_vec(0),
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

    let has_secret = results
        .iter()
        .any(|result| result.table_name == "secret_table");
    assert!(
        !has_secret,
        "should not return chunks from other connections"
    );

    let has_users = results.iter().any(|result| result.table_name == "users");
    assert!(has_users, "should return chunks for the queried connection");
}

#[test]
fn test_fk_in_top_n_not_duplicated_by_fanout() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));

    let same_direction_as_query = unit_vec(0);
    let fk_id = insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_user_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: same_direction_as_query,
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

    let matching_fk_ids: Vec<i64> = results
        .iter()
        .filter(|result| result.chunk_id == fk_id)
        .map(|result| result.chunk_id)
        .collect();
    assert_eq!(
        matching_fk_ids,
        vec![fk_id],
        "FK chunk in top-N should not be duplicated by fan-out"
    );
}

#[test]
fn test_fk_fanout_includes_fk_for_referenced_table() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "orders", unit_vec(0));

    let far_from_query = unit_vec(3);
    let fk_id = insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_user_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: far_from_query,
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

    let has_fk = results.iter().any(|result| result.chunk_id == fk_id);
    assert!(
        has_fk,
        "FK chunk should be included when its source table is in top-N"
    );
}

#[test]
fn test_sole_hit_scores_rank_one_rrf_regardless_of_distance() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));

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

    assert_eq!(chunk_keys(&results), vec!["table:testdb.users"]);
    let expected_rrf_rank1 = SOLE_HIT_RRF_SCORE;
    assert!(
        (results[0].score - expected_rrf_rank1).abs() < 0.001,
        "exact match RRF score should be ~{:.4}, got {}",
        expected_rrf_rank1,
        results[0].score
    );

    let query_ortho = vec![unit_vec(1)];
    let results_ortho = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query_ortho,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    assert_eq!(chunk_keys(&results_ortho), chunk_keys(&results));
    assert!(
        results_ortho[0].score > 0.0,
        "orthogonal match should still have positive RRF score, got {}",
        results_ortho[0].score
    );

    assert!(
        results[0].score >= results_ortho[0].score,
        "exact match score ({}) should be > orthogonal score ({})",
        results[0].score,
        results_ortho[0].score
    );
}

#[test]
fn test_search_result_fields() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    let chunk_id = insert_conn1_table_chunk(&conn, "mydb.accounts", unit_vec(0));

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

    assert_eq!(chunk_keys(&results), vec!["table:mydb.accounts"]);
    let result = &results[0];
    assert_eq!(result.chunk_id, chunk_id);
    assert_eq!(result.db_name, "mydb");
    assert_eq!(result.table_name, "accounts");
    assert_eq!(result.chunk_type, "table");
    assert_eq!(
        result.ddl_text,
        "CREATE TABLE `mydb`.`accounts` (id INT PRIMARY KEY)"
    );
    assert_eq!(result.ref_db_name, None);
    assert_eq!(result.ref_table_name, None);
    assert!(result.score > 0.0);
}

#[test]
fn test_search_result_serde_round_trip() {
    let result = SearchResult {
        chunk_id: 42,
        chunk_key: "table:mydb.users".to_string(),
        db_name: "mydb".to_string(),
        table_name: "users".to_string(),
        chunk_type: "table".to_string(),
        ddl_text: "CREATE TABLE users (id INT)".to_string(),
        ref_db_name: None,
        ref_table_name: None,
        score: 0.95,
    };

    let json = serde_json::to_string(&result).expect("serialize");
    let deserialized: SearchResult = serde_json::from_str(&json).expect("deserialize");

    assert_eq!(deserialized.chunk_id, 42);
    assert_eq!(deserialized.chunk_key, "table:mydb.users");
    assert_eq!(deserialized.db_name, "mydb");
    assert_eq!(deserialized.table_name, "users");
    assert_eq!(deserialized.chunk_type, "table");
    assert_eq!(deserialized.score, 0.95);
}

#[test]
fn test_search_result_camel_case_serialization() {
    let result = SearchResult {
        chunk_id: 1,
        chunk_key: "table:db.t".to_string(),
        db_name: "db".to_string(),
        table_name: "t".to_string(),
        chunk_type: "table".to_string(),
        ddl_text: "DDL".to_string(),
        ref_db_name: None,
        ref_table_name: None,
        score: 0.5,
    };

    let json = serde_json::to_string(&result).expect("serialize");
    assert!(json.contains("chunkId"));
    assert!(json.contains("chunkKey"));
    assert!(json.contains("dbName"));
    assert!(json.contains("tableName"));
    assert!(json.contains("chunkType"));
    assert!(json.contains("ddlText"));
    assert!(!json.contains("chunk_id"));
}

#[test]
fn test_search_result_debug_and_clone() {
    let result = SearchResult {
        chunk_id: 1,
        chunk_key: "key".to_string(),
        db_name: "db".to_string(),
        table_name: "t".to_string(),
        chunk_type: "table".to_string(),
        ddl_text: "DDL".to_string(),
        ref_db_name: None,
        ref_table_name: None,
        score: 0.9,
    };

    let cloned = result.clone();
    assert_eq!(cloned.chunk_id, result.chunk_id);
    assert_eq!(cloned.score, result.score);

    let debug = format!("{:?}", result);
    assert!(debug.contains("SearchResult"));
}

#[test]
fn test_fk_fanout_dedup_within_fanout() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", blend_vec(0, 1, 0.8));

    let far_from_query = unit_vec(3);
    let fk_id = insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_user_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: far_from_query,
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

    let matching_fk_ids: Vec<i64> = results
        .iter()
        .filter(|result| result.chunk_id == fk_id)
        .map(|result| result.chunk_id)
        .collect();
    assert_eq!(
        matching_fk_ids,
        vec![fk_id],
        "FK chunk should appear exactly once despite being reachable from two tables in top-N"
    );
}

#[test]
fn test_fk_chunks_in_top_n_sorted_after_table_chunks() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));

    let close_to_query = blend_vec(0, 1, 0.9);
    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_user_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: close_to_query,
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

    assert_eq!(
        chunk_keys(&results),
        vec!["table:testdb.users", "fk:testdb.orders:fk_user_id"]
    );

    let first_fk_idx = results.iter().position(|result| result.chunk_type == "fk");
    let last_table_idx = results
        .iter()
        .rposition(|result| result.chunk_type == "table");

    if let (Some(fk_idx), Some(tbl_idx)) = (first_fk_idx, last_table_idx) {
        assert!(
            tbl_idx < fk_idx,
            "All table chunks should come before FK chunks in final results"
        );
    }
}

#[test]
fn test_multi_query_multiple_axes() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", unit_vec(1));
    insert_default_table_chunk(&conn, "products", unit_vec(2));
    insert_default_table_chunk(&conn, "reviews", unit_vec(3));

    let queries = vec![unit_vec(0), unit_vec(2)];
    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &queries,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let has_users = results.iter().any(|result| result.table_name == "users");
    let has_products = results.iter().any(|result| result.table_name == "products");
    assert!(has_users, "should find 'users' near query axis 0");
    assert!(has_products, "should find 'products' near query axis 2");
}

#[test]
fn test_query_text_boosts_exact_table_name_matches() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "sykes_reservations.itinerary", blend_vec(0, 3, 0.8));
    insert_conn1_table_chunk(
        &conn,
        "sykes_reservations.itinerary_date_history",
        blend_vec(0, 3, 0.8),
    );
    insert_conn1_table_chunk(&conn, "sykes_portal.session_rfx", unit_vec(1));

    let query_vectors = vec![unit_vec(0), unit_vec(1)];
    let query_texts = vec![
        "SELECT * FROM itinerary i JOIN session s ON i.itinerary_id = s.itinerary_id".to_string(),
        "SELECT brand_id FROM rfx WHERE brand_id = 331".to_string(),
    ];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vectors,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let itinerary_index = results
        .iter()
        .position(|result| result.table_name == "itinerary" && result.chunk_type == "table")
        .expect("itinerary should be present via lexical boost");

    let history_index = results
        .iter()
        .position(|result| {
            result.table_name == "itinerary_date_history" && result.chunk_type == "table"
        })
        .expect("itinerary_date_history should be present");

    assert!(
        itinerary_index < history_index,
        "exact table match should outrank partial itinerary match"
    );
}

#[test]
fn test_query_text_boost_prefers_schema_qualified_exact_match() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "sales.orders", blend_vec(0, 1, 0.5));
    insert_conn1_table_chunk(&conn, "support.orders", blend_vec(0, 1, 0.5));

    let query_vectors = vec![unit_vec(0)];
    let query_texts = vec!["SELECT * FROM sales.orders".to_string()];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vectors,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let sales_index = results
        .iter()
        .position(|result| result.db_name == "sales" && result.table_name == "orders")
        .expect("sales.orders should be present");
    let support_index = results
        .iter()
        .position(|result| result.db_name == "support" && result.table_name == "orders")
        .expect("support.orders should be present");

    assert!(
        sales_index < support_index,
        "schema-qualified match should outrank same-named tables in other databases"
    );
}

#[test]
fn test_query_text_boosts_segment_matches_for_related_table_names() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(
        &conn,
        "sykes_reservations.itinerary_date_history",
        unit_vec(2),
    );
    insert_conn1_table_chunk(&conn, "sykes_reservations.booking_history", unit_vec(0));

    let query_vectors = vec![unit_vec(0)];
    let query_texts = vec!["find rows from itinerary linked to session".to_string()];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vectors,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    assert!(
        results
            .iter()
            .any(|result| result.table_name == "itinerary_date_history"
                && result.chunk_type == "table"),
        "segment match should surface related itinerary table names"
    );
}

#[test]
fn test_top_n_with_fk_only_knn_results() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "orders", unit_vec(3));
    insert_default_table_chunk(&conn, "items", unit_vec(3));

    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_user_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: unit_vec(0),
        },
    );
    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "items",
            constraint_name: "fk_order_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "orders",
            embedding: unit_vec(1),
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

    assert!(!results.is_empty(), "should have some results");
    assert_eq!(
        results[0].chunk_type, "fk",
        "without enrichment, FK chunk should be first when it's the best KNN hit"
    );
    assert!(
        results.iter().any(|result| result.chunk_type == "fk"),
        "FK chunks should be in results"
    );
}

#[test]
fn test_query_text_boost_prefers_schema_qualified_tokens_without_sql_keywords() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "sales.orders", blend_vec(0, 1, 0.5));
    insert_conn1_table_chunk(&conn, "support.orders", blend_vec(0, 1, 0.5));

    let query_vectors = vec![unit_vec(0)];
    let query_texts = vec!["sales.orders revenue total".to_string()];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vectors,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 5,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    let sales_index = results
        .iter()
        .position(|result| result.db_name == "sales" && result.table_name == "orders")
        .expect("sales.orders should be present");
    let support_index = results
        .iter()
        .position(|result| result.db_name == "support" && result.table_name == "orders")
        .expect("support.orders should be present");

    assert!(
        sales_index < support_index,
        "database-qualified token should outrank same-named tables in other databases"
    );
}

#[test]
fn test_single_chunk_single_query() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "solo", unit_vec(0));

    let query = vec![unit_vec(0)];
    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 1,
            top_n_results: 1,
            max_foreign_key_chunks: 0,
        },
    )
    .expect("search should succeed");

    assert_eq!(chunk_keys(&results), vec!["table:testdb.solo"]);
    assert_eq!(results[0].table_name, "solo");
    let expected_rrf = SOLE_HIT_RRF_SCORE;
    assert!(
        (results[0].score - expected_rrf).abs() < 0.001,
        "exact match should have RRF score ~{:.4}, got {}",
        expected_rrf,
        results[0].score
    );
}

#[test]
fn test_fk_fanout_cap_zero() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));
    insert_default_table_chunk(&conn, "orders", blend_vec(0, 1, 0.8));
    insert_default_table_chunk(&conn, "products", blend_vec(0, 2, 0.7));

    for index in 0..5 {
        let orthogonal_to_query = unit_vec(3);
        insert_fk_chunk(
            &conn,
            FkChunkFixture {
                connection_id: DEFAULT_CONNECTION_ID,
                db_name: DEFAULT_DATABASE,
                table_name: &format!("related_{index}"),
                constraint_name: &format!("fk_{index}"),
                ref_db_name: DEFAULT_DATABASE,
                ref_table_name: "users",
                embedding: orthogonal_to_query,
            },
        );
    }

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
            top_n_results: 3,
            max_foreign_key_chunks: 0,
        },
    )
    .expect("search should succeed");

    let fk_fanout: Vec<&SearchResult> = results
        .iter()
        .filter(|result| result.chunk_type == "fk" && result.score == 0.0)
        .collect();
    assert!(
        fk_fanout.is_empty(),
        "With max_fk_chunks=0, no FK fan-out chunks should appear, got {}",
        fk_fanout.len()
    );
}

#[test]
fn test_multiple_fk_chunks_same_table_pair() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "users", unit_vec(0));

    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_user_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: unit_vec(3),
        },
    );
    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: DEFAULT_DATABASE,
            table_name: "orders",
            constraint_name: "fk_manager_id",
            ref_db_name: DEFAULT_DATABASE,
            ref_table_name: "users",
            embedding: unit_vec(3),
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

    let fk_chunks: Vec<&SearchResult> = results
        .iter()
        .filter(|result| result.chunk_type == "fk")
        .collect();
    assert_eq!(
        chunk_keys(&results),
        vec![
            "table:testdb.users",
            "fk:testdb.orders:fk_manager_id",
            "fk:testdb.orders:fk_user_id"
        ],
        "Both FK constraints should be in results via fan-out"
    );
    assert!(fk_chunks.iter().all(|chunk| chunk.chunk_type == "fk"));
}

#[test]
fn test_knn_returns_results_but_connection_filter_removes_them() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    storage::create_vec_table(&conn, "conn-2", TEST_VECTOR_DIMENSION)
        .expect("create vec table for conn-2");

    insert_table_chunk(
        &conn,
        TestTableChunk {
            connection_id: "conn-2",
            db_name: DEFAULT_DATABASE,
            table_name: "users",
            embedding: unit_vec(0),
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

    assert!(results.is_empty(), "conn-1 should have no results");
}

#[test]
fn test_top_k_per_query_limit() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_default_table_chunk(&conn, "t0", unit_vec(0));
    insert_default_table_chunk(&conn, "t1", blend_vec(0, 1, 0.9));
    insert_default_table_chunk(&conn, "t2", blend_vec(0, 1, 0.8));
    insert_default_table_chunk(&conn, "t3", blend_vec(0, 1, 0.7));

    let query = vec![unit_vec(0)];
    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 2,
            top_n_results: 10,
            max_foreign_key_chunks: 20,
        },
    )
    .expect("search should succeed");

    assert_eq!(
        chunk_keys(&results),
        vec!["table:testdb.t0", "table:testdb.t1"],
        "top_k_per_query=2 should limit results to at most 2"
    );
}

#[test]
fn extended_search_applies_hint_boost_to_reorder_results() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.users", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.orders", blend_vec(0, 1, 0.95));

    let query = vec![unit_vec(0)];
    let config = SearchConfigExt {
        base: SearchConfig {
            top_k_per_query: 10,
            top_n_results: 10,
            max_fk_chunks: 30,
            lexical_weight: 0.0,
        },
        graph_depth: GRAPH_WALK_DISABLED,
        feedback_boost: STRONG_FEEDBACK_BOOST,
        hints: RetrievalHints {
            recent_tables: vec![TableHint {
                db_name: "db1".to_string(),
                table_name: "orders".to_string(),
                weight: 1.0,
            }],
            editor_tables: vec![],
            accepted_tables: vec![],
        },
    };

    let results = multi_query_search_extended(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        &config,
    )
    .expect("extended search");

    assert_eq!(
        chunk_keys(&results),
        vec!["table:db1.orders", "table:db1.users"]
    );
    assert_eq!(results[0].table_name, "orders");
}

#[test]
fn extended_search_graph_walk_adds_related_tables() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.A", unit_vec(0));
    let far_from_query = unit_vec(2);
    insert_conn1_table_chunk(&conn, "db1.B", far_from_query);

    insert_conn1_fk_edge_without_rules(
        &conn,
        QualifiedForeignKey {
            from: "db1.A.id",
            to: "db1.B.a_id",
            constraint_name: "fk_A_B",
        },
    );

    let query = vec![unit_vec(0)];
    let config = SearchConfigExt {
        base: SearchConfig {
            top_k_per_query: 10,
            top_n_results: 10,
            max_fk_chunks: 30,
            lexical_weight: 0.0,
        },
        graph_depth: 1,
        feedback_boost: 0.0,
        hints: RetrievalHints::default(),
    };

    let results = multi_query_search_extended(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        &config,
    )
    .expect("extended search with graph walk");

    let names: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert!(names.contains(&"A"), "A should be in results");
    assert!(names.contains(&"B"), "B should be added by graph walk");

    let result_b = results
        .iter()
        .find(|result| result.table_name == "B")
        .unwrap();
    let result_a = results
        .iter()
        .find(|result| result.table_name == "A")
        .unwrap();
    assert!(
        result_b.score < result_a.score,
        "B's graph-walk score should be less than A's direct score"
    );
}

#[test]
fn extended_search_editor_tables_become_graph_seeds() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.X", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.Y", unit_vec(2));
    insert_conn1_table_chunk(&conn, "db1.Z", unit_vec(3));

    insert_conn1_fk_edge_without_rules(
        &conn,
        QualifiedForeignKey {
            from: "db1.Y.id",
            to: "db1.Z.y_id",
            constraint_name: "fk_Y_Z",
        },
    );

    let query = vec![unit_vec(0)];
    let config = SearchConfigExt {
        base: SearchConfig {
            top_k_per_query: 10,
            top_n_results: 10,
            max_fk_chunks: 30,
            lexical_weight: 0.0,
        },
        graph_depth: 1,
        feedback_boost: 0.15,
        hints: RetrievalHints {
            recent_tables: vec![],
            editor_tables: vec![TableRef {
                db_name: "db1".to_string(),
                table_name: "Y".to_string(),
            }],
            accepted_tables: vec![],
        },
    };

    let results = multi_query_search_extended(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        &config,
    )
    .expect("extended search with editor tables as seeds");

    let names: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert!(
        names.contains(&"Z"),
        "Z should be reachable via editor table Y's graph walk"
    );
}

#[test]
fn extended_search_empty_vectors_returns_empty() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    let config = SearchConfigExt::default();
    let results = multi_query_search_extended(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &[],
        },
        &config,
    )
    .unwrap();
    assert!(results.is_empty());
}

#[test]
fn extended_search_with_accepted_tables_boost() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.alpha", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.beta", blend_vec(0, 1, 0.95));

    let query = vec![unit_vec(0)];
    let config = SearchConfigExt {
        base: SearchConfig {
            top_k_per_query: 10,
            top_n_results: 10,
            max_fk_chunks: 30,
            lexical_weight: 0.0,
        },
        graph_depth: 0,
        feedback_boost: VERY_STRONG_FEEDBACK_BOOST,
        hints: RetrievalHints {
            recent_tables: vec![],
            editor_tables: vec![],
            accepted_tables: vec![TableHint {
                db_name: "db1".to_string(),
                table_name: "beta".to_string(),
                weight: 1.0,
            }],
        },
    };

    let results = multi_query_search_extended(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query,
        },
        &config,
    )
    .unwrap();
    assert_eq!(
        chunk_keys(&results),
        vec!["table:db1.beta", "table:db1.alpha"]
    );
    assert_eq!(results[0].table_name, "beta");
}

#[test]
fn lexical_direct_table_match_boosts_score() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.users", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.orders", blend_vec(0, 1, 0.9));

    let query_texts = vec!["SELECT * FROM orders".to_string()];
    let points_at_users = unit_vec(0);
    let query_vecs = vec![points_at_users];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let order_pos = results
        .iter()
        .position(|result| result.table_name == "orders");
    assert!(order_pos.is_some(), "orders should appear in results");
}

#[test]
fn lexical_qualified_identifier_match() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.customers", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.products", blend_vec(0, 1, 0.8));

    let query_texts = vec!["SELECT * FROM db1.products JOIN db1.customers ON true".to_string()];
    let points_at_customers = unit_vec(0);
    let query_vecs = vec![points_at_customers];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let names: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert!(names.contains(&"customers"), "customers should appear");
    assert!(names.contains(&"products"), "products should appear");
}

#[test]
fn lexical_identifier_token_segment_match() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.user_profiles", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.order_items", unit_vec(1));

    let query_texts = vec!["show me profiles data".to_string()];
    let equidistant_from_both_tables = blend_vec(0, 1, 0.5);
    let query_vecs = vec![equidistant_from_both_tables];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let profile_pos = results
        .iter()
        .position(|result| result.table_name == "user_profiles");
    assert!(
        profile_pos.is_some(),
        "user_profiles should appear via segment match"
    );
}

#[test]
fn lexical_boost_with_fk_enrichment() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.orders", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.customers", unit_vec(1));
    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: "db1",
            table_name: "orders",
            constraint_name: "fk_orders_customers",
            ref_db_name: "db1",
            ref_table_name: "customers",
            embedding: blend_vec(0, 1, 0.5),
        },
    );
    insert_conn1_fk_edge(
        &conn,
        QualifiedForeignKey {
            from: "db1.orders.customer_id",
            to: "db1.customers.id",
            constraint_name: "fk_orders_customers",
        },
    );

    let query_texts = vec!["SELECT * FROM orders".to_string()];
    let query_vecs = vec![unit_vec(0)];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let names: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert!(names.contains(&"orders"), "orders should appear");
    assert!(
        names.contains(&"customers"),
        "customers should appear via FK fan-out"
    );
}

#[test]
fn lexical_dotted_identifier_in_natural_text() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "mydb.accounts", unit_vec(0));
    insert_conn1_table_chunk(&conn, "mydb.transactions", unit_vec(1));

    let query_texts = vec!["look up mydb.accounts balance".to_string()];
    let points_away_from_accounts = unit_vec(1);
    let query_vecs = vec![points_away_from_accounts];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let has_accounts = results.iter().any(|result| result.table_name == "accounts");
    assert!(
        has_accounts,
        "accounts should appear via lexical dotted identifier match"
    );
}

fn seed_abc_fk_chain(conn: &Connection) {
    insert_conn1_table_chunk(conn, "db1.A", unit_vec(0));
    insert_conn1_table_chunk(conn, "db1.B", unit_vec(1));
    insert_conn1_table_chunk(conn, "db1.C", unit_vec(2));
    insert_conn1_fk_edge(
        conn,
        QualifiedForeignKey {
            from: "db1.A.b_id",
            to: "db1.B.id",
            constraint_name: "fk_a_b",
        },
    );
    insert_conn1_fk_edge(
        conn,
        QualifiedForeignKey {
            from: "db1.B.c_id",
            to: "db1.C.id",
            constraint_name: "fk_b_c",
        },
    );
}

#[test]
fn extended_search_graph_walk_with_lexical_and_hints() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    seed_abc_fk_chain(&conn);

    let query_texts = vec!["SELECT * FROM A".to_string()];
    let query_vecs = vec![unit_vec(0)];

    let config = SearchConfigExt {
        base: SearchConfig {
            top_k_per_query: 10,
            top_n_results: 10,
            max_fk_chunks: 30,
            lexical_weight: 0.3,
        },
        graph_depth: 2,
        feedback_boost: 0.5,
        hints: RetrievalHints {
            recent_tables: vec![TableHint {
                db_name: "db1".to_string(),
                table_name: "B".to_string(),
                weight: 0.8,
            }],
            editor_tables: vec![],
            accepted_tables: vec![],
        },
    };

    let results = multi_query_search_extended(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        &config,
    )
    .unwrap();

    let names = table_names(&results);
    assert!(names.contains(&"A"), "A should appear as direct match");
    let graph_walk_reached_a_neighbour = names.contains(&"B") || names.contains(&"C");
    assert!(
        graph_walk_reached_a_neighbour,
        "Graph walk should bring in B or C"
    );
}

#[test]
fn fk_chunk_in_knn_triggers_enrichment_with_referenced_table() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.orders", unit_vec(1));
    insert_conn1_table_chunk(&conn, "db1.customers", unit_vec(2));
    let closest_to_query = unit_vec(0);
    insert_fk_chunk(
        &conn,
        FkChunkFixture {
            connection_id: DEFAULT_CONNECTION_ID,
            db_name: "db1",
            table_name: "orders",
            constraint_name: "fk_orders_customers",
            ref_db_name: "db1",
            ref_table_name: "customers",
            embedding: closest_to_query,
        },
    );

    let matches_fk_chunk_first = unit_vec(0);
    let query_vecs = vec![matches_fk_chunk_first];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let names: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert!(
        names.contains(&"orders"),
        "orders table should be enriched from FK chunk"
    );
    assert!(
        names.contains(&"customers"),
        "customers table should be enriched from FK ref"
    );
}

#[test]
fn lexical_boost_backtick_qualified_identifier() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "sales.invoices", unit_vec(0));
    insert_conn1_table_chunk(&conn, "sales.payments", unit_vec(1));

    let query_texts = vec!["SELECT * FROM `sales`.`invoices`".to_string()];
    let points_at_payments = unit_vec(1);
    let query_vecs = vec![points_at_payments];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let has_invoices = results.iter().any(|result| result.table_name == "invoices");
    assert!(
        has_invoices,
        "invoices should appear via backtick-qualified lexical match"
    );
}

#[test]
fn search_with_multiple_query_texts_and_vectors() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.users", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.orders", unit_vec(1));
    insert_conn1_table_chunk(&conn, "db1.products", unit_vec(2));

    let query_texts = vec![
        "show me users".to_string(),
        "SELECT * FROM products".to_string(),
    ];
    let query_vecs = vec![unit_vec(0), unit_vec(2)];

    let results = multi_query_search(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        sqllumen_lib::schema_index::search::SearchLimits {
            top_k_per_query: 10,
            top_n_results: 10,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let names: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert!(names.contains(&"users"), "users should appear");
    assert!(names.contains(&"products"), "products should appear");
}

#[test]
fn configured_search_with_zero_lexical_weight() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.items", unit_vec(0));

    let query_texts = vec!["SELECT * FROM items".to_string()];
    let query_vecs = vec![unit_vec(0)];

    let config = SearchConfig {
        top_k_per_query: 10,
        top_n_results: 10,
        max_fk_chunks: 30,
        lexical_weight: 0.0,
    };

    let results = multi_query_search_configured(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query_vecs,
        },
        &config,
    )
    .unwrap();

    assert!(
        !results.is_empty(),
        "should return results even with zero lexical weight"
    );
    assert_eq!(results[0].table_name, "items");
}

#[test]
fn with_hints_applies_feedback_boost() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.users", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.orders", unit_vec(1));

    let slightly_closer_to_users = blend_vec(0, 1, 0.6);
    let query = vec![slightly_closer_to_users];
    let query_texts = vec!["find users".to_string()];

    let config = SearchConfigExt {
        base: SearchConfig {
            top_k_per_query: 10,
            top_n_results: 10,
            max_fk_chunks: 30,
            lexical_weight: 0.0,
        },
        graph_depth: 0,
        feedback_boost: 1.0,
        hints: RetrievalHints {
            recent_tables: vec![],
            editor_tables: vec![],
            accepted_tables: vec![TableHint {
                db_name: "db1".to_string(),
                table_name: "orders".to_string(),
                weight: 1.0,
            }],
        },
    };

    let results = multi_query_search_with_hints(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &query_texts,
            query_vectors: &query,
        },
        &config,
    )
    .unwrap();

    assert!(!results.is_empty());
    assert_eq!(results[0].table_name, "orders");
}

#[test]
fn with_hints_empty_results() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    let config = SearchConfigExt::default();
    let results = multi_query_search_with_hints(
        &conn,
        &sqllumen_lib::schema_index::search::SearchQueries {
            connection_id: DEFAULT_CONNECTION_ID,
            query_texts: &[],
            query_vectors: &[],
        },
        &config,
    )
    .unwrap();
    assert!(results.is_empty());
}

#[test]
fn apply_graph_expansion_adds_related_tables() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);

    insert_conn1_table_chunk(&conn, "db1.users", unit_vec(0));
    insert_conn1_table_chunk(&conn, "db1.orders", unit_vec(1));
    insert_conn1_table_chunk(&conn, "db1.products", unit_vec(2));

    storage::replace_fk_edges_for_connection(
        &conn,
        DEFAULT_CONNECTION_ID,
        &[FkEdge {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            src_db: "db1".to_string(),
            src_tbl: "orders".to_string(),
            src_col: "user_id".to_string(),
            dst_db: "db1".to_string(),
            dst_tbl: "users".to_string(),
            dst_col: "id".to_string(),
            constraint_name: "fk_orders_users".to_string(),
            on_delete: Some("CASCADE".to_string()),
            on_update: Some("RESTRICT".to_string()),
        }],
    )
    .unwrap();

    let users_seed_score = 0.9;
    let initial = vec![SearchResult {
        chunk_id: 1,
        chunk_key: "table:db1.users".to_string(),
        db_name: "db1".to_string(),
        table_name: "users".to_string(),
        chunk_type: "table".to_string(),
        ddl_text: "CREATE TABLE users (id INT)".to_string(),
        ref_db_name: None,
        ref_table_name: None,
        score: users_seed_score,
    }];

    let results = apply_graph_expansion(
        &conn,
        initial,
        &sqllumen_lib::schema_index::search::GraphExpansion {
            connection_id: DEFAULT_CONNECTION_ID,
            graph_depth: 2,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();

    let names: Vec<&str> = results
        .iter()
        .map(|result| result.table_name.as_str())
        .collect();
    assert!(names.contains(&"users"));
    assert!(names.contains(&"orders"));
    let orders_result = results
        .iter()
        .find(|result| result.table_name == "orders")
        .unwrap();
    let expected_orders_score = users_seed_score * ONE_HOP_SCORE_DECAY;
    assert!((orders_result.score - expected_orders_score).abs() < RRF_SCORE_TOLERANCE);
}

#[test]
fn apply_graph_expansion_zero_depth_noop() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    insert_conn1_table_chunk(&conn, "db1.users", unit_vec(0));

    let initial = vec![SearchResult {
        chunk_id: 1,
        chunk_key: "table:db1.users".to_string(),
        db_name: "db1".to_string(),
        table_name: "users".to_string(),
        chunk_type: "table".to_string(),
        ddl_text: "CREATE TABLE users (id INT)".to_string(),
        ref_db_name: None,
        ref_table_name: None,
        score: 0.9,
    }];

    let results = apply_graph_expansion(
        &conn,
        initial.clone(),
        &sqllumen_lib::schema_index::search::GraphExpansion {
            connection_id: DEFAULT_CONNECTION_ID,
            graph_depth: 0,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();
    assert_eq!(chunk_keys(&results), chunk_keys(&initial));
}

#[test]
fn apply_graph_expansion_empty_results() {
    let conn = setup_vec_db(TEST_VECTOR_DIMENSION);
    let results = apply_graph_expansion(
        &conn,
        vec![],
        &sqllumen_lib::schema_index::search::GraphExpansion {
            connection_id: DEFAULT_CONNECTION_ID,
            graph_depth: 2,
            max_foreign_key_chunks: 30,
        },
    )
    .unwrap();
    assert!(results.is_empty());
}
