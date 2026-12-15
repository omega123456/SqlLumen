use serde::{Deserialize, Serialize};

use super::helpers::lock_db;
use crate::ai::harness::budget::estimate_tokens;
use crate::ai_instructions::compose::compose_instructions_block;
use crate::ai_instructions::skills::{normalize_draft, validate_draft, validate_instructions};
use crate::ai_instructions::storage::{self, SkillNameLookup, SkillWrite};
use crate::ai_instructions::types::{
    AiSkill, AssistantScope, EffectiveSkills, InstructionEntry, ScopeOwner, SkillDraft,
    StoredInstructions,
};
use crate::ai_instructions::{effective_instructions, effective_skills, resolve_owners};
use crate::state::AppState;
#[cfg(not(coverage))]
use tauri::State;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveInstructionsRequest {
    pub scope: AssistantScope,
    pub owner_id: Option<String>,
    pub content: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSkillRequest {
    pub id: Option<i64>,
    pub scope: AssistantScope,
    pub owner_id: Option<String>,
    #[serde(flatten)]
    pub draft: SkillDraft,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionsPreview {
    pub entries: Vec<InstructionEntry>,
    pub composed: Option<String>,
    pub tokens: usize,
}

fn database_error(error: rusqlite::Error) -> String {
    tracing::warn!(%error, "assistant instructions storage failed");
    error.to_string()
}

fn scope_owner(scope: AssistantScope, owner_id: Option<&str>) -> Result<ScopeOwner, String> {
    let owner_id = owner_id.map(str::trim).filter(|text| !text.is_empty());
    let needs_owner = scope != AssistantScope::Global;
    let has_owner = owner_id.is_some();
    let mismatched = needs_owner != has_owner;
    if mismatched {
        return Err(format!(
            "The {} scope does not match the owner given",
            scope.as_str()
        ));
    }
    Ok(ScopeOwner {
        scope,
        owner_id: owner_id.map(str::to_string),
    })
}

pub fn list_ai_instructions_impl(state: &AppState) -> Result<Vec<StoredInstructions>, String> {
    let conn = lock_db(state)?;
    storage::list_instructions(&conn).map_err(database_error)
}

pub fn save_ai_instructions_impl(
    state: &AppState,
    request: &SaveInstructionsRequest,
) -> Result<Vec<StoredInstructions>, String> {
    validate_instructions(&request.content)?;
    let owner = scope_owner(request.scope, request.owner_id.as_deref())?;
    let conn = lock_db(state)?;
    storage::save_instructions(&conn, &owner, request.content.trim_end())
        .map_err(database_error)?;
    storage::list_instructions(&conn).map_err(database_error)
}

pub fn preview_ai_instructions_impl(
    state: &AppState,
    connection_id: &str,
) -> Result<InstructionsPreview, String> {
    let conn = lock_db(state)?;
    let owners = resolve_owners(&conn, connection_id)?;
    let entries = effective_instructions(&conn, &owners)?;
    let composed = compose_instructions_block(&entries);
    let tokens = composed.as_deref().map_or(0, estimate_tokens);
    Ok(InstructionsPreview {
        entries,
        composed,
        tokens,
    })
}

pub fn list_ai_skills_impl(state: &AppState) -> Result<Vec<AiSkill>, String> {
    let conn = lock_db(state)?;
    storage::list_skills(&conn).map_err(database_error)
}

fn ensure_unique_name(
    conn: &rusqlite::Connection,
    lookup: &SkillNameLookup<'_>,
    editing: Option<i64>,
) -> Result<(), String> {
    let existing = storage::find_skill_id(conn, lookup).map_err(database_error)?;
    let clashes = existing.is_some() && existing != editing;
    if clashes {
        return Err(format!(
            "A skill named /{} already exists in this scope",
            lookup.name
        ));
    }
    Ok(())
}

pub fn save_ai_skill_impl(state: &AppState, request: &SaveSkillRequest) -> Result<AiSkill, String> {
    let draft = normalize_draft(&request.draft);
    validate_draft(&draft)?;
    let owner = scope_owner(request.scope, request.owner_id.as_deref())?;
    let conn = lock_db(state)?;
    let lookup = SkillNameLookup {
        owner: &owner,
        name: &draft.name,
    };
    ensure_unique_name(&conn, &lookup, request.id)?;
    let write = SkillWrite {
        owner: &owner,
        draft: &draft,
    };
    let id = match request.id {
        Some(existing) => {
            storage::update_skill(&conn, existing, &write).map_err(database_error)?;
            existing
        }
        None => storage::insert_skill(&conn, &write).map_err(database_error)?,
    };
    storage::get_skill(&conn, id)
        .map_err(database_error)?
        .ok_or_else(|| "The skill was removed".to_string())
}

pub fn delete_ai_skill_impl(state: &AppState, id: i64) -> Result<(), String> {
    let conn = lock_db(state)?;
    storage::delete_skill(&conn, id).map_err(database_error)
}

pub fn list_effective_skills_impl(
    state: &AppState,
    connection_id: &str,
) -> Result<EffectiveSkills, String> {
    let conn = lock_db(state)?;
    let owners = resolve_owners(&conn, connection_id)?;
    effective_skills(&conn, &owners)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn list_ai_instructions(state: State<'_, AppState>) -> Result<Vec<StoredInstructions>, String> {
    list_ai_instructions_impl(&state)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn save_ai_instructions(
    payload: SaveInstructionsRequest,
    state: State<'_, AppState>,
) -> Result<Vec<StoredInstructions>, String> {
    save_ai_instructions_impl(&state, &payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn preview_ai_instructions(
    connection_id: String,
    state: State<'_, AppState>,
) -> Result<InstructionsPreview, String> {
    preview_ai_instructions_impl(&state, &connection_id)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn list_ai_skills(state: State<'_, AppState>) -> Result<Vec<AiSkill>, String> {
    list_ai_skills_impl(&state)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn save_ai_skill(
    payload: SaveSkillRequest,
    state: State<'_, AppState>,
) -> Result<AiSkill, String> {
    save_ai_skill_impl(&state, &payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn delete_ai_skill(id: i64, state: State<'_, AppState>) -> Result<(), String> {
    delete_ai_skill_impl(&state, id)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn list_effective_skills(
    connection_id: String,
    state: State<'_, AppState>,
) -> Result<EffectiveSkills, String> {
    list_effective_skills_impl(&state, &connection_id)
}
