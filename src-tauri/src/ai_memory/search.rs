use std::time::{Duration, Instant};

use crate::schema_index::embeddings::{self, EmbeddingCall, EmbeddingInput, EmbeddingModel};
use crate::schema_index::embeddings_cache::EmbeddingCacheKey;
use crate::state::AppState;

use super::embedding_to_bytes;
use super::storage::{global_vec_table_name, group_vec_table_name, map_memory_row, vec_table_name};
use super::types::{AiMemory, MemoryScope};
use super::{EmbeddingConfig, read_embedding_config};

use rusqlite::{Connection, params};

pub const RECALL_MAX_DISTANCE: f64 = 0.45;
pub const RECALL_LIMIT: usize = 5;
pub const RECALL_TIMEOUT: Duration = Duration::from_secs(2);
pub const SEARCH_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_KNN_CANDIDATES: usize = 200;

struct ScoredMemory {
    memory: AiMemory,
    distance: f64,
}

struct KnnQuery<'a> {
    embedding_bytes: &'a [u8],
    neighbors: usize,
}

struct KnnTable<'a> {
    scope: MemoryScope,
    vec_table: &'a str,
}

pub struct MemorySearch<'a> {
    pub connection_id: &'a str,
    pub group_id: Option<&'a str>,
    pub query: &'a str,
    pub limit: usize,
    pub max_distance: Option<f64>,
    pub exclude_ids: &'a [i64],
    pub timeout: Duration,
}

fn knn_sql(vec_table: &str) -> String {
    format!(
        "SELECT m.id, m.scope, m.group_id, m.connection_id, m.memory_type, \
                m.summary, m.content, m.source, m.created_at, m.updated_at, v.distance \
         FROM {vec_table} v JOIN ai_memories m ON m.id = v.id \
         WHERE v.embedding MATCH ?1 AND k = ?2 ORDER BY v.distance"
    )
}

fn scored_memory_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ScoredMemory> {
    let memory = map_memory_row(row)?;
    let distance = row.get::<_, f64>(10)?;
    Ok(ScoredMemory { memory, distance })
}

fn is_missing_table_error(message: &str) -> bool {
    message.contains("no such table")
}

fn knn_one_table(
    conn: &Connection,
    table: KnnTable<'_>,
    query: &KnnQuery<'_>,
) -> Result<Vec<ScoredMemory>, String> {
    let KnnTable { scope, vec_table } = table;
    let mut stmt = match conn.prepare(&knn_sql(vec_table)) {
        Ok(statement) => statement,
        Err(error) if is_missing_table_error(&error.to_string()) => {
            tracing::debug!(
                vec_table,
                scope = scope.as_str(),
                "search_memories: vec table does not exist — skipping level"
            );
            return Ok(vec![]);
        }
        Err(error) => return Err(error.to_string()),
    };

    let rows = stmt
        .query_map(
            params![query.embedding_bytes, query.neighbors as i64],
            scored_memory_from_row,
        )
        .map_err(|error| error.to_string())?;

    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

fn load_search_embedding_config(
    state: &AppState,
    connection_id: &str,
) -> Result<Option<EmbeddingConfig>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|error| format!("DB lock: {error}"))?;
    match read_embedding_config(&conn) {
        Ok(config) => Ok(Some(config)),
        Err(error) => {
            tracing::debug!(connection_id, reason = %error, "search_memories: embedding not configured — returning empty");
            Ok(None)
        }
    }
}

async fn fetch_query_embedding(
    state: &AppState,
    config: &EmbeddingConfig,
    search: &MemorySearch<'_>,
) -> Result<Vec<f32>, String> {
    let EmbeddingConfig { endpoint, model } = config;
    let connection_id = search.connection_id;
    let query = search.query;
    if let Some(cached) = state.embedding_cache.get(model, query) {
        tracing::debug!(model = %model, connection_id, "search_memories: query embedding cache hit");
        return Ok(cached);
    }
    tracing::debug!(model = %model, connection_id, "search_memories: query embedding cache miss — calling embed_texts");
    let started = Instant::now();
    let call = EmbeddingCall {
        model: EmbeddingModel {
            base_url: endpoint,
            model,
        },
        request_timeout: search.timeout,
    };
    let input = EmbeddingInput::texts(vec![query.to_string()]);
    let vecs = embeddings::embed_texts_with_timeout(&state.http_client, call, input)
        .await
        .map_err(|error| error.to_string())?;
    let embedding = vecs.into_iter().next().ok_or("Empty embedding response")?;
    state
        .embedding_cache
        .insert(EmbeddingCacheKey::new(model, query), embedding.clone());
    tracing::debug!(
        model = %model,
        connection_id,
        elapsed_ms = started.elapsed().as_millis() as u64,
        "search_memories: query embedding ready"
    );
    Ok(embedding)
}

fn search_levels(
    conn: &Connection,
    search: &MemorySearch<'_>,
    knn_query: &KnnQuery<'_>,
) -> Result<Vec<ScoredMemory>, String> {
    let mut merged: Vec<ScoredMemory> = Vec::new();
    let global_table = KnnTable {
        scope: MemoryScope::Global,
        vec_table: &global_vec_table_name(),
    };
    merged.extend(knn_one_table(conn, global_table, knn_query)?);

    if let Some(group_id) = search.group_id {
        let group_table = KnnTable {
            scope: MemoryScope::Group,
            vec_table: &group_vec_table_name(group_id),
        };
        merged.extend(knn_one_table(conn, group_table, knn_query)?);
    }

    let connection_table = KnnTable {
        scope: MemoryScope::Connection,
        vec_table: &vec_table_name(search.connection_id),
    };
    merged.extend(knn_one_table(conn, connection_table, knn_query)?);
    Ok(merged)
}

fn select_memories(mut merged: Vec<ScoredMemory>, search: &MemorySearch<'_>) -> Vec<AiMemory> {
    merged.retain(|scored| {
        let excluded = search.exclude_ids.contains(&scored.memory.id);
        let too_far = search
            .max_distance
            .is_some_and(|cutoff| scored.distance > cutoff);
        !excluded && !too_far
    });
    merged.sort_by(|left, right| {
        left.distance
            .partial_cmp(&right.distance)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    merged.truncate(search.limit);
    merged.into_iter().map(|scored| scored.memory).collect()
}

pub async fn search_memories_impl(
    state: &AppState,
    search: &MemorySearch<'_>,
) -> Result<Vec<AiMemory>, String> {
    let connection_id = search.connection_id;
    let limit = search.limit;
    if limit == 0 || search.query.trim().is_empty() {
        return Ok(vec![]);
    }
    tracing::debug!(
        connection_id,
        has_group = search.group_id.is_some(),
        query_len = search.query.len(),
        limit,
        max_distance = ?search.max_distance,
        excluded = search.exclude_ids.len(),
        "search_memories: start"
    );

    let Some(config) = load_search_embedding_config(state, connection_id)? else {
        return Ok(vec![]);
    };
    let query_vec = fetch_query_embedding(state, &config, search).await?;
    let embedding_bytes = embedding_to_bytes(&query_vec);

    let knn_started = Instant::now();
    let conn = state
        .db
        .lock()
        .map_err(|error| format!("DB lock: {error}"))?;
    let neighbors = limit
        .saturating_add(search.exclude_ids.len())
        .clamp(1, MAX_KNN_CANDIDATES);
    let knn_query = KnnQuery {
        embedding_bytes: &embedding_bytes,
        neighbors,
    };
    let memories = select_memories(search_levels(&conn, search, &knn_query)?, search);

    tracing::debug!(
        connection_id,
        results = memories.len(),
        limit,
        elapsed_ms = knn_started.elapsed().as_millis() as u64,
        "search_memories: merged KNN complete"
    );

    Ok(memories)
}
