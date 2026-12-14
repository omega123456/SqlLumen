use crate::common::DEFAULT_DATABASE;
use crate::common::mock_http::{json_response, post_route};
use sqllumen_lib::schema_index::rerank::{parse_rerank_response, reorder_by_ids};
use sqllumen_lib::schema_index::search::SearchResult;
use wiremock::MockServer;
use wiremock::matchers::body_partial_json;

const TEST_MODEL: &str = "test-model";
const UNREACHABLE_ENDPOINT: &str = "http://localhost:99999";
const NON_ROUTABLE_ENDPOINT: &str = "http://192.0.2.1:1";
const REFUSED_ENDPOINT: &str = "http://localhost:1";
const SHORT_TIMEOUT_MS: u64 = 100;
const LONG_DDL_LENGTH: usize = 500;
const RANKING_DATA: &str = include_str!("../fixtures/assistant/ranking.json");

fn chunk_ids(results: &[SearchResult]) -> Vec<i64> {
    results.iter().map(|result| result.chunk_id).collect()
}

fn make_result(chunk_id: i64, table_name: &str, score: f64) -> SearchResult {
    SearchResult {
        chunk_id,
        chunk_key: format!("table:{DEFAULT_DATABASE}.{table_name}"),
        db_name: DEFAULT_DATABASE.to_string(),
        table_name: table_name.to_string(),
        chunk_type: "table".to_string(),
        ddl_text: format!("CREATE TABLE `{table_name}` (id INT)"),
        ref_db_name: None,
        ref_table_name: None,
        score,
    }
}

#[tokio::test]
async fn test_rerank_empty_candidates() {
    let client = sqllumen_lib::http_client();
    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend {
            endpoint: UNREACHABLE_ENDPOINT,
            model: TEST_MODEL,
        },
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
    let client = sqllumen_lib::http_client_builder()
        .timeout(std::time::Duration::from_millis(SHORT_TIMEOUT_MS))
        .build()
        .unwrap();

    let candidates = vec![make_result(1, "users", 0.9), make_result(2, "orders", 0.8)];

    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend {
            endpoint: NON_ROUTABLE_ENDPOINT,
            model: TEST_MODEL,
        },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates: candidates.clone(),
            question: "find user orders",
        },
    )
    .await;

    assert_eq!(chunk_ids(&results), vec![1, 2]);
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
        sqllumen_lib::schema_index::rerank::RerankBackend {
            endpoint: REFUSED_ENDPOINT,
            model: TEST_MODEL,
        },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates: candidates.clone(),
            question: "show products",
        },
    )
    .await;

    assert_eq!(chunk_ids(&results), vec![1, 2, 3]);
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
    let fixture: serde_json::Value = serde_json::from_str(RANKING_DATA).unwrap();
    let mut orders = make_result(2, "orders", 0.8);
    orders.ddl_text = fixture["metadata"].to_string();
    let candidates = vec![make_result(1, "users", 0.9), orders];

    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend {
            endpoint: &server.uri(),
            model: TEST_MODEL,
        },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates,
            question: fixture["question"].as_str().unwrap(),
        },
    )
    .await;

    assert_eq!(chunk_ids(&results), vec![2, 1]);

    let requests = server.received_requests().await.unwrap();
    let [request] = requests.as_slice() else {
        panic!("expected one rank request")
    };
    let body: serde_json::Value = request.body_json().unwrap();
    let prompt = body["messages"][1]["content"].as_str().unwrap();
    let (question, candidates) = prompt.split_once("\nCandidates: ").unwrap();
    assert_eq!(question, format!("Question: {}", fixture["question"]));
    let candidates = candidates.strip_suffix("\n\n/no_think").unwrap();
    let sent: serde_json::Value = serde_json::from_str(candidates).unwrap();
    assert_eq!(sent[1]["fields"], fixture["fields"]);
}

#[test]
fn test_search_result_clone_and_fields() {
    let result = make_result(42, "users", 0.95);
    let cloned = result.clone();
    assert_eq!(cloned.chunk_id, 42);
    assert_eq!(cloned.table_name, "users");
    assert_eq!(cloned.score, 0.95);
}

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
fn reject_json_embedded_in_text() {
    let body = r#"{
        "choices": [{
            "message": {
                "content": "Here is the ranking:\n{\"ranked\": [7, 2, 4]}\nDone."
            }
        }]
    }"#;
    assert!(parse_rerank_response(body).is_none());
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

#[test]
fn reorder_exact_match() {
    let candidates = vec![
        make_result(1, "users", 0.9),
        make_result(2, "orders", 0.8),
        make_result(3, "products", 0.7),
    ];
    let reordered = reorder_by_ids(candidates, &[3, 1, 2]);
    assert_eq!(chunk_ids(&reordered), vec![3, 1, 2]);
}

#[test]
fn reorder_partial_ids_appends_remainder() {
    let candidates = vec![
        make_result(1, "users", 0.9),
        make_result(2, "orders", 0.8),
        make_result(3, "products", 0.7),
    ];
    let reordered = reorder_by_ids(candidates, &[2]);
    assert_eq!(chunk_ids(&reordered), vec![2, 1, 3]);
}

#[test]
fn invalid_rankings_preserve_the_entire_original_order() {
    let fixture: serde_json::Value = serde_json::from_str(RANKING_DATA).unwrap();
    let candidates = vec![make_result(1, "users", 0.9), make_result(2, "orders", 0.9)];
    let invalid: Vec<Vec<i64>> =
        serde_json::from_value(fixture["invalidRankings"].clone()).unwrap();
    for ids in invalid {
        let reordered = reorder_by_ids(candidates.clone(), &ids);
        assert_eq!(chunk_ids(&reordered), chunk_ids(&candidates));
    }
}

#[test]
fn reorder_empty_candidates() {
    let reordered = reorder_by_ids(vec![], &[1, 2]);
    assert!(reordered.is_empty());
}

#[test]
fn reorder_empty_ids_preserves_original_order() {
    let candidates = vec![make_result(1, "users", 0.5), make_result(2, "orders", 0.9)];
    let reordered = reorder_by_ids(candidates.clone(), &[]);
    assert_eq!(chunk_ids(&reordered), chunk_ids(&candidates));
}

#[tokio::test]
async fn test_rerank_with_long_ddl_truncation() {
    let client = sqllumen_lib::http_client_builder()
        .timeout(std::time::Duration::from_millis(SHORT_TIMEOUT_MS))
        .build()
        .unwrap();

    let mut result = make_result(1, "users", 0.9);
    result.ddl_text = "x".repeat(LONG_DDL_LENGTH);

    let candidates = vec![result, make_result(2, "orders", 0.8)];

    let results = sqllumen_lib::schema_index::rerank::rerank_with_llm(
        &client,
        sqllumen_lib::schema_index::rerank::RerankBackend {
            endpoint: NON_ROUTABLE_ENDPOINT,
            model: TEST_MODEL,
        },
        sqllumen_lib::schema_index::rerank::RerankInput {
            candidates,
            question: "test question",
        },
    )
    .await;

    assert_eq!(chunk_ids(&results), vec![1, 2]);
}
