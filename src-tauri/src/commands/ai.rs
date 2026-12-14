pub mod activity;
pub mod mcp;
pub mod sessions;

use crate::ai::types::{AiModelInfo, AiModelsResponse, OpenAiModelsApiResponse};
use std::time::Duration;

const LIST_MODELS_TIMEOUT: Duration = Duration::from_secs(5);

const EMBEDDING_KEYWORDS: &[&str] = &["embed", "nomic", "bge", "e5-", "e5_", "minilm", "jina"];

const CHAT_MODEL_TYPE_MARKERS: [&str; 3] = ["chat", "completion", "generate"];

fn has_embedding_capability_flag(
    capabilities: &serde_json::Map<String, serde_json::Value>,
) -> bool {
    capabilities
        .get("embedding")
        .and_then(|value| value.as_bool())
        == Some(true)
}

fn has_embedding_capability_type(
    capabilities: &serde_json::Map<String, serde_json::Value>,
) -> bool {
    capabilities
        .get("type")
        .and_then(|value| value.as_str())
        .is_some_and(|capability_type| capability_type.to_lowercase().contains("embed"))
}

fn capabilities_declare_embedding(capabilities: Option<&serde_json::Value>) -> bool {
    let Some(capabilities) = capabilities.and_then(|value| value.as_object()) else {
        return false;
    };
    has_embedding_capability_flag(capabilities) || has_embedding_capability_type(capabilities)
}

pub fn categorise_model(entry: &crate::ai::types::OpenAiModelEntry) -> String {
    if let Some(ref model_type) = entry.model_type {
        let mt = model_type.to_lowercase();
        if mt.contains("embed") {
            return "embedding".to_string();
        }
        let names_chat_model = CHAT_MODEL_TYPE_MARKERS
            .iter()
            .any(|marker| mt.contains(marker));
        if names_chat_model {
            return "chat".to_string();
        }
    }

    if capabilities_declare_embedding(entry.capabilities.as_ref()) {
        return "embedding".to_string();
    }

    let id_lower = entry.id.to_lowercase();
    for keyword in EMBEDDING_KEYWORDS {
        if id_lower.contains(keyword) {
            return "embedding".to_string();
        }
    }

    "chat".to_string()
}

pub async fn list_ai_models_impl(endpoint_base: String) -> Result<AiModelsResponse, String> {
    let url = crate::ai::url::normalise_openai_url(&endpoint_base, "models");

    tracing::info!(url = %url, "listing AI models");

    let client = crate::http_client_builder()
        .timeout(LIST_MODELS_TIMEOUT)
        .build()
        .map_err(|error| format!("Failed to create HTTP client: {error}"))?;

    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|error| format!("Failed to connect to model endpoint: {error}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response
            .text()
            .await
            .unwrap_or_else(|_| "<failed to read body>".to_string());
        return Err(format!("HTTP {status}: {body}"));
    }

    let api_response: OpenAiModelsApiResponse = response
        .json()
        .await
        .map_err(|error| format!("Failed to parse models response: {error}"))?;

    let models = api_response
        .data
        .iter()
        .map(|entry| AiModelInfo {
            id: entry.id.clone(),
            name: None,
            category: categorise_model(entry),
        })
        .collect();

    Ok(AiModelsResponse { models })
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn list_ai_models(endpoint: String) -> Result<AiModelsResponse, String> {
    list_ai_models_impl(endpoint).await
}
