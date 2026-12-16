pub mod compose;
pub mod skills;
pub mod storage;
pub mod types;

use rusqlite::Connection;

use crate::ai::harness::instructions::{
    InstructionSet, ResolvedSkill, ScopeLabel, TurnPreparation,
};
use crate::db::{connection_groups, connections};
use types::{ConnectionOwners, EffectiveSkills, GroupOwner, InstructionEntry};

pub fn resolve_owners(conn: &Connection, profile_id: &str) -> Result<ConnectionOwners, String> {
    let record = connections::get_connection(conn, profile_id)
        .map_err(|error| error.to_string())?
        .ok_or_else(|| format!("Connection '{profile_id}' not found"))?;
    let group = match record.group_id.as_deref() {
        Some(group_id) => connection_groups::get_group(conn, group_id)
            .map_err(|error| error.to_string())?
            .map(|found| GroupOwner {
                id: found.id,
                name: found.name,
            }),
        None => None,
    };
    Ok(ConnectionOwners {
        connection_id: record.id,
        connection_name: record.name,
        group,
    })
}

pub fn effective_instructions(
    conn: &Connection,
    owners: &ConnectionOwners,
) -> Result<Vec<InstructionEntry>, String> {
    let stored = storage::list_instructions(conn).map_err(|error| error.to_string())?;
    Ok(compose::effective_instructions(&stored, owners))
}

pub fn effective_skills(
    conn: &Connection,
    owners: &ConnectionOwners,
) -> Result<EffectiveSkills, String> {
    let stored = storage::list_skills(conn).map_err(|error| error.to_string())?;
    Ok(skills::effective_skills(stored, owners))
}

pub fn instruction_set(
    conn: &Connection,
    owners: &ConnectionOwners,
) -> Result<InstructionSet, String> {
    let entries = effective_instructions(conn, owners)?;
    Ok(compose::instruction_set(&entries, owners))
}

pub struct SkillRequest<'a> {
    pub owners: &'a ConnectionOwners,
    pub name: &'a str,
}

pub fn resolve_user_skill(
    conn: &Connection,
    request: &SkillRequest<'_>,
) -> Result<ResolvedSkill, String> {
    let effective = effective_skills(conn, request.owners)?;
    let unknown = || format!("No skill named /{} for this connection", request.name);
    let entry = effective.find(request.name).ok_or_else(unknown)?;
    if !entry.skill.invocation.user_can_run() {
        return Err(format!(
            "/{} can only be loaded by the assistant",
            request.name
        ));
    }
    Ok(ResolvedSkill {
        name: entry.skill.name.clone(),
        scope: ScopeLabel {
            scope: entry.skill.scope,
            owner_label: entry.owner_label.clone(),
        },
        body: entry.skill.body.clone(),
    })
}

pub struct PreparationRequest<'a> {
    pub profile_id: &'a str,
    pub skill: Option<&'a str>,
}

fn prepare_for_owners(
    conn: &Connection,
    owners: &ConnectionOwners,
    skill: Option<&str>,
) -> Result<TurnPreparation, String> {
    let instructions = instruction_set(conn, owners)?;
    let memory_index = crate::ai_memory::index::compose_memory_index(conn, owners)?;
    let Some(name) = skill else {
        return Ok(TurnPreparation {
            instructions,
            memory_index,
            skill: None,
        });
    };
    let resolved = resolve_user_skill(conn, &SkillRequest { owners, name })?;
    Ok(TurnPreparation {
        instructions,
        memory_index,
        skill: Some(resolved),
    })
}

pub fn turn_preparation(
    conn: &Connection,
    request: &PreparationRequest<'_>,
) -> Result<TurnPreparation, String> {
    let owners = match resolve_owners(conn, request.profile_id) {
        Ok(owners) => owners,
        Err(error) if request.skill.is_none() => {
            tracing::warn!(%error, "assistant turn runs without saved instructions");
            return Ok(TurnPreparation::default());
        }
        Err(error) => return Err(error),
    };
    prepare_for_owners(conn, &owners, request.skill)
}
