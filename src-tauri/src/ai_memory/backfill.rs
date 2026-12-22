use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use rusqlite::Connection;
use tauri::async_runtime::JoinHandle;

use crate::schema_index::embeddings::{self, EmbeddingCall, EmbeddingInput};
use crate::state::AppState;

use super::embed::store_embedding;
use super::storage;
use super::types::{AiMemory, embedding_text};
use super::{EmbeddingConfig, read_embedding_config};

pub const BACKFILL_BATCH_SIZE: usize = 16;
const BATCH_TIMEOUT: Duration = Duration::from_secs(30);

pub type VectorRebuildSlot = Arc<tokio::sync::Mutex<()>>;

struct Backfill {
    db: Arc<Mutex<Connection>>,
    http_client: reqwest::Client,
    slot: VectorRebuildSlot,
    config: EmbeddingConfig,
    memory_ids: Vec<i64>,
}

pub fn start_backfill(state: &AppState) -> Option<JoinHandle<()>> {
    let backfill = Backfill::for_missing_vectors(state)?;
    Some(tauri::async_runtime::spawn(backfill.run()))
}

impl Backfill {
    fn for_missing_vectors(state: &AppState) -> Option<Self> {
        let conn = state.db.lock().ok()?;
        let config = read_embedding_config(&conn).ok()?;
        let memory_ids = storage::list_memory_ids_without_vectors(&conn)
            .inspect_err(|error| tracing::warn!(%error, "memory backfill could not list memories"))
            .ok()?;
        if memory_ids.is_empty() {
            return None;
        }
        Some(Self {
            db: Arc::clone(&state.db),
            http_client: state.http_client.clone(),
            slot: Arc::clone(&state.memory_vector_rebuild),
            config,
            memory_ids,
        })
    }

    async fn run(self) {
        let Ok(_slot) = self.slot.try_lock() else {
            tracing::debug!("memory backfill skipped: vectors are already being rebuilt");
            return;
        };
        tracing::info!(count = self.memory_ids.len(), "memory backfill started");
        if let Err(error) = self.embed_all().await {
            tracing::warn!(%error, "memory backfill stopped until the next successful write");
        }
    }

    async fn embed_all(&self) -> Result<(), String> {
        for ids in self.memory_ids.chunks(BACKFILL_BATCH_SIZE) {
            self.embed_batch(ids).await?;
        }
        Ok(())
    }

    fn lock_database(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.db.lock().map_err(|error| format!("DB lock: {error}"))
    }

    fn load_batch(&self, ids: &[i64]) -> Result<Vec<AiMemory>, String> {
        let conn = self.lock_database()?;
        let memories =
            storage::get_memories_by_ids(&conn, ids).map_err(|error| error.to_string())?;
        storage::without_vectors(&conn, memories)
    }

    async fn embed_batch(&self, ids: &[i64]) -> Result<(), String> {
        let memories = self.load_batch(ids)?;
        let texts = memories
            .iter()
            .map(|memory| embedding_text(&memory.summary, &memory.content))
            .collect();
        let call = EmbeddingCall {
            model: self.config.embedding_model(),
            request_timeout: BATCH_TIMEOUT,
        };
        let embeddings = embeddings::embed_texts_with_timeout(
            &self.http_client,
            call,
            EmbeddingInput::texts(texts),
        )
        .await
        .map_err(|error| error.to_string())?;
        if embeddings.len() != memories.len() {
            return Err(format!(
                "Expected {} embeddings, got {}",
                memories.len(),
                embeddings.len()
            ));
        }
        self.store_batch(&memories, &embeddings)
    }

    fn store_batch(&self, memories: &[AiMemory], embeddings: &[Vec<f32>]) -> Result<(), String> {
        let conn = self.lock_database()?;
        for (memory, embedding) in memories.iter().zip(embeddings) {
            store_or_warn(&conn, memory, embedding);
        }
        Ok(())
    }
}

fn store_or_warn(conn: &Connection, memory: &AiMemory, embedding: &[f32]) {
    if let Err(error) = store_embedding(conn, memory, embedding) {
        tracing::warn!(memory_id = memory.id, %error, "memory backfill could not store a vector");
    }
}
