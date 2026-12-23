use crate::common::log_capture::LogCaptureGuard;
use serde::Deserialize;
use serde_json::Value;
use sqllumen_lib::schema_index::embeddings::{EmbeddingInput, EmbeddingModel};
use wiremock::MockServer;

use super::{
    API_BASE_PATH, EMBEDDINGS_PATH, ResponseTemplate, embed_texts, post_route, server_endpoint,
    test_client,
};

const MODEL: &str = "test-model";
const PAYLOAD_TOO_LARGE: u16 = 413;
const UNAVAILABLE: u16 = 503;
const RETRYABLE_RESPONSE: &str = "Test endpoint cannot accept this batch";
const NON_RETRYABLE_RESPONSE: &str = "Test endpoint unavailable";
const EXPECTED: &str =
    include_str!("../../fixtures/schema_index_search/embedding-retry-failures.json");

#[derive(Deserialize)]
struct ExpectedFailure {
    batch_sizes: Vec<usize>,
    error: String,
    diagnostic: Option<String>,
}

#[derive(Deserialize)]
struct ExpectedFailures {
    single_input: ExpectedFailure,
    reduced_to_one: ExpectedFailure,
    retry_limit: ExpectedFailure,
    non_retryable: ExpectedFailure,
}

fn expected_failures() -> ExpectedFailures {
    serde_json::from_str(EXPECTED).expect("load expected embedding failures")
}

async fn assert_failure(server: &MockServer, expected: ExpectedFailure) {
    let base_url = server_endpoint(server, API_BASE_PATH);
    let texts: Vec<_> = (0..expected.batch_sizes[0])
        .map(|index| format!("table {index}"))
        .collect();
    let requests: Vec<_> = expected
        .batch_sizes
        .iter()
        .map(|size| {
            serde_json::json!({
                "model": MODEL,
                "input": &texts[..*size],
                "truncate": true,
                "encoding_format": "float"
            })
        })
        .collect();
    let model = EmbeddingModel {
        base_url: &base_url,
        model: MODEL,
    };
    let diagnostics = LogCaptureGuard::start();

    let error = embed_texts(&test_client(), model, EmbeddingInput::texts(texts))
        .await
        .expect_err("the endpoint rejects the requests");

    assert_eq!(error.to_string(), expected.error);
    let recorded = server
        .received_requests()
        .await
        .expect("request recording enabled");
    let bodies: Vec<Value> = recorded
        .iter()
        .map(|request| request.body_json().unwrap())
        .collect();
    assert_eq!(bodies, requests);
    if let Some(expected_diagnostic) = expected.diagnostic {
        let captured = diagnostics.contents();
        assert!(captured.contains(&expected_diagnostic), "{captured}");
    }
}

async fn rejecting_endpoint() -> MockServer {
    let server = MockServer::start().await;
    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(PAYLOAD_TOO_LARGE).set_body_string(RETRYABLE_RESPONSE))
        .mount(&server)
        .await;
    server
}

#[tokio::test]
async fn payload_errors_stop_when_a_single_input_cannot_shrink() {
    let expected = expected_failures();
    let already_single = rejecting_endpoint().await;
    assert_failure(&already_single, expected.single_input).await;

    let shrinks_to_one = rejecting_endpoint().await;
    assert_failure(&shrinks_to_one, expected.reduced_to_one).await;
}

#[tokio::test]
async fn retry_budget_stops_further_reduction_even_with_multiple_inputs_left() {
    let server = rejecting_endpoint().await;
    assert_failure(&server, expected_failures().retry_limit).await;
}

#[tokio::test]
async fn a_non_retryable_error_after_reduction_is_returned_without_another_request() {
    let server = MockServer::start().await;
    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(PAYLOAD_TOO_LARGE).set_body_string(RETRYABLE_RESPONSE))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(UNAVAILABLE).set_body_string(NON_RETRYABLE_RESPONSE))
        .mount(&server)
        .await;

    assert_failure(&server, expected_failures().non_retryable).await;
}
