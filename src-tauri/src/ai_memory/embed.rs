use std::time::{Duration, Instant};

use rusqlite::Connection;

use crate::schema_index::embeddings::{self, EmbeddingCall, EmbeddingInput, EmbeddingModel};
use crate::state::AppState;

use super::backfill;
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
    let conn = state
        .db
        .lock()
        .map_err(|error| format!("DB lock: {error}"))?;
    store_embedding(&conn, memory, &embedding)
}

pub(super) fn store_embedding(
    conn: &Connection,
    embedded: &AiMemory,
    embedding: &[f32],
) -> Result<(), String> {
    if embedding.is_empty() {
        return Err("Embedding vector was empty".to_string());
    }
    if !is_still_current(conn, embedded)? {
        tracing::debug!(
            memory_id = embedded.id,
            "memory changed while it was embedded; vector dropped"
        );
        return Ok(());
    }
    let table_name = storage::ensure_vec_table_for_scope(conn, embedded.owner(), embedding.len())?;
    let vector = MemoryVector {
        memory_id: embedded.id,
        embedding,
    };
    storage::upsert_memory_vector(conn, &table_name, &vector).map_err(|error| error.to_string())
}

fn is_still_current(conn: &Connection, embedded: &AiMemory) -> Result<bool, String> {
    let stored = storage::get_memory(conn, embedded.id).map_err(|error| error.to_string())?;
    Ok(stored.is_some_and(|memory| {
        memory.owner() == embedded.owner()
            && memory.summary == embedded.summary
            && memory.content == embedded.content
    }))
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
            backfill::start_backfill(state);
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
