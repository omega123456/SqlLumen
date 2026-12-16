use super::*;

pub(super) fn lock_memory_db(
    state: &AppState,
) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, String> {
    state.db.lock().map_err(|error| format!("DB lock: {error}"))
}

pub(super) fn validate_owner_exists(
    conn: &rusqlite::Connection,
    scope: MemoryScope,
    owner_id: Option<&str>,
) -> Result<Option<String>, String> {
    match scope {
        MemoryScope::Global => Ok(None),
        MemoryScope::Group => {
            let gid = owner_id
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .ok_or_else(|| "group scope requires a groupId".to_string())?;
            connection_groups::get_group(conn, gid)
                .map_err(|error| error.to_string())?
                .ok_or_else(|| format!("Group '{gid}' not found"))?;
            Ok(Some(gid.to_string()))
        }
        MemoryScope::Connection => {
            let cid = owner_id
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .ok_or_else(|| "connection scope requires a connectionId".to_string())?;
            connections::get_connection(conn, cid)
                .map_err(|error| error.to_string())?
                .ok_or_else(|| format!("Connection '{cid}' not found"))?;
            Ok(Some(cid.to_string()))
        }
    }
}

fn resolve_request_owner(
    state: &AppState,
    request: &SaveMemoryRequest,
) -> Result<Option<String>, String> {
    let session = request
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty());
    if let Some(session_id) = session {
        return resolve_save_owner(state, session_id, request.scope);
    }
    let direct_id = match request.scope {
        MemoryScope::Global => None,
        MemoryScope::Group => request.group_id.as_deref(),
        MemoryScope::Connection => request.connection_id.as_deref(),
    };
    let conn = lock_memory_db(state)?;
    validate_owner_exists(&conn, request.scope, direct_id)
}

pub fn save_memory_impl(
    state: &AppState,
    request: &SaveMemoryRequest,
) -> Result<AiMemory, String> {
    let content = normalize_content(&request.content)?;
    let summary = resolve_summary(request.summary.as_deref(), &content)?;
    let memory_type = request.memory_type.unwrap_or_default();
    let owner_id = resolve_request_owner(state, request)?;

    let conn = lock_memory_db(state)?;
    let write = MemoryWrite {
        owner: MemoryOwner {
            scope: request.scope,
            owner_id: owner_id.as_deref(),
        },
        memory_type,
        summary: &summary,
        content: &content,
        source: MemorySource::Manual,
    };
    let id = storage::insert_memory(&conn, &write)?;
    storage::get_memory(&conn, id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "Failed to read back inserted memory".to_string())
}

pub async fn save_memory_full(
    state: &AppState,
    request: &SaveMemoryRequest,
) -> Result<AiMemory, String> {
    tracing::debug!(
        scope = request.scope.as_str(),
        content_len = request.content.len(),
        "save_memory: start"
    );

    let memory = save_memory_impl(state, request)?;
    let embedded = embed::try_embed_memory(state, &memory).await;
    emit_memories_changed(state);

    tracing::debug!(
        memory_id = memory.id,
        scope = memory.scope.as_str(),
        embedded,
        "save_memory: done"
    );

    Ok(memory)
}
