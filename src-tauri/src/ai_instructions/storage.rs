use rusqlite::{Connection, OptionalExtension, Result, Row, params};

use super::types::{
    AiSkill, AssistantScope, ScopeOwner, SkillDraft, SkillInvocationMode, StoredInstructions,
};
use crate::timestamps::stored_timestamp_now;

const INSTRUCTION_COLUMNS: &str = "id, scope, group_id, connection_id, content, updated_at";
const SKILL_COLUMNS: &str = "id, scope, group_id, connection_id, name, description, argument_hint, invocation, body, created_at, updated_at";

fn invalid_text(column: usize, text: &str) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(
        column,
        rusqlite::types::Type::Text,
        format!("unexpected value '{text}'").into(),
    )
}

fn scope_column(row: &Row, column: usize) -> Result<AssistantScope> {
    let text: String = row.get(column)?;
    AssistantScope::parse(&text).ok_or_else(|| invalid_text(column, &text))
}

fn invocation_column(row: &Row, column: usize) -> Result<SkillInvocationMode> {
    let text: String = row.get(column)?;
    SkillInvocationMode::parse(&text).ok_or_else(|| invalid_text(column, &text))
}

fn instructions_row(row: &Row) -> Result<StoredInstructions> {
    Ok(StoredInstructions {
        id: row.get(0)?,
        scope: scope_column(row, 1)?,
        group_id: row.get(2)?,
        connection_id: row.get(3)?,
        content: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

fn skill_row(row: &Row) -> Result<AiSkill> {
    Ok(AiSkill {
        id: row.get(0)?,
        scope: scope_column(row, 1)?,
        group_id: row.get(2)?,
        connection_id: row.get(3)?,
        name: row.get(4)?,
        description: row.get(5)?,
        argument_hint: row.get(6)?,
        invocation: invocation_column(row, 7)?,
        body: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

pub fn list_instructions(conn: &Connection) -> Result<Vec<StoredInstructions>> {
    let sql = format!("SELECT {INSTRUCTION_COLUMNS} FROM ai_instructions ORDER BY id");
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], instructions_row)?;
    rows.collect()
}

pub fn find_instructions(
    conn: &Connection,
    owner: &ScopeOwner,
) -> Result<Option<StoredInstructions>> {
    let sql = format!(
        "SELECT {INSTRUCTION_COLUMNS} FROM ai_instructions
         WHERE scope = ?1 AND group_id IS ?2 AND connection_id IS ?3"
    );
    conn.query_row(
        &sql,
        params![
            owner.scope.as_str(),
            owner.group_id(),
            owner.connection_id()
        ],
        instructions_row,
    )
    .optional()
}

pub fn save_instructions(conn: &Connection, owner: &ScopeOwner, content: &str) -> Result<()> {
    if content.trim().is_empty() {
        return delete_instructions(conn, owner);
    }
    conn.execute(
        "INSERT INTO ai_instructions (scope, group_id, connection_id, content, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (scope, ifnull(group_id, ''), ifnull(connection_id, ''))
         DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
        params![
            owner.scope.as_str(),
            owner.group_id(),
            owner.connection_id(),
            content,
            stored_timestamp_now()
        ],
    )?;
    Ok(())
}

fn delete_instructions(conn: &Connection, owner: &ScopeOwner) -> Result<()> {
    conn.execute(
        "DELETE FROM ai_instructions WHERE scope = ?1 AND group_id IS ?2 AND connection_id IS ?3",
        params![
            owner.scope.as_str(),
            owner.group_id(),
            owner.connection_id()
        ],
    )?;
    Ok(())
}

pub fn list_skills(conn: &Connection) -> Result<Vec<AiSkill>> {
    let sql = format!("SELECT {SKILL_COLUMNS} FROM ai_skills ORDER BY name, id");
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], skill_row)?;
    rows.collect()
}

pub fn get_skill(conn: &Connection, id: i64) -> Result<Option<AiSkill>> {
    let sql = format!("SELECT {SKILL_COLUMNS} FROM ai_skills WHERE id = ?1");
    conn.query_row(&sql, [id], skill_row).optional()
}

pub struct SkillNameLookup<'a> {
    pub owner: &'a ScopeOwner,
    pub name: &'a str,
}

pub fn find_skill_id(conn: &Connection, lookup: &SkillNameLookup<'_>) -> Result<Option<i64>> {
    conn.query_row(
        "SELECT id FROM ai_skills
         WHERE scope = ?1 AND group_id IS ?2 AND connection_id IS ?3 AND name = ?4",
        params![
            lookup.owner.scope.as_str(),
            lookup.owner.group_id(),
            lookup.owner.connection_id(),
            lookup.name
        ],
        |row| row.get(0),
    )
    .optional()
}

pub struct SkillWrite<'a> {
    pub owner: &'a ScopeOwner,
    pub draft: &'a SkillDraft,
}

pub fn insert_skill(conn: &Connection, write: &SkillWrite<'_>) -> Result<i64> {
    let now = stored_timestamp_now();
    let draft = write.draft;
    conn.execute(
        "INSERT INTO ai_skills
         (scope, group_id, connection_id, name, description, argument_hint, invocation, body, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            write.owner.scope.as_str(),
            write.owner.group_id(),
            write.owner.connection_id(),
            draft.name,
            draft.description,
            draft.argument_hint,
            draft.invocation.as_str(),
            draft.body,
            now
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn update_skill(conn: &Connection, id: i64, write: &SkillWrite<'_>) -> Result<()> {
    let draft = write.draft;
    let updated = conn.execute(
        "UPDATE ai_skills SET scope = ?1, group_id = ?2, connection_id = ?3, name = ?4,
         description = ?5, argument_hint = ?6, invocation = ?7, body = ?8, updated_at = ?9
         WHERE id = ?10",
        params![
            write.owner.scope.as_str(),
            write.owner.group_id(),
            write.owner.connection_id(),
            draft.name,
            draft.description,
            draft.argument_hint,
            draft.invocation.as_str(),
            draft.body,
            stored_timestamp_now(),
            id
        ],
    )?;
    if updated == 0 {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

pub fn delete_skill(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("DELETE FROM ai_skills WHERE id = ?1", [id])?;
    Ok(())
}
