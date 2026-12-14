use crate::common::first_connection_dropping_server::FirstConnectionDroppingServer;
use crate::common::mock_http::{
    API_BASE_PATH, CHAT_COMPLETIONS_PATH, EMBEDDINGS_PATH, json_response, mount_json, post_route,
    server_endpoint,
};
use sqllumen_lib::ai::types::EmbeddingApiRequest;
use sqllumen_lib::schema_index::embeddings::{
    detect_embedding_dimension, embed_texts, embed_texts_with_timeout,
};
use wiremock::matchers::body_partial_json;
use wiremock::{MockServer, ResponseTemplate};

fn test_client() -> reqwest::Client {
    sqllumen_lib::http_client()
}

#[tokio::test]
async fn embed_texts_returns_vectors() {
    let server = MockServer::start().await;

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [
                { "embedding": [0.1, 0.2, 0.3], "index": 0 },
                { "embedding": [0.4, 0.5, 0.6], "index": 1 },
            ]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, CHAT_COMPLETIONS_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "test-model",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["hello".to_string(), "world".to_string()],
            dimensions: None,
        },
    )
    .await;

    let embeddings = result.expect("embed_texts should succeed");
    assert_eq!(embeddings, vec![vec![0.1, 0.2, 0.3], vec![0.4, 0.5, 0.6]]);
}

#[tokio::test]
async fn embed_texts_empty_input_returns_empty() {
    let client = test_client();
    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: "http://unused",
            model: "model",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec![],
            dimensions: None,
        },
    )
    .await;
    assert_eq!(
        result.expect("empty input succeeds"),
        Vec::<Vec<f32>>::new()
    );
}

#[tokio::test]
async fn embed_texts_normalises_chat_completions_url() {
    let server = MockServer::start().await;

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [{ "embedding": [1.0], "index": 0 }]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, CHAT_COMPLETIONS_PATH);

    let result = embed_texts_with_timeout(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingCall {
            model: sqllumen_lib::schema_index::embeddings::EmbeddingModel {
                base_url: &base_url,
                model: "m",
            },
            request_timeout: std::time::Duration::from_millis(50),
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;
    assert!(result.is_ok(), "should normalise URL: {:?}", result);
    assert_eq!(result.unwrap()[0], vec![1.0]);
}

#[tokio::test]
async fn embed_texts_normalises_bare_v1_url() {
    let server = MockServer::start().await;

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [{ "embedding": [2.0], "index": 0 }]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;
    assert!(result.is_ok());
    assert_eq!(result.unwrap()[0], vec![2.0]);
}

#[tokio::test]
async fn embed_texts_retries_on_http_400() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(400).set_body_string("Payload too large"))
        .up_to_n_times(1)
        .expect(1)
        .mount(&server)
        .await;

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [
                { "embedding": [1.0, 2.0], "index": 0 },
                { "embedding": [3.0, 4.0], "index": 1 },
            ]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec![
                "a".to_string(),
                "b".to_string(),
                "c".to_string(),
                "d".to_string(),
            ],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_ok(), "should retry after 400: {:?}", result);
}

#[tokio::test]
async fn embed_texts_retries_on_http_413() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(413).set_body_string("Request Entity Too Large"))
        .up_to_n_times(1)
        .expect(1)
        .mount(&server)
        .await;

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [
                { "embedding": [1.0], "index": 0 },
            ]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["a".to_string(), "b".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_ok(), "should retry after 413: {:?}", result);
}

#[tokio::test]
async fn embed_texts_returns_error_on_malformed_json() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(200).set_body_string("this is not json"))
        .mount(&server)
        .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_err());
    let error = format!("{}", result.unwrap_err());
    assert!(
        error.contains("parse"),
        "error should mention parse failure: {error}"
    );
}

#[tokio::test]
async fn embed_texts_returns_error_on_timeout() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(serde_json::json!({
                    "data": [{ "embedding": [1.0], "index": 0 }]
                }))
                .set_delay(std::time::Duration::from_millis(500)),
        )
        .mount(&server)
        .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts_with_timeout(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingCall {
            model: sqllumen_lib::schema_index::embeddings::EmbeddingModel {
                base_url: &base_url,
                model: "m",
            },
            request_timeout: std::time::Duration::from_millis(50),
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_err());
    let error = format!("{}", result.unwrap_err());
    let describes_timeout = ["request", "timeout", "timed out"]
        .iter()
        .any(|fragment| error.contains(fragment));
    assert!(describes_timeout, "error should indicate timeout: {error}");
}

#[tokio::test]
async fn embed_texts_returns_error_on_http_500() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(500).set_body_string("Internal Server Error"))
        .mount(&server)
        .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_err());
    let error = format!("{}", result.unwrap_err());
    assert!(
        error.contains("500"),
        "error should mention status 500: {error}"
    );
}

#[tokio::test]
async fn embed_texts_returns_error_on_connection_refused() {
    let client = test_client();

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: "http://127.0.0.1:1/v1",
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_err());
    let error = format!("{}", result.unwrap_err());
    let describes_connection_failure = ["request failed", "error"]
        .iter()
        .any(|fragment| error.contains(fragment));
    assert!(
        describes_connection_failure,
        "error should describe connection failure: {error}"
    );
}

#[tokio::test]
async fn embed_texts_retries_once_when_the_server_drops_a_reused_connection() {
    let body = serde_json::json!({ "data": [{ "embedding": [0.1, 0.2], "index": 0 }] });
    let server = FirstConnectionDroppingServer::start(body.to_string()).await;
    let base_url = format!("http://127.0.0.1:{}{API_BASE_PATH}", server.port);

    let result = embed_texts(
        &test_client(),
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert_eq!(result.expect("retry should succeed"), vec![vec![0.1, 0.2]]);
}

#[tokio::test]
async fn embed_texts_empty_base_url_returns_clear_error() {
    let client = test_client();
    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: "",
            model: "nomic-embed-text",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;
    assert!(
        result.is_err(),
        "embed_texts with empty base_url should fail"
    );
    let error = format!("{}", result.unwrap_err());
    assert_eq!(
        error,
        "Embedding HTTP request failed: endpoint not configured: base_url is empty"
    );
}

#[tokio::test]
async fn detect_dimension_returns_correct_length() {
    let server = MockServer::start().await;

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [{ "embedding": [0.1, 0.2, 0.3, 0.4, 0.5], "index": 0 }]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = detect_embedding_dimension(&client, &base_url, "test-model").await;
    assert!(result.is_ok(), "should succeed: {:?}", result);
    assert_eq!(result.unwrap(), 5);
}

#[tokio::test]
async fn detect_dimension_1536() {
    let server = MockServer::start().await;

    let model_dimension: u16 = 1536;
    let embedding: Vec<f32> = (0..model_dimension)
        .map(|index| f32::from(index) * 0.001)
        .collect();

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": [{ "embedding": embedding, "index": 0 }]
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = detect_embedding_dimension(&client, &base_url, "ada-002").await;
    assert!(result.is_ok());
    assert_eq!(result.unwrap(), 1536);
}

#[tokio::test]
async fn detect_dimension_returns_error_on_empty_response() {
    let server = MockServer::start().await;

    mount_json(
        &server,
        EMBEDDINGS_PATH,
        serde_json::json!({
            "data": []
        }),
    )
    .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = detect_embedding_dimension(&client, &base_url, "empty-model").await;
    assert!(result.is_err());

    let error = format!("{}", result.unwrap_err());
    assert_eq!(error, "Embedding response contained no data");
}

#[tokio::test]
async fn embed_texts_returns_error_when_retries_exhausted() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .respond_with(ResponseTemplate::new(400).set_body_string("Always fails"))
        .mount(&server)
        .await;

    let client = test_client();
    let base_url = server_endpoint(&server, API_BASE_PATH);

    let result = embed_texts(
        &client,
        sqllumen_lib::schema_index::embeddings::EmbeddingModel {
            base_url: &base_url,
            model: "m",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["a".to_string(), "b".to_string()],
            dimensions: None,
        },
    )
    .await;

    assert!(result.is_err());
    let error = format!("{}", result.unwrap_err());
    assert!(
        error.starts_with("Embedding retries exhausted:"),
        "error should mention retries exhausted: {error}"
    );
}

#[test]
fn embedding_request_serializes_truncate_true() {
    let request = EmbeddingApiRequest {
        model: "bge-m3".to_string(),
        input: vec!["hello".to_string()],
        truncate: true,
        encoding_format: "float".to_string(),
        dimensions: None,
    };
    let json = serde_json::to_value(&request).unwrap();
    assert_eq!(json["truncate"], serde_json::json!(true));
}

#[tokio::test]
async fn embed_texts_sends_truncate_true_in_request_body() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .and(body_partial_json(serde_json::json!({ "truncate": true })))
        .respond_with(json_response(serde_json::json!({
            "data": [{ "embedding": [0.1, 0.2], "index": 0 }]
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
            model: "bge-m3",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;
    assert!(result.is_ok(), "should succeed: {:?}", result);
    assert_eq!(result.unwrap()[0], vec![0.1, 0.2]);
}

#[test]
fn test_embedding_api_request_lacks_encoding_format() {
    let request = EmbeddingApiRequest {
        model: "bge-m3".to_string(),
        input: vec!["hello".to_string()],
        truncate: true,
        encoding_format: "float".to_string(),
        dimensions: None,
    };
    let json = serde_json::to_value(&request).unwrap();
    assert!(
        json.get("truncate").is_some(),
        "EmbeddingApiRequest should have 'truncate' field"
    );
    assert!(
        json.get("encoding_format").is_some(),
        "EmbeddingApiRequest should have 'encoding_format' field"
    );
    assert_eq!(json["encoding_format"], "float");
}

#[tokio::test]
async fn embed_texts_sends_encoding_format_float_in_request_body() {
    let server = MockServer::start().await;

    post_route(EMBEDDINGS_PATH)
        .and(body_partial_json(
            serde_json::json!({ "encoding_format": "float" }),
        ))
        .respond_with(json_response(serde_json::json!({
            "data": [{ "embedding": [0.1, 0.2], "index": 0 }]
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
            model: "bge-m3",
        },
        sqllumen_lib::schema_index::embeddings::EmbeddingInput {
            texts: vec!["test".to_string()],
            dimensions: None,
        },
    )
    .await;
    assert!(result.is_ok(), "should succeed: {:?}", result);
    assert_eq!(result.unwrap()[0], vec![0.1, 0.2]);
}
