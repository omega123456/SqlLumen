use super::*;

#[cfg(not(coverage))]
pub(super) struct QueryEmbeddingRequest<'a> {
    profile_id: &'a str,
    queries: &'a [String],
    model: &'a str,
    endpoint: &'a str,
}

#[cfg(not(coverage))]
pub(super) async fn embed_search_queries(
    state: &AppState,
    request: &QueryEmbeddingRequest<'_>,
) -> Result<Vec<Vec<f32>>, String> {
    let QueryEmbeddingRequest {
        profile_id,
        queries,
        model,
        endpoint,
    } = *request;
    tracing::debug!(
        profile_id = %profile_id,
        query_count = queries.len(),
        model = %model,
        "semantic_search: embedding queries"
    );
    let mut query_vectors: Vec<Vec<f32>> = Vec::with_capacity(queries.len());
    let mut uncached_indices: Vec<usize> = Vec::new();
    for (index, query) in queries.iter().enumerate() {
        let cached_vec = state.embedding_cache.get(model, query);
        if cached_vec.is_none() {
            uncached_indices.push(index);
        }
        query_vectors.push(cached_vec.unwrap_or_default());
    }
    if uncached_indices.is_empty() {
        return Ok(query_vectors);
    }

    let uncached_texts = uncached_indices
        .iter()
        .map(|index| queries[*index].clone())
        .collect();
    let embedding_target = embeddings::EmbeddingModel {
        base_url: endpoint,
        model,
    };
    let input = embeddings::EmbeddingInput::texts(uncached_texts);
    let new_embeddings = embeddings::embed_texts(&state.http_client, embedding_target, input)
        .await
        .map_err(|error| format!("Embedding failed: {error}"))?;

    for (uncached_position, index) in uncached_indices.iter().enumerate() {
        query_vectors[*index] = new_embeddings[uncached_position].clone();
        let cache_key = EmbeddingCacheKey::new(model, &queries[*index]);
        state
            .embedding_cache
            .insert(cache_key, new_embeddings[uncached_position].clone());
    }
    Ok(query_vectors)
}

#[cfg(not(coverage))]
pub(super) struct SearchRun<'a> {
    state: &'a AppState,
    profile_id: &'a str,
    queries: &'a [String],
}

#[cfg(not(coverage))]
impl SearchRun<'_> {
    pub(super) fn base_results(
        &self,
        query_vectors: &[Vec<f32>],
    ) -> Result<Vec<SearchResult>, String> {
        let conn = self.state.db.lock().map_err(db_lock_error)?;
        let search_config = search::SearchConfig::default();
        tracing::debug!(
            profile_id = %self.profile_id,
            graph_depth = search::GRAPH_DEPTH,
            "semantic_search: running pipeline"
        );
        let search_queries = search::SearchQueries {
            connection_id: self.profile_id,
            query_texts: self.queries,
            query_vectors,
        };
        search::multi_query_search_configured(&conn, &search_queries, &search_config)
            .map_err(|error| format!("Search failed: {error}"))
    }

    pub(super) fn graph_expanded(
        &self,
        results: Vec<SearchResult>,
    ) -> Result<Vec<SearchResult>, String> {
        if results.is_empty() {
            return Ok(results);
        }
        let conn = self.state.db.lock().map_err(db_lock_error)?;
        let expansion = search::GraphExpansion {
            connection_id: self.profile_id,
            graph_depth: search::GRAPH_DEPTH,
            max_foreign_key_chunks: search::FOREIGN_KEY_FANOUT_CAP,
        };
        search::apply_graph_expansion(&conn, results, &expansion)
            .map_err(|error| format!("Graph expansion failed: {error}"))
    }
}

#[cfg(not(coverage))]
pub(super) struct SearchEndpoints {
    embedding_model: String,
    embedding_endpoint: String,
}

#[cfg(not(coverage))]
pub(super) fn read_search_endpoints(
    state: &AppState,
    profile_id: &str,
) -> Result<SearchEndpoints, String> {
    let embedding_model = read_setting(&state.db, EMBEDDING_MODEL_SETTING)?;
    let embedding_endpoint = read_embedding_endpoint(&state.db)?;
    tracing::debug!(
        profile_id = %profile_id,
        embedding_model = %embedding_model,
        embedding_endpoint_set = !embedding_endpoint.is_empty(),
        "semantic_search: resolved embedding configuration"
    );
    Ok(SearchEndpoints {
        embedding_model,
        embedding_endpoint,
    })
}

#[cfg(not(coverage))]
pub(crate) async fn assistant_search(
    state: &AppState,
    lease: &crate::mysql::registry::PoolLease,
    query: &str,
) -> Result<Vec<SearchResult>, String> {
    use crate::ai::tools::database::semantic_search::{order_by_relevance, visible};
    let profile_id = &lease.params.profile_id;
    let endpoints = read_search_endpoints(state, profile_id)?;
    let queries = [query.to_owned()];
    let request = QueryEmbeddingRequest {
        profile_id,
        queries: &queries,
        model: &endpoints.embedding_model,
        endpoint: &endpoints.embedding_endpoint,
    };
    let vectors = embed_search_queries(state, &request).await?;
    let run = SearchRun {
        state,
        profile_id,
        queries: &queries,
    };
    let mut candidates = run.base_results(&vectors)?;
    order_by_relevance(lease, &mut candidates);
    let current = visible(lease, candidates.clone()).await?;
    if lease.retired.is_cancelled() {
        return Err("Connection changed".into());
    }
    let mut originals: std::collections::HashMap<_, _> = candidates
        .into_iter()
        .map(|candidate| (candidate.chunk_id, candidate))
        .collect();
    let seed_count = current.len();
    let seeds = current
        .into_iter()
        .filter_map(|result| originals.remove(&result.chunk_id))
        .collect();
    let mut expanded = run.graph_expanded(seeds)?;
    order_by_relevance(lease, &mut expanded[seed_count..]);
    visible(lease, expanded).await
}
