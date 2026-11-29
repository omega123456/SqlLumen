//! Integration tests for the LLM-based re-ranking module.
//!
//! Tests the parsing and reordering logic without a real LLM endpoint.

use crate::common::DEFAULT_DATABASE;
use crate::common::mock_http::{json_response, post_route};
use sqllumen_lib::schema_index::rerank::{parse_rerank_response, reorder_by_ids};
use sqllumen_lib::schema_index::search::SearchResult;
use wiremock::MockServer;
use wiremock::matchers::body_partial_json;

fn make_result(chunk_id: i64, table_name: &str, score: f64) -> SearchResult {
    SearchResult {
        chunk_id,
        chunk_key: format!("table:testdb.{table_name}"),
        db_name: DEFAULT_DATABASE.to_string(),
        table_name: table_name.to_string(),
        chunk_type: "table".to_string(),
        ddl_text: format!("CREATE TABLE `{table_name}` (id INT)"),
        ref_db_name: None,
        ref_table_name: None,
        score,
    }
}

// We test the reorder_by_ids and parse logic indirectly through rerank_with_llm
// by using a mock HTTP server. For unit-level testing, we test the public API
// with timeout scenarios.

#[tokio::test]
async fn test_rerank_empty_candidates() {
    let client = sqllumen_lib::http_client();
    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend { endpoint: "http://localhost:99999", model: // unreachable
        "test-model" },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates: vec![],
            question: "test question",
        },
    )
    .await;
    assert!(results.is_empty());
}

#[tokio::test]
async fn test_rerank_timeout_fallback() {
    // Use a non-routable address to trigger timeout
    let client = sqllumen_lib::http_client_builder()
        .timeout(std::time::Duration::from_millis(100))
        .build()
        .unwrap();

    let candidates = vec![make_result(1, "users", 0.9), make_result(2, "orders", 0.8)];

    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend { endpoint: "http://192.0.2.1:1", model: // non-routable (RFC 5737)
        "test-model" },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates: candidates.clone(),
            question: "find user orders",
        },
    )
    .await;

    // Should fall back to original order
    assert_eq!(results.len(), 2);
    assert_eq!(results[0].chunk_id, 1);
    assert_eq!(results[1].chunk_id, 2);
}

#[tokio::test]
async fn test_rerank_invalid_endpoint_fallback() {
    let client = sqllumen_lib::http_client();

    let candidates = vec![
        make_result(1, "users", 0.9),
        make_result(2, "orders", 0.8),
        make_result(3, "products", 0.7),
    ];

    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend { endpoint: "http://localhost:1", model: // should fail to connect
        "test-model" },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates: candidates.clone(),
            question: "show products",
        },
    )
    .await;

    // Should fall back to original order
    assert_eq!(results.len(), 3);
    assert_eq!(results[0].chunk_id, 1);
}

#[tokio::test]
async fn test_rerank_disables_reasoning_on_request() {
    let server = MockServer::start().await;

    post_route("/chat/completions")
        .and(body_partial_json(serde_json::json!({
            "reasoning_effort": "none",
            "enable_thinking": false,
            "chat_template_kwargs": { "enable_thinking": false }
        })))
        .respond_with(json_response(serde_json::json!({
            "choices": [{
                "message": {
                    "content": "{\"ranked\":[2,1]}"
                }
            }]
        })))
        .expect(1)
        .mount(&server)
        .await;

    let client = sqllumen_lib::http_client();
    let candidates = vec![make_result(1, "users", 0.9), make_result(2, "orders", 0.8)];

    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend {
            endpoint: &server.uri(),
            model: "test-model",
        },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates,
            question: "find orders",
        },
    )
    .await;

    assert_eq!(results[0].chunk_id, 2);
    assert_eq!(results[1].chunk_id, 1);

    // Verify the request body had /no_think in the last user message
    let requests = server.received_requests().await.unwrap();
    assert!(!requests.is_empty());
    let body: serde_json::Value = serde_json::from_slice(&requests[0].body).unwrap();
    let messages = body["messages"].as_array().unwrap();
    let last_user = messages
        .iter()
        .rev()
        .find(|message| message["role"] == "user")
        .unwrap();
    let user_content = last_user["content"].as_str().unwrap();
    assert!(
        user_content.ends_with("/no_think"),
        "last user message should end with /no_think, got: {user_content}"
    );
}

#[test]
fn test_search_result_clone_and_fields() {
    let result = make_result(42, "users", 0.95);
    let cloned = result.clone();
    assert_eq!(cloned.chunk_id, 42);
    assert_eq!(cloned.table_name, "users");
    assert_eq!(cloned.score, 0.95);
}

// ── parse_rerank_response tests ─────────────────────────────────────────

#[test]
fn parse_response_direct_json() {
    let body = r#"{"ranked": [3, 1, 2]}"#;
    let ids = parse_rerank_response(body).unwrap();
    assert_eq!(ids, vec![3, 1, 2]);
}

#[test]
fn parse_response_openai_chat_completion() {
    let body = r#"{
        "choices": [{
            "message": {
                "content": "{\"ranked\": [5, 10, 1]}"
            }
        }]
    }"#;
    let ids = parse_rerank_response(body).unwrap();
    assert_eq!(ids, vec![5, 10, 1]);
}

#[test]
fn parse_response_json_embedded_in_text() {
    let body = r#"{
        "choices": [{
            "message": {
                "content": "Here is the ranking:\n{\"ranked\": [7, 2, 4]}\nDone."
            }
        }]
    }"#;
    let ids = parse_rerank_response(body).unwrap();
    assert_eq!(ids, vec![7, 2, 4]);
}

#[test]
fn parse_response_invalid_json_returns_none() {
    let body = "this is not json at all";
    assert!(parse_rerank_response(body).is_none());
}

#[test]
fn parse_response_empty_ranked_array() {
    let body = r#"{"ranked": []}"#;
    let ids = parse_rerank_response(body).unwrap();
    assert!(ids.is_empty());
}

#[test]
fn parse_response_missing_ranked_key() {
    let body = r#"{"other": [1, 2, 3]}"#;
    assert!(parse_rerank_response(body).is_none());
}

// ── reorder_by_ids tests ────────────────────────────────────────────────

#[test]
fn reorder_exact_match() {
    let candidates = vec![
        make_result(1, "users", 0.9),
        make_result(2, "orders", 0.8),
        make_result(3, "products", 0.7),
    ];
    let reordered = reorder_by_ids(candidates, &[3, 1, 2]);
    assert_eq!(reordered[0].chunk_id, 3);
    assert_eq!(reordered[1].chunk_id, 1);
    assert_eq!(reordered[2].chunk_id, 2);
}

#[test]
fn reorder_partial_ids_appends_remainder() {
    let candidates = vec![
        make_result(1, "users", 0.9),
        make_result(2, "orders", 0.8),
        make_result(3, "products", 0.7),
    ];
    let reordered = reorder_by_ids(candidates, &[2]);
    assert_eq!(reordered[0].chunk_id, 2);
    // Remaining should be appended sorted by score desc
    assert_eq!(reordered.len(), 3);
    assert_eq!(reordered[1].chunk_id, 1); // higher score
    assert_eq!(reordered[2].chunk_id, 3);
}

#[test]
fn reorder_unknown_ids_ignored() {
    let candidates = vec![make_result(1, "users", 0.9)];
    let reordered = reorder_by_ids(candidates, &[999, 1]);
    assert_eq!(reordered.len(), 1);
    assert_eq!(reordered[0].chunk_id, 1);
}

#[test]
fn reorder_empty_candidates() {
    let reordered = reorder_by_ids(vec![], &[1, 2]);
    assert!(reordered.is_empty());
}

#[test]
fn reorder_empty_ids_preserves_score_order() {
    let candidates = vec![make_result(1, "users", 0.5), make_result(2, "orders", 0.9)];
    let reordered = reorder_by_ids(candidates, &[]);
    assert_eq!(reordered[0].chunk_id, 2); // higher score first
    assert_eq!(reordered[1].chunk_id, 1);
}

#[tokio::test]
async fn test_rerank_with_long_ddl_truncation() {
    // Verify that candidates with long DDL text don't crash the rerank
    let client = sqllumen_lib::http_client_builder()
        .timeout(std::time::Duration::from_millis(100))
        .build()
        .unwrap();

    let mut result = make_result(1, "users", 0.9);
    result.ddl_text = "x".repeat(500); // longer than 200 chars

    let candidates = vec![result, make_result(2, "orders", 0.8)];

    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend {
            endpoint: "http://192.0.2.1:1",
            model: "test-model",
        },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates,
            question: "test question",
        },
    )
    .await;

    // Falls back to original order
    assert_eq!(results.len(), 2);
    assert_eq!(results[0].chunk_id, 1);
}
