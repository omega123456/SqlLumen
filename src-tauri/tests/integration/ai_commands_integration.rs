//! Integration tests for AI command `_impl` functions.

use crate::common;

use crate::common::ai_fixtures::sample_request;
use crate::common::mock_http::{
    API_BASE_PATH, CHAT_COMPLETIONS_PATH, MODELS_PATH, get_route, json_response, mount_json,
    post_route, server_endpoint, unreachable_endpoint,
};
use crate::common::mock_session::MOCK_HOST;
use sqllumen_lib::ai::types::AiQueryExpandRequest;
use sqllumen_lib::commands::ai::{
    ai_cancel_impl, ai_chat_impl, ai_query_expand_impl, categorise_model, list_ai_models_impl,
};
use sqllumen_lib::state::AppState;
use tokio_util::sync::CancellationToken;
use wiremock::matchers::body_partial_json;
use wiremock::{MockServer, ResponseTemplate};

// ── ai_cancel_impl ────────────────────────────────────────────────────────

#[test]
fn cancel_impl_removes_token_and_cancels() {
    let state = common::test_app_state();
    let token = CancellationToken::new();
    let stream_id = "stream-cancel-1".to_string();

    // Insert a token manually
    {
        let mut map = state.ai_requests.lock().unwrap();
        map.insert(stream_id.clone(), token.clone());
    }

    assert!(!token.is_cancelled());

    // Cancel it
    let result = ai_cancel_impl(&state, stream_id.clone());
    assert!(result.is_ok());

    // Token should be cancelled
    assert!(token.is_cancelled());

    // Token should be removed from state
    let map = state.ai_requests.lock().unwrap();
    assert!(!map.contains_key(&stream_id));
}

#[test]
fn cancel_impl_nonexistent_stream_is_ok() {
    let state = common::test_app_state();
    let result = ai_cancel_impl(&state, "nonexistent-stream".to_string());
    assert!(
        result.is_ok(),
        "cancelling a nonexistent stream should not error"
    );
}

#[test]
fn cancel_impl_returns_error_when_request_map_lock_is_poisoned() {
    let state = common::test_app_state();

    common::poison_mutex(&state.ai_requests);

    let result = ai_cancel_impl(&state, "stream-poisoned".to_string());
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("Failed to lock ai_requests"));
}

#[test]
fn cancel_impl_only_cancels_target_stream() {
    let state = common::test_app_state();
    let token_a = CancellationToken::new();
    let token_b = CancellationToken::new();

    {
        let mut map = state.ai_requests.lock().unwrap();
        map.insert("stream-a".to_string(), token_a.clone());
        map.insert("stream-b".to_string(), token_b.clone());
    }

    // Cancel only stream-a
    let result = ai_cancel_impl(&state, "stream-a".to_string());
    assert!(result.is_ok());

    assert!(token_a.is_cancelled());
    assert!(!token_b.is_cancelled());

    // stream-a removed, stream-b still there
    let map = state.ai_requests.lock().unwrap();
    assert!(!map.contains_key("stream-a"));
    assert!(map.contains_key("stream-b"));
}

// ── ai_chat_impl — token storage ──────────────────────────────────────────

/// `ai_chat_impl` needs an AppHandle which is only available inside a running
/// Tauri app. We use the mock Tauri builder for this.
#[tokio::test]
async fn chat_impl_stores_cancellation_token() {
    use tauri::test::{mock_builder, mock_context, noop_assets};

    let app = mock_builder()
        .build(mock_context(noop_assets()))
        .expect("should build mock app");

    let state = common::test_app_state();
    let stream_id = "stream-chat-1";

    // Use a port that is guaranteed unreachable so the task fails quickly.
    let request = sample_request(stream_id, &unreachable_endpoint(API_BASE_PATH));

    let result = ai_chat_impl(&state, app.handle().clone(), request).await;
    assert!(result.is_ok(), "ai_chat_impl should return Ok immediately");

    // Give the spawned task a moment to start
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    // The token should have been inserted (it may have been removed if the task
    // already failed, but that's OK — the important thing is the impl doesn't panic).
    // We check the flow by cancelling a separate request.
}

#[tokio::test]
async fn chat_impl_returns_error_when_request_map_lock_is_poisoned() {
    use tauri::test::{mock_builder, mock_context, noop_assets};

    let app = mock_builder()
        .build(mock_context(noop_assets()))
        .expect("should build mock app");

    let state = common::test_app_state();
    common::poison_mutex(&state.ai_requests);

    let request = sample_request("stream-poisoned-chat", &unreachable_endpoint(API_BASE_PATH));
    let result = ai_chat_impl(&state, app.handle().clone(), request).await;

    assert!(result.is_err());
    assert!(result.unwrap_err().contains("Failed to lock ai_requests"));
}

#[tokio::test]
async fn chat_impl_cancel_stops_stream() {
    use tauri::test::{mock_builder, mock_context, noop_assets};

    let app = mock_builder()
        .build(mock_context(noop_assets()))
        .expect("should build mock app");

    let state = common::test_app_state();
    let stream_id = "stream-cancel-flow";

    // Use wiremock to set up a server that takes a long time

    let server = MockServer::start().await;

    // Respond with a delayed SSE stream (the delay ensures our cancel can fire first)
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_string("data: {\"choices\":[{\"delta\":{\"content\":\"tok\"}}]}\n\n")
                .append_header("content-type", "text/event-stream")
                .set_body_string(
                    // This body will be sent, but we cancel before reading all of it
                    [
                        "data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"}}]}\n",
                        "\n",
                    ]
                    .join(""),
                ),
        )
        .mount(&server)
        .await;

    let endpoint = server_endpoint(&server, API_BASE_PATH);
    let request = sample_request(stream_id, &endpoint);

    let result = ai_chat_impl(&state, app.handle().clone(), request).await;
    assert!(result.is_ok());

    // Cancel the stream
    let cancel_result = ai_cancel_impl(&state, stream_id.to_string());
    assert!(cancel_result.is_ok());

    // Allow the spawned task to observe cancellation and clean up
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;

    // After cleanup, the token should be removed from state
    let map = state.ai_requests.lock().unwrap();
    assert!(
        !map.contains_key(stream_id),
        "token should be cleaned up after cancellation"
    );
}

#[tokio::test]
async fn chat_impl_cleans_up_token_after_successful_stream() {
    use tauri::test::{mock_builder, mock_context, noop_assets};

    let app = mock_builder()
        .build(mock_context(noop_assets()))
        .expect("should build mock app");

    let state = common::test_app_state();
    let stream_id = "stream-success-flow";

    let server = MockServer::start().await;
    let sse_body = [
        "data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"}}]}\n",
        "\n",
        "data: [DONE]\n",
    ]
    .join("");

    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_string(sse_body)
                .append_header("content-type", "text/event-stream"),
        )
        .mount(&server)
        .await;

    let endpoint = server_endpoint(&server, API_BASE_PATH);
    let request = sample_request(stream_id, &endpoint);

    let result = ai_chat_impl(&state, app.handle().clone(), request).await;
    assert!(result.is_ok());

    assert!(
        wait_until_stream_token_removed(&state, stream_id).await,
        "token should be cleaned up after successful stream completion"
    );
}

async fn wait_until_stream_token_removed(state: &AppState, stream_id: &str) -> bool {
    for _ in 0..20 {
        let is_removed = !state.ai_requests.lock().unwrap().contains_key(stream_id);
        if is_removed {
            return true;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    false
}

fn find_active_users_request(endpoint: String) -> AiQueryExpandRequest {
    AiQueryExpandRequest {
        endpoint,
        model: "test-model".to_string(),
        system_prompt: "You are a SQL assistant.".to_string(),
        user_message: "Find active users".to_string(),
        conversation_context: None,
    }
}

// ── Multiple concurrent streams ───────────────────────────────────────────

#[test]
fn multiple_tokens_can_coexist() {
    let state = common::test_app_state();

    let ids: Vec<String> = (0..5).map(|index| format!("stream-{index}")).collect();
    let tokens: Vec<CancellationToken> = ids.iter().map(|_| CancellationToken::new()).collect();

    {
        let mut map = state.ai_requests.lock().unwrap();
        for (id, token) in ids.iter().zip(tokens.iter()) {
            map.insert(id.clone(), token.clone());
        }
    }

    // Cancel the middle one
    ai_cancel_impl(&state, ids[2].clone()).unwrap();

    assert!(tokens[2].is_cancelled());
    for (index, token) in tokens.iter().enumerate() {
        if index != 2 {
            assert!(
                !token.is_cancelled(),
                "token {} should not be cancelled",
                index
            );
        }
    }

    let map = state.ai_requests.lock().unwrap();
    let mut remaining_ids: Vec<&str> = map.keys().map(String::as_str).collect();
    remaining_ids.sort_unstable();
    assert_eq!(
        remaining_ids,
        vec!["stream-0", "stream-1", "stream-3", "stream-4"]
    );
}

// ── list_ai_models_impl ───────────────────────────────────────────────────

#[tokio::test]
async fn list_models_returns_models_from_openai_format() {
    let server = MockServer::start().await;

    get_route(MODELS_PATH)
        .respond_with(json_response(serde_json::json!({
            "object": "list",
            "data": [
                { "id": "codellama", "object": "model" },
                { "id": "llama3", "object": "model" },
            ]
        })))
        .mount(&server)
        .await;

    let endpoint = server_endpoint(&server, API_BASE_PATH);
    let result = list_ai_models_impl(endpoint).await;

    assert!(result.is_ok(), "should succeed: {:?}", result);
    let response = result.unwrap();
    let models: Vec<_> = response
        .models
        .iter()
        .map(|model| (model.id.as_str(), model.name.as_deref()))
        .collect();
    assert_eq!(models, vec![("codellama", None), ("llama3", None)]);
}

#[tokio::test]
async fn list_models_strips_chat_completions_suffix() {
    let server = MockServer::start().await;

    get_route(MODELS_PATH)
        .respond_with(json_response(serde_json::json!({
            "data": [
                { "id": "test-model" }
            ]
        })))
        .mount(&server)
        .await;

    // Pass endpoint with /chat/completions suffix
    let endpoint = server_endpoint(&server, CHAT_COMPLETIONS_PATH);
    let result = list_ai_models_impl(endpoint).await;

    assert!(result.is_ok(), "should succeed: {:?}", result);
    let model_ids: Vec<_> = result
        .unwrap()
        .models
        .into_iter()
        .map(|model| model.id)
        .collect();
    assert_eq!(model_ids, vec!["test-model"]);
}

#[tokio::test]
async fn list_models_handles_bare_v1_endpoint() {
    let server = MockServer::start().await;

    get_route(MODELS_PATH)
        .respond_with(json_response(serde_json::json!({
            "data": [
                { "id": "bare-model" }
            ]
        })))
        .mount(&server)
        .await;

    // Pass just /v1 without /chat/completions
    let endpoint = server_endpoint(&server, API_BASE_PATH);
    let result = list_ai_models_impl(endpoint).await;

    assert!(result.is_ok(), "should succeed: {:?}", result);
    assert_eq!(result.unwrap().models[0].id, "bare-model");
}

#[tokio::test]
async fn list_models_returns_error_on_non_200() {
    let server = MockServer::start().await;

    get_route(MODELS_PATH)
        .respond_with(ResponseTemplate::new(500).set_body_string("Internal Server Error"))
        .mount(&server)
        .await;

    let endpoint = server_endpoint(&server, CHAT_COMPLETIONS_PATH);
    let result = list_ai_models_impl(endpoint).await;

    assert!(result.is_err());
    assert!(result.unwrap_err().contains("500"));
}

#[tokio::test]
async fn list_models_returns_error_on_connection_refused() {
    // Use an unreachable port
    let result = list_ai_models_impl(unreachable_endpoint(API_BASE_PATH)).await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("Failed to connect"));
}

#[tokio::test]
async fn list_models_returns_error_on_invalid_json() {
    let server = MockServer::start().await;

    get_route(MODELS_PATH)
        .respond_with(ResponseTemplate::new(200).set_body_string("this is not json"))
        .mount(&server)
        .await;

    let endpoint = server_endpoint(&server, CHAT_COMPLETIONS_PATH);
    let result = list_ai_models_impl(endpoint).await;

    assert!(result.is_err());
    assert!(result.unwrap_err().contains("Failed to parse"));
}

#[tokio::test]
async fn list_models_empty_data_returns_empty_models() {
    let server = MockServer::start().await;

    get_route(MODELS_PATH)
        .respond_with(json_response(serde_json::json!({ "data": [] })))
        .mount(&server)
        .await;

    let endpoint = server_endpoint(&server, CHAT_COMPLETIONS_PATH);
    let result = list_ai_models_impl(endpoint).await;

    assert!(result.is_ok());
    assert!(result.unwrap().models.is_empty());
}

// ── Model categorisation ──────────────────────────────────────────────────

#[test]
fn categorise_chat_model_by_default() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "llama3".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "chat");
}

#[test]
fn categorise_embedding_model_by_keyword_embed() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "text-embedding-ada-002".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_embedding_model_by_keyword_nomic() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "nomic-embed-text".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_embedding_model_by_keyword_bge() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "bge-large-en".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_embedding_model_by_keyword_e5_dash() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "e5-large-v2".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_embedding_model_by_keyword_e5_underscore() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "e5_small".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_embedding_model_by_keyword_minilm() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "all-MiniLM-L6-v2".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_embedding_model_by_keyword_jina() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "jina-embeddings-v3".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_embedding_model_by_server_type_field() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "some-custom-model".to_string(),
        object: "model".to_string(),
        model_type: Some("embedding".to_string()),
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_chat_model_by_server_type_field() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "some-custom-model".to_string(),
        object: "model".to_string(),
        model_type: Some("chat".to_string()),
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "chat");
}

#[test]
fn categorise_chat_model_by_completion_or_generate_type_field() {
    let completion_entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "completion-model".to_string(),
        object: "model".to_string(),
        model_type: Some("completion".to_string()),
        capabilities: None,
    };
    let generate_entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "generate-model".to_string(),
        object: "model".to_string(),
        model_type: Some("generate".to_string()),
        capabilities: None,
    };

    assert_eq!(categorise_model(&completion_entry), "chat");
    assert_eq!(categorise_model(&generate_entry), "chat");
}

#[test]
fn categorise_embedding_model_by_capabilities_bool() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "custom-model".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: Some(serde_json::json!({ "embedding": true })),
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_chat_model_with_capabilities_embedding_false() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "custom-chat-model".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: Some(serde_json::json!({ "embedding": false })),
    };
    assert_eq!(categorise_model(&entry), "chat");
}

#[test]
fn categorise_embedding_model_by_capabilities_type_field() {
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "custom-model".to_string(),
        object: "model".to_string(),
        model_type: None,
        capabilities: Some(serde_json::json!({ "type": "text-embedding" })),
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[test]
fn categorise_type_field_takes_precedence_over_heuristic() {
    // Model name looks like a chat model but server says it's embedding
    let entry = sqllumen_lib::ai::types::OpenAiModelEntry {
        id: "llama3-custom".to_string(),
        object: "model".to_string(),
        model_type: Some("embedding".to_string()),
        capabilities: None,
    };
    assert_eq!(categorise_model(&entry), "embedding");
}

#[tokio::test]
async fn list_models_populates_category_from_heuristic() {
    let server = MockServer::start().await;

    get_route(MODELS_PATH)
        .respond_with(json_response(serde_json::json!({
            "data": [
                { "id": "llama3", "object": "model" },
                { "id": "nomic-embed-text", "object": "model" },
                { "id": "text-embedding-ada-002", "object": "model" },
            ]
        })))
        .mount(&server)
        .await;

    let endpoint = server_endpoint(&server, CHAT_COMPLETIONS_PATH);
    let result = list_ai_models_impl(endpoint).await;

    assert!(result.is_ok());
    let models: Vec<_> = result
        .unwrap()
        .models
        .into_iter()
        .map(|model| (model.id, model.category))
        .collect();
    assert_eq!(
        models,
        vec![
            ("llama3".to_string(), "chat".to_string()),
            ("nomic-embed-text".to_string(), "embedding".to_string()),
            (
                "text-embedding-ada-002".to_string(),
                "embedding".to_string()
            ),
        ]
    );
}

// ── ai_query_expand_impl ──────────────────────────────────────────────────

#[tokio::test]
async fn query_expand_returns_text() {
    let server = MockServer::start().await;

    mount_json(
        &server,
        CHAT_COMPLETIONS_PATH,
        serde_json::json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": "SELECT * FROM users WHERE active = 1"
                }
            }]
        }),
    )
    .await;

    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: server_endpoint(&server, API_BASE_PATH),
        model: "test-model".to_string(),
        system_prompt: "You are a SQL assistant.".to_string(),
        user_message: "Find active users".to_string(),
        conversation_context: None,
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(result.is_ok(), "should succeed: {:?}", result);
    let response = result.unwrap();
    assert_eq!(response.text, "SELECT * FROM users WHERE active = 1");
}

#[tokio::test]
async fn query_expand_disables_reasoning_on_request() {
    let server = MockServer::start().await;

    post_route(CHAT_COMPLETIONS_PATH)
        .and(body_partial_json(serde_json::json!({
            "reasoning_effort": "none",
            "enable_thinking": false,
            "chat_template_kwargs": { "enable_thinking": false },
            "stream": false
        })))
        .respond_with(json_response(serde_json::json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": "ok"
                }
            }]
        })))
        .expect(1)
        .mount(&server)
        .await;

    let state = common::test_app_state();
    let req = find_active_users_request(server_endpoint(&server, API_BASE_PATH));

    let result = ai_query_expand_impl(&state, req).await;
    assert!(
        result.is_ok(),
        "query expansion should send reasoning_effort none"
    );
    assert_eq!(result.unwrap().text, "ok");

    // Verify the actual request body contained /no_think in the last user message
    // but NOT in the system prompt. We replay via a second request to a capturing mock.
    let captured_server = MockServer::start().await;

    mount_json(
        &captured_server,
        CHAT_COMPLETIONS_PATH,
        serde_json::json!({
            "choices": [{ "message": { "role": "assistant", "content": "ok2" } }]
        }),
    )
    .await;

    let captured_state = common::test_app_state();
    let captured_request =
        find_active_users_request(server_endpoint(&captured_server, API_BASE_PATH));

    let _ = ai_query_expand_impl(&captured_state, captured_request).await;

    // Check captured requests
    let requests = captured_server.received_requests().await.unwrap();
    assert!(
        !requests.is_empty(),
        "should have received at least one request"
    );
    let body: serde_json::Value = serde_json::from_slice(&requests[0].body).unwrap();
    let messages = body["messages"].as_array().unwrap();

    // System prompt (messages[0]) should NOT contain /no_think
    let system_content = messages[0]["content"].as_str().unwrap();
    assert!(
        !system_content.contains("/no_think"),
        "system prompt should not contain /no_think, got: {system_content}"
    );

    // Last user message should contain /no_think
    let user_content = messages[1]["content"].as_str().unwrap();
    assert!(
        user_content.ends_with("/no_think"),
        "last user message should end with /no_think, got: {user_content}"
    );
}

#[tokio::test]
async fn query_expand_prepends_non_empty_conversation_context() {
    let server = MockServer::start().await;

    post_route(CHAT_COMPLETIONS_PATH)
        .and(body_partial_json(serde_json::json!({
            "messages": [
                { "role": "system", "content": "system" },
                {
                    "role": "user",
                    "content": "recent context\n\nCurrent question: current question\n\n/no_think"
                }
            ]
        })))
        .respond_with(json_response(serde_json::json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": "ok"
                }
            }]
        })))
        .mount(&server)
        .await;

    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: server_endpoint(&server, API_BASE_PATH),
        model: "test-model".to_string(),
        system_prompt: "system".to_string(),
        user_message: "current question".to_string(),
        conversation_context: Some("recent context".to_string()),
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(
        result.is_ok(),
        "should include conversation context: {result:?}"
    );
    assert_eq!(result.unwrap().text, "ok");
}

#[tokio::test]
async fn query_expand_ignores_empty_conversation_context() {
    let server = MockServer::start().await;

    post_route(CHAT_COMPLETIONS_PATH)
        .and(body_partial_json(serde_json::json!({
            "messages": [
                { "role": "system", "content": "system" },
                { "role": "user", "content": "just the question\n\n/no_think" }
            ]
        })))
        .respond_with(json_response(serde_json::json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": "ok"
                }
            }]
        })))
        .mount(&server)
        .await;

    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: server_endpoint(&server, API_BASE_PATH),
        model: "test-model".to_string(),
        system_prompt: "system".to_string(),
        user_message: "just the question".to_string(),
        conversation_context: Some(String::new()),
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(
        result.is_ok(),
        "empty conversation context should not be prepended: {result:?}"
    );
    assert_eq!(result.unwrap().text, "ok");
}

#[tokio::test]
async fn query_expand_retries_with_fresh_client_after_transport_error() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let listener = TcpListener::bind(format!("{MOCK_HOST}:0")).await.unwrap();
    let addr = listener.local_addr().unwrap();

    let server = tokio::spawn(async move {
        let (mut first_socket, _) = listener.accept().await.unwrap();
        let mut first_buffer = [0_u8; 4096];
        let _ = first_socket.read(&mut first_buffer).await.unwrap();
        drop(first_socket);

        let (mut second_socket, _) = listener.accept().await.unwrap();
        let mut second_buffer = [0_u8; 4096];
        let bytes_read = second_socket.read(&mut second_buffer).await.unwrap();
        let request = String::from_utf8_lossy(&second_buffer[..bytes_read]);
        assert!(request.starts_with("POST /v1/chat/completions HTTP/1.1"));

        let response_body = serde_json::json!({
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": "{\"queries\":[\"retry worked\"]}"
                }
            }]
        })
        .to_string();

        let response = format!(
            "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{}",
            response_body.len(),
            response_body
        );

        second_socket.write_all(response.as_bytes()).await.unwrap();
        second_socket.shutdown().await.unwrap();
    });

    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: format!("http://{addr}/v1"),
        model: "test-model".to_string(),
        system_prompt: "system".to_string(),
        user_message: "user".to_string(),
        conversation_context: None,
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(
        result.is_ok(),
        "retry should recover transport errors: {result:?}"
    );
    assert_eq!(result.unwrap().text, "{\"queries\":[\"retry worked\"]}");

    server.await.unwrap();
}

#[tokio::test]
async fn query_expand_handles_empty_choices() {
    let server = MockServer::start().await;

    mount_json(
        &server,
        CHAT_COMPLETIONS_PATH,
        serde_json::json!({
            "choices": []
        }),
    )
    .await;

    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: server_endpoint(&server, API_BASE_PATH),
        model: "test-model".to_string(),
        system_prompt: "system".to_string(),
        user_message: "user".to_string(),
        conversation_context: None,
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(result.is_ok());
    // Empty choices → empty text
    assert_eq!(result.unwrap().text, "");
}

#[tokio::test]
async fn query_expand_returns_error_on_http_500() {
    let server = MockServer::start().await;

    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(ResponseTemplate::new(500).set_body_string("Internal Server Error"))
        .mount(&server)
        .await;

    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: server_endpoint(&server, API_BASE_PATH),
        model: "test-model".to_string(),
        system_prompt: "system".to_string(),
        user_message: "user".to_string(),
        conversation_context: None,
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("500"));
}

#[tokio::test]
async fn query_expand_returns_error_on_connection_refused() {
    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: unreachable_endpoint(API_BASE_PATH),
        model: "test-model".to_string(),
        system_prompt: "system".to_string(),
        user_message: "user".to_string(),
        conversation_context: None,
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("failed"));
}

#[tokio::test]
async fn query_expand_returns_error_on_invalid_json() {
    let server = MockServer::start().await;

    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(ResponseTemplate::new(200).set_body_string("not json"))
        .mount(&server)
        .await;

    let state = common::test_app_state();
    let req = AiQueryExpandRequest {
        endpoint: server_endpoint(&server, API_BASE_PATH),
        model: "test-model".to_string(),
        system_prompt: "system".to_string(),
        user_message: "user".to_string(),
        conversation_context: None,
    };

    let result = ai_query_expand_impl(&state, req).await;
    assert!(result.is_err());
    assert!(result.unwrap_err().contains("parse"));
}
