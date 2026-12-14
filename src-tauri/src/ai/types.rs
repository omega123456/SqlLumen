use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiTransport {
    ChatCompletions,
    Responses,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiModelInfo {
    pub id: String,
    pub name: Option<String>,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiModelsResponse {
    pub models: Vec<AiModelInfo>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OpenAiModelEntry {
    pub id: String,
    #[serde(default)]
    pub object: String,
    #[serde(rename = "type", default)]
    pub model_type: Option<String>,
    #[serde(default)]
    pub capabilities: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OpenAiModelsApiResponse {
    pub data: Vec<OpenAiModelEntry>,
}

#[derive(Debug, Serialize)]
pub struct EmbeddingApiRequest {
    pub model: String,
    pub input: Vec<String>,
    pub truncate: bool,
    pub encoding_format: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dimensions: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct EmbeddingApiResponse {
    pub data: Vec<EmbeddingData>,
}

#[derive(Debug, Deserialize)]
pub struct EmbeddingData {
    pub embedding: Vec<f32>,
    pub index: usize,
}
