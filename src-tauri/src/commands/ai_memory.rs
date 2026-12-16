use super::helpers::resolve_session_profile;
use crate::ai_memory::reembed::ReembedTarget;
use crate::ai_memory::types::{
    AiMemory, MemoryOwner, MemoryReembedProgress, MemoryScope, MemorySource, MemoryType,
    MemoryUpdate, MemoryWrite, normalize_content, normalize_summary, resolve_summary,
};
use crate::ai_memory::{embed, reembed, search, storage};
use crate::db::{connection_groups, connections};
use crate::state::AppState;
use serde::Deserialize;

#[cfg(not(coverage))]
use tauri::{Emitter, State};

mod memory_management;
mod memory_save;
pub use memory_management::*;
pub use memory_save::*;

pub const MEMORIES_CHANGED_EVENT: &str = "ai-memories-changed";

pub fn emit_memories_changed(state: &AppState) {
    #[cfg(not(coverage))]
    if let Some(app_handle) = &state.app_handle
        && let Err(error) = app_handle.emit(MEMORIES_CHANGED_EVENT, ())
    {
        tracing::warn!(%error, "failed to emit ai-memories-changed event");
    }
    #[cfg(coverage)]
    let _ = state;
}

pub fn resolve_save_owner(
    state: &AppState,
    session_id: &str,
    scope: MemoryScope,
) -> Result<Option<String>, String> {
    let profile_id = resolve_session_profile(state, session_id)?;

    match scope {
        MemoryScope::Connection => Ok(Some(profile_id)),
        MemoryScope::Global => Ok(None),
        MemoryScope::Group => {
            let conn = state
                .db
                .lock()
                .map_err(|error| format!("DB lock: {error}"))?;
            let record = connections::get_connection(&conn, &profile_id)
                .map_err(|error| error.to_string())?
                .ok_or_else(|| format!("Connection '{profile_id}' not found"))?;
            record
                .group_id
                .ok_or_else(|| {
                    tracing::warn!(
                        connection_id = %profile_id,
                        "save_memory: group scope requested but connection has no group"
                    );
                    format!(
                        "Connection '{}' is not in a group — cannot save a group-scoped memory",
                        record.name
                    )
                })
                .map(Some)
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveMemoryRequest {
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub connection_id: Option<String>,
    #[serde(default)]
    pub group_id: Option<String>,
    pub scope: MemoryScope,
    #[serde(default)]
    pub memory_type: Option<MemoryType>,
    #[serde(default)]
    pub summary: Option<String>,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMemoryRequest {
    pub memory_id: i64,
    #[serde(default)]
    pub scope: Option<MemoryScope>,
    #[serde(default)]
    pub group_id: Option<String>,
    #[serde(default)]
    pub connection_id: Option<String>,
    #[serde(default)]
    pub memory_type: Option<MemoryType>,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub content: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteMemoryRequest {
    #[serde(default)]
    pub scope: Option<MemoryScope>,
    pub memory_id: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveMemoryRequest {
    pub memory_id: i64,
    pub from_scope: MemoryScope,
    pub to_scope: MemoryScope,
    #[serde(default)]
    pub from_group_id: Option<String>,
    #[serde(default)]
    pub from_connection_id: Option<String>,
    #[serde(default)]
    pub to_group_id: Option<String>,
    #[serde(default)]
    pub to_connection_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMemoriesRequest {
    pub session_id: String,
    pub query: String,
    pub limit: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchOwners {
    pub connection_id: String,
    pub group_id: Option<String>,
}

pub fn resolve_search_owners(state: &AppState, session_id: &str) -> Result<SearchOwners, String> {
    let profile_id = resolve_session_profile(state, session_id)?;
    let conn = state
        .db
        .lock()
        .map_err(|error| format!("DB lock: {error}"))?;
    let group_id = connections::get_connection(&conn, &profile_id)
        .map_err(|error| error.to_string())?
        .and_then(|record| record.group_id);
    Ok(SearchOwners {
        connection_id: profile_id,
        group_id,
    })
}

pub fn reembed_targets(state: &AppState) -> Result<Vec<ReembedTarget>, String> {
    let conn = state
        .db
        .lock()
        .map_err(|error| format!("DB lock: {error}"))?;

    let mut targets: Vec<ReembedTarget> = Vec::new();

    targets.push(ReembedTarget {
        scope: MemoryScope::Global,
        owner_id: None,
        owner_key: "global".to_string(),
    });

    for group in connection_groups::list_groups(&conn).map_err(|error| error.to_string())? {
        let owner_key = format!("group_{}", group.id);
        targets.push(ReembedTarget {
            scope: MemoryScope::Group,
            owner_id: Some(group.id),
            owner_key,
        });
    }

    for record in connections::list_connections(&conn).map_err(|error| error.to_string())? {
        targets.push(ReembedTarget {
            scope: MemoryScope::Connection,
            owner_id: Some(record.id.clone()),
            owner_key: record.id,
        });
    }

    Ok(targets)
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn save_memory(
    payload: SaveMemoryRequest,
    state: State<'_, AppState>,
) -> Result<AiMemory, String> {
    save_memory_full(&state, &payload).await
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn update_memory(
    payload: UpdateMemoryRequest,
    state: State<'_, AppState>,
) -> Result<AiMemory, String> {
    update_memory_full(&state, &payload).await
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn list_global_memories(state: State<AppState>) -> Result<Vec<AiMemory>, String> {
    list_global_memories_impl(&state)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn list_group_memories(
    group_id: String,
    state: State<AppState>,
) -> Result<Vec<AiMemory>, String> {
    list_group_memories_impl(&state, &group_id)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn list_connection_memories(
    connection_id: String,
    state: State<AppState>,
) -> Result<Vec<AiMemory>, String> {
    list_connection_memories_impl(&state, &connection_id)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn delete_memory(payload: DeleteMemoryRequest, state: State<AppState>) -> Result<(), String> {
    delete_memory_impl(&state, &payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn move_memory(
    payload: MoveMemoryRequest,
    state: State<'_, AppState>,
) -> Result<AiMemory, String> {
    move_memory_full(&state, &payload).await
}

pub async fn search_session_memories(
    state: &AppState,
    request: &SearchMemoriesRequest,
) -> Result<Vec<AiMemory>, String> {
    let owners = resolve_search_owners(state, &request.session_id)?;
    let memory_search = search::MemorySearch {
        connection_id: &owners.connection_id,
        group_id: owners.group_id.as_deref(),
        query: &request.query,
        limit: request.limit,
        max_distance: None,
        exclude_ids: &[],
        timeout: search::SEARCH_TIMEOUT,
    };
    search::search_memories_impl(state, &memory_search).await
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn search_memories(
    payload: SearchMemoriesRequest,
    state: State<'_, AppState>,
) -> Result<Vec<AiMemory>, String> {
    search_session_memories(&state, &payload).await
}

pub async fn reembed_all_scopes<F>(state: &AppState, report_progress: F) -> Result<(), String>
where
    F: Fn(MemoryReembedProgress) + Clone + Send + 'static,
{
    for target in reembed_targets(state)? {
        reembed::reembed_scope_impl(state, target, report_progress.clone()).await?;
    }
    Ok(())
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn reembed_all_memories(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    reembed_all_scopes(&state, move |progress| {
        let _ = app_handle.emit("ai-memory-reembed-progress", &progress);
    })
    .await
}
