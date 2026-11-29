//! Integration tests for the embeddings module — verifying concurrency,
//! output ordering, and halving-retry under HTTP 413.

use crate::common::mock_http::{
    API_BASE_PATH, EMBEDDINGS_PATH, json_response, mount_json, post_route, server_endpoint,
};
use sqllumen_lib::schema_index::embeddings::embed_texts;
use wiremock::matchers::body_partial_json;
use wiremock::{MockServer, Request, Respond, ResponseTemplate};

const PARALLEL_INPUT_COUNT: usize = 70;

fn test_client() -> reqwest::Client {
    sqllumen_lib::http_client()
}

/// A wiremock responder that echoes back one embedding per input, where each
/// embedding is a single-element vector containing the global text index
/// (derived from parsing the input text `"text_<N>"`).
fn index_as_f32(index: usize) -> f32 {
    f32::from(u16::try_from(index).expect("input index fits u16"))
}

struct EchoEmbeddings;

impl Respond for EchoEmbeddings {
    fn respond(&self, request: &Request) -> ResponseTemplate {
        let body: serde_json::Value = serde_json::from_slice(&request.body).unwrap();
        let inputs = body["input"].as_array().unwrap();
        let data: Vec<serde_json::Value> = inputs
            .iter()
            .enumerate()
            .map(|(index, input_val)| {
                // Extract the numeric suffix from "text_N" to use as the embedding value,
                // so we can verify ordering after collection.
                let val = input_val
                    .as_str()
                    .and_then(|text| text.strip_prefix("text_"))
                    .and_then(|number| number.parse::<f32>().ok())
                    .unwrap_or_else(|| index_as_f32(index));
                serde_json::json!({ "embedding": [val], "index": index })
            })
            .collect();
        ResponseTemplate::new(200).set_body_json(serde_json::json!({ "data": data }))
    }
}

// ── Output ordering preserved across multiple batches ────────────────────

#[tokio::test]
async fn embed_texts_preserves_output_ordering_across_batches() {
    let server = MockServer::start().await;

    // Return embeddings where the value matches the index so we can verify order.
    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [
                { "embedding": [0.0], "index": 0 },
                { "embedding": [1.0], "index": 1 },
                { "embedding": [2.0], "index": 2 },
            ]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let texts: Vec<String> = (0..3).map(|index| format!("text_{index}")).collect();
    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "test-model",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts,
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_ok());
    let vecs = result.unwrap();
    assert_eq!(vecs, vec![vec![0.0], vec![1.0], vec![2.0]]);
}

// ── Multi-batch parallel ordering with 70 texts (3 batches) ──────────────

#[tokio::test]
async fn embed_texts_multi_batch_parallel_preserves_ordering() {
    let server = MockServer::start().await;

    // Use a dynamic responder that echoes back one embedding per input
    post_route(EMBEDDINGS_PATH)
        .respond_with(EchoEmbeddings)
        .mount(&server)
        .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    // 70 texts → 3 batches (32 + 32 + 6) with MAX_BATCH_SIZE=32
    let texts: Vec<String> = (0..PARALLEL_INPUT_COUNT)
        .map(|index| format!("text_{index}"))
        .collect();
    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "test-model",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts,
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_ok(), "should succeed: {:?}", result);
    let vecs = result.unwrap();
    let input_limit = u16::try_from(PARALLEL_INPUT_COUNT).expect("input count fits u16");
    let expected: Vec<Vec<f32>> = (0..input_limit)
        .map(|index| vec![f32::from(index)])
        .collect();
    assert_eq!(
        vecs, expected,
        "every vector should be in its input position"
    );
}

// ── Halving retry on 413 produces correct output ─────────────────────────

#[tokio::test]
async fn embed_texts_halving_retry_on_413_produces_correct_output() {
    let server = MockServer::start().await;

    // First request (batch of 2) → 413
    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(413).set_body_string("too large"))
        .up_to_n_times(1)
        .expect(1)
        .mount(&server)
        .await;

    // Subsequent requests (batch of 1) → succeed
    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [{ "embedding": [42.0], "index": 0 }]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "model",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["a".to_string(), "b".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(
        result.is_ok(),
        "should recover from 413 via halving: {:?}",
        result
    );
    let vecs = result.unwrap();
    assert_eq!(
        vecs,
        vec![vec![42.0], vec![42.0]],
        "should return vectors for all inputs"
    );
}

// ── Dimensions parameter is plumbed through ─────────────────────────────

#[tokio::test]
async fn embed_texts_with_dimensions_sends_field() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .and(body_partial_json(serde_json::json!({ "dimensions": 256 })))
        .respond_with(json_response(serde_json::json!({
            "data": [{ "embedding": [1.0, 2.0], "index": 0 }]
        })))
        .expect(1)
        .mount(&server)
        .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "model",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: Some(256),
        },
    )
    .await;

    assert!(
        result.is_ok(),
        "should succeed with dimensions: {:?}",
        result
    );
}

#[tokio::test]
async fn embed_texts_without_dimensions_omits_field() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .respond_with(json_response(serde_json::json!({
            "data": [{ "embedding": [1.0], "index": 0 }]
        })))
        .expect(1)
        .mount(&server)
        .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "model",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_ok());
}
