use std::time::{Duration, Instant};

use crate::schema_index::embeddings::{self, EmbeddingCall, EmbeddingInput, EmbeddingModel};
use crate::state::AppState;

use super::storage;
use super::types::{AiMemory, MemoryVector, embedding_text};
use super::{EmbeddingConfig, read_embedding_config};

const WRITE_EMBED_TIMEOUT: Duration = Duration::from_secs(5);

fn single_embedding(vecs: Vec<Vec<f32>>) -> Result<Vec<f32>, String> {
    let embedding_count = vecs.len();
    let mut embeddings = vecs.into_iter();
    match (embeddings.next(), embeddings.next()) {
        (Some(embedding), None) => Ok(embedding),
        _ => Err(format!(
            "Expected 1 embedding from embed_texts, got {embedding_count}"
        )),
    }
}

fn load_config(state: &AppState) -> Option<EmbeddingConfig> {
    let conn = state.db.lock().ok()?;
    match read_embedding_config(&conn) {
        Ok(config) => Some(config),
        Err(reason) => {
            tracing::debug!(%reason, "memory embed skipped: embedding not configured");
            None
        }
    }
}

pub async fn embed_single_memory(
    state: &AppState,
    config: &EmbeddingConfig,
    memory: &AiMemory,
) -> Result<(), String> {
    let text = embedding_text(&memory.summary, &memory.content);
    let call = EmbeddingCall {
        model: EmbeddingModel {
            base_url: &config.endpoint,
            model: &config.model,
        },
        request_timeout: WRITE_EMBED_TIMEOUT,
    };
    let input = EmbeddingInput::texts(vec![text]);
    let vecs = embeddings::embed_texts_with_timeout(&state.http_client, call, input)
        .await
        .map_err(|error| error.to_string())?;
    let embedding = single_embedding(vecs)?;
    let dim = embedding.len();
    if dim == 0 {
        return Err("Embedding vector was empty".to_string());
    }
    let conn = state
        .db
        .lock()
        .map_err(|error| format!("DB lock: {error}"))?;
    let table_name = storage::ensure_vec_table_for_scope(&conn, memory.owner(), dim)?;
    let vector = MemoryVector {
        memory_id: memory.id,
        embedding: &embedding,
    };
    storage::upsert_memory_vector(&conn, &table_name, &vector).map_err(|error| error.to_string())
}

pub async fn try_embed_memory(state: &AppState, memory: &AiMemory) -> bool {
    let Some(config) = load_config(state) else {
        return false;
    };
    let started = Instant::now();
    match embed_single_memory(state, &config, memory).await {
        Ok(()) => {
            tracing::debug!(
                memory_id = memory.id,
                scope = memory.scope.as_str(),
                model = %config.model,
                elapsed_ms = started.elapsed().as_millis() as u64,
                "memory vector stored"
            );
            true
        }
        Err(error) => {
            tracing::warn!(
                memory_id = memory.id,
                scope = memory.scope.as_str(),
                model = %config.model,
                %error,
                "best-effort memory embedding failed; keeping SQLite row"
            );
            false
        }
    }
}
