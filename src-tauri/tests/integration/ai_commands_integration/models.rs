use crate::common::mock_http::{
    API_BASE_PATH, CHAT_COMPLETIONS_PATH, MODELS_PATH, get_route, json_response, server_endpoint,
    unreachable_endpoint,
};
use sqllumen_lib::commands::ai::{categorise_model, list_ai_models_impl};
use wiremock::{MockServer, ResponseTemplate};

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
fn categorise_type_field_takes_precedence_over_chat_like_model_name() {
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
