use super::*;

pub fn list_global_memories_impl(state: &AppState) -> Result<Vec<AiMemory>, String> {
    tracing::debug!("list_global_memories: start");
    let conn = lock_memory_db(state)?;
    let memories = storage::list_memories_scoped(&conn, MemoryScope::Global, None)?;
    tracing::debug!(count = memories.len(), "list_global_memories: done");
    Ok(memories)
}

pub fn list_group_memories_impl(state: &AppState, group_id: &str) -> Result<Vec<AiMemory>, String> {
    tracing::debug!(group_id, "list_group_memories: start");
    let conn = lock_memory_db(state)?;
    let memories = storage::list_memories_scoped(&conn, MemoryScope::Group, Some(group_id))?;
    tracing::debug!(
        group_id,
        count = memories.len(),
        "list_group_memories: done"
    );
    Ok(memories)
}

pub fn list_connection_memories_impl(
    state: &AppState,
    connection_id: &str,
) -> Result<Vec<AiMemory>, String> {
    tracing::debug!(connection_id, "list_connection_memories: start");
    let conn = lock_memory_db(state)?;
    let memories =
        storage::list_memories_scoped(&conn, MemoryScope::Connection, Some(connection_id))?;
    tracing::debug!(
        connection_id,
        count = memories.len(),
        "list_connection_memories: done"
    );
    Ok(memories)
}

pub fn delete_memory_impl(state: &AppState, request: &DeleteMemoryRequest) -> Result<(), String> {
    let memory_id = request.memory_id;
    tracing::debug!(memory_id, "delete_memory: start");
    let conn = lock_memory_db(state)?;

    let memory = storage::get_memory(&conn, memory_id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| {
            tracing::error!(memory_id, "delete_memory: not found");
            format!("Memory with id {memory_id} not found")
        })?;

    if let Some(expected_scope) = request.scope
        && memory.scope != expected_scope
    {
        return Err(format!("Memory with id {memory_id} not found"));
    }

    storage::delete_memory_vector_scoped(&conn, memory.owner(), memory_id)?;
    storage::delete_memory(&conn, memory_id).map_err(|error| error.to_string())?;
    drop(conn);
    emit_memories_changed(state);

    tracing::debug!(
        scope = memory.scope.as_str(),
        memory_id,
        "delete_memory: row and vector removed"
    );
    Ok(())
}

pub struct UpdatedMemory {
    pub previous: AiMemory,
    pub updated: AiMemory,
}

fn resolve_target_owner(
    conn: &rusqlite::Connection,
    existing: &AiMemory,
    request: &UpdateMemoryRequest,
) -> Result<Option<(MemoryScope, Option<String>)>, String> {
    let Some(target_scope) = request.scope else {
        return Ok(None);
    };
    let raw_id = match target_scope {
        MemoryScope::Global => None,
        MemoryScope::Group => request
            .group_id
            .as_deref()
            .or(existing.group_id.as_deref()),
        MemoryScope::Connection => request
            .connection_id
            .as_deref()
            .or(existing.connection_id.as_deref()),
    };
    let validated = validate_owner_exists(conn, target_scope, raw_id)?;
    Ok(Some((target_scope, validated)))
}

pub fn update_memory_impl(
    state: &AppState,
    request: &UpdateMemoryRequest,
) -> Result<UpdatedMemory, String> {
    let conn = lock_memory_db(state)?;
    let existing = storage::get_memory(&conn, request.memory_id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("Memory with id {} not found", request.memory_id))?;

    let target_owner = resolve_target_owner(&conn, &existing, request)?;
    let content = match request.content.as_deref() {
        Some(raw) => Some(normalize_content(raw)?),
        None => None,
    };
    let summary = match request.summary.as_deref() {
        Some(raw) => Some(normalize_summary(raw)?),
        None => None,
    };

    let owner_ref = target_owner.as_ref().map(|(scope, id)| MemoryOwner {
        scope: *scope,
        owner_id: id.as_deref(),
    });
    let update = MemoryUpdate {
        id: request.memory_id,
        owner: owner_ref,
        memory_type: request.memory_type,
        summary: summary.as_deref(),
        content: content.as_deref(),
    };
    let updated = storage::update_memory(&conn, &update)?
        .ok_or_else(|| format!("Memory with id {} not found", request.memory_id))?;

    let owner_changed = updated.scope != existing.scope || updated.owner_id() != existing.owner_id();
    if owner_changed {
        storage::delete_memory_vector_scoped(&conn, existing.owner(), existing.id)?;
    }

    Ok(UpdatedMemory {
        previous: existing,
        updated,
    })
}

pub async fn update_memory_full(
    state: &AppState,
    request: &UpdateMemoryRequest,
) -> Result<AiMemory, String> {
    tracing::debug!(memory_id = request.memory_id, "update_memory: start");
    let result = update_memory_impl(state, request)?;
    let embedded = embed::try_embed_memory(state, &result.updated).await;
    emit_memories_changed(state);
    tracing::debug!(
        memory_id = result.updated.id,
        scope = result.updated.scope.as_str(),
        embedded,
        "update_memory: done"
    );
    Ok(result.updated)
}

pub async fn move_memory_full(
    state: &AppState,
    request: &MoveMemoryRequest,
) -> Result<AiMemory, String> {
    tracing::debug!(
        memory_id = request.memory_id,
        from = request.from_scope.as_str(),
        to = request.to_scope.as_str(),
        "move_memory: start"
    );
    let existing = {
        let conn = lock_memory_db(state)?;
        storage::get_memory(&conn, request.memory_id)
            .map_err(|error| error.to_string())?
            .filter(|memory| memory.scope == request.from_scope)
            .ok_or_else(|| {
                format!(
                    "Memory with id {} not found at source scope",
                    request.memory_id
                )
            })?
    };

    let update_request = UpdateMemoryRequest {
        memory_id: existing.id,
        scope: Some(request.to_scope),
        group_id: request.to_group_id.clone(),
        connection_id: request.to_connection_id.clone(),
        memory_type: None,
        summary: None,
        content: None,
    };
    update_memory_full(state, &update_request).await
}
