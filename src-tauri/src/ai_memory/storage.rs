use rusqlite::{Connection, OptionalExtension, Result, Row, params};

use super::embedding_to_bytes;
use super::types::{
    AiMemory, MemoryOwner, MemoryScope, MemorySource, MemoryType, MemoryUpdate, MemoryVector,
    MemoryWrite, embedding_text,
};
use crate::ai_instructions::types::ConnectionOwners;
use crate::schema_index::storage::sanitize_table_name;
use crate::timestamps::unix_seconds_now;

const MEMORY_COLUMNS: &str = "id, scope, group_id, connection_id, memory_type, summary, content, source, created_at, updated_at";

pub fn vec_table_name(connection_id: &str) -> String {
    format!("ai_memory_vectors_{}", sanitize_table_name(connection_id))
}

pub fn group_vec_table_name(group_id: &str) -> String {
    format!("ai_memory_vectors_group_{}", sanitize_table_name(group_id))
}

pub fn global_vec_table_name() -> String {
    "ai_memory_vectors_global".to_string()
}

pub fn vec_table_for_scope(scope: MemoryScope, owner_id: Option<&str>) -> Result<String, String> {
    match scope {
        MemoryScope::Connection => owner_id
            .map(vec_table_name)
            .ok_or_else(|| "connection scope requires a connection id".to_string()),
        MemoryScope::Group => owner_id
            .map(group_vec_table_name)
            .ok_or_else(|| "group scope requires a group id".to_string()),
        MemoryScope::Global => Ok(global_vec_table_name()),
    }
}

pub fn drop_all_memory_vec_tables(conn: &Connection) -> Result<usize> {
    let mut dropped = repair_broken_memory_vec_tables(conn)?;
    let (virtual_tables, other_tables) = list_memory_vec_tables(conn)?;
    for table in virtual_tables {
        if drop_safe_table(conn, &table)? {
            dropped += 1;
        }
    }
    for table in other_tables {
        if table_exists(conn, &table)? && drop_safe_table(conn, &table)? {
            dropped += 1;
        }
    }
    Ok(dropped)
}

pub fn repair_broken_memory_vec_tables(conn: &Connection) -> Result<usize> {
    let (virtual_tables, _) = list_memory_vec_tables(conn)?;
    let mut broken = Vec::new();
    for table in virtual_tables {
        let chunks = format!("{table}_chunks");
        if !table_exists(conn, &chunks)? {
            broken.push(table);
        }
    }
    if broken.is_empty() {
        return Ok(0);
    }
    let defensive = conn.db_config(rusqlite::config::DbConfig::SQLITE_DBCONFIG_DEFENSIVE)?;
    if defensive {
        tracing::warn!(
            tables = ?broken,
            "repair_broken_memory_vec_tables: SQLITE_DBCONFIG_DEFENSIVE is enabled, skipping repair"
        );
        return Ok(0);
    }
    let mut repaired = 0;
    for table in broken {
        if !is_safe_table_name(&table) {
            continue;
        }
        remove_broken_virtual_table_entry(conn, &table)?;
        drop_orphaned_shadow_tables(conn, &table)?;
        repaired += 1;
    }
    Ok(repaired)
}

fn is_safe_table_name(table: &str) -> bool {
    !table.is_empty()
        && table
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '_')
}

fn drop_safe_table(conn: &Connection, table: &str) -> Result<bool> {
    if !is_safe_table_name(table) {
        return Ok(false);
    }
    conn.execute_batch(&format!("DROP TABLE IF EXISTS {table}"))?;
    Ok(true)
}

fn list_memory_vec_tables(conn: &Connection) -> Result<(Vec<String>, Vec<String>)> {
    let mut stmt = conn.prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name LIKE 'ai_memory_vectors_%'",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
        })?
        .collect::<Result<Vec<_>>>()?;
    let mut virtual_tables = Vec::new();
    let mut other_tables = Vec::new();
    for (name, sql) in rows {
        let is_virtual = sql.as_deref().is_some_and(|text| {
            text.trim_start()
                .to_ascii_uppercase()
                .starts_with("CREATE VIRTUAL TABLE")
        });
        if is_virtual {
            virtual_tables.push(name);
            continue;
        }
        other_tables.push(name);
    }
    Ok((virtual_tables, other_tables))
}

fn table_exists(conn: &Connection, name: &str) -> Result<bool> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        params![name],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

fn remove_broken_virtual_table_entry(conn: &Connection, table: &str) -> Result<()> {
    conn.execute_batch("PRAGMA writable_schema = ON;")?;
    let delete_result = conn.execute(
        "DELETE FROM sqlite_master WHERE type = 'table' AND name = ?1",
        params![table],
    );
    let reset_result = conn.execute_batch("PRAGMA writable_schema = RESET;");
    delete_result?;
    reset_result
}

fn drop_orphaned_shadow_tables(conn: &Connection, base_table: &str) -> Result<()> {
    let prefix = format!("{base_table}_");
    let mut stmt =
        conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ?1")?;
    let pattern = format!("{prefix}%");
    let shadows: Vec<String> = stmt
        .query_map(params![pattern], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>>>()?;
    for shadow in shadows {
        if shadow.starts_with(&prefix) {
            drop_safe_table(conn, &shadow)?;
        }
    }
    Ok(())
}

pub fn insert_memory(conn: &Connection, write: &MemoryWrite<'_>) -> Result<i64, String> {
    write.owner.validate()?;
    let now = unix_seconds_now();
    conn.execute(
        "INSERT INTO ai_memories
         (scope, group_id, connection_id, memory_type, summary, content, source, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
        params![
            write.owner.scope.as_str(),
            write.owner.group_id(),
            write.owner.connection_id(),
            write.memory_type.as_str(),
            write.summary,
            write.content,
            write.source.as_str(),
            now,
        ],
    )
    .map_err(|error| error.to_string())?;
    Ok(conn.last_insert_rowid())
}

pub fn get_memory(conn: &Connection, memory_id: i64) -> Result<Option<AiMemory>> {
    let sql = format!("SELECT {MEMORY_COLUMNS} FROM ai_memories WHERE id = ?1");
    conn.query_row(&sql, params![memory_id], map_memory_row)
        .optional()
}

pub fn get_memories_by_ids(conn: &Connection, ids: &[i64]) -> Result<Vec<AiMemory>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let mut found = Vec::with_capacity(ids.len());
    for &id in ids {
        if let Some(memory) = get_memory(conn, id)? {
            found.push(memory);
        }
    }
    Ok(found)
}

pub fn list_memories_scoped(
    conn: &Connection,
    scope: MemoryScope,
    owner_id: Option<&str>,
) -> Result<Vec<AiMemory>, String> {
    let owner = MemoryOwner { scope, owner_id };
    owner.validate()?;
    let sql = format!(
        "SELECT {MEMORY_COLUMNS} FROM ai_memories
         WHERE scope = ?1 AND group_id IS ?2 AND connection_id IS ?3
         ORDER BY updated_at DESC, id DESC"
    );
    let mut stmt = conn.prepare(&sql).map_err(|error| error.to_string())?;
    let rows = stmt
        .query_map(
            params![scope.as_str(), owner.group_id(), owner.connection_id()],
            map_memory_row,
        )
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<Vec<_>>>()
        .map_err(|error| error.to_string())
}

pub fn list_effective_memories(
    conn: &Connection,
    owners: &ConnectionOwners,
) -> Result<Vec<AiMemory>> {
    let group_id = owners.group.as_ref().map(|group| group.id.as_str());
    let sql = format!(
        "SELECT {MEMORY_COLUMNS} FROM ai_memories
         WHERE scope = 'global'
            OR (scope = 'group' AND group_id = ?1)
            OR (scope = 'connection' AND connection_id = ?2)
         ORDER BY updated_at DESC, id DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![group_id, owners.connection_id], map_memory_row)?;
    rows.collect()
}

pub fn count_effective_memories(
    conn: &Connection,
    connection_id: &str,
    group_id: Option<&str>,
) -> Result<usize> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM ai_memories
         WHERE scope = 'global'
            OR (scope = 'group' AND group_id = ?1)
            OR (scope = 'connection' AND connection_id = ?2)",
        params![group_id, connection_id],
        |row| row.get(0),
    )?;
    Ok(usize::try_from(count).unwrap_or(0))
}

pub fn update_memory(
    conn: &Connection,
    update: &MemoryUpdate<'_>,
) -> Result<Option<AiMemory>, String> {
    let Some(existing) = get_memory(conn, update.id).map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let owner = update.owner.unwrap_or_else(|| existing.owner());
    owner.validate()?;
    let memory_type = update.memory_type.unwrap_or(existing.memory_type);
    let summary = update.summary.unwrap_or(&existing.summary);
    let content = update.content.unwrap_or(&existing.content);
    let vector_is_outdated = owner != existing.owner()
        || embedding_text(summary, content) != embedding_text(&existing.summary, &existing.content);
    if vector_is_outdated {
        delete_memory_vector_scoped(conn, existing.owner(), existing.id)?;
    }
    let now = unix_seconds_now();

    conn.execute(
        "UPDATE ai_memories
         SET scope = ?1, group_id = ?2, connection_id = ?3,
             memory_type = ?4, summary = ?5, content = ?6, updated_at = ?7
         WHERE id = ?8",
        params![
            owner.scope.as_str(),
            owner.group_id(),
            owner.connection_id(),
            memory_type.as_str(),
            summary,
            content,
            now,
            update.id,
        ],
    )
    .map_err(|error| error.to_string())?;

    get_memory(conn, update.id).map_err(|error| error.to_string())
}

pub fn delete_memory(conn: &Connection, memory_id: i64) -> Result<Option<AiMemory>> {
    let Some(existing) = get_memory(conn, memory_id)? else {
        return Ok(None);
    };
    conn.execute("DELETE FROM ai_memories WHERE id = ?1", params![memory_id])
        .map_err(|error| {
            tracing::error!(memory_id, %error, "delete_memory: failed to delete memory row");
            error
        })?;
    Ok(Some(existing))
}

pub fn delete_memories_for_connection(conn: &Connection, connection_id: &str) -> Result<()> {
    conn.execute(
        "DELETE FROM ai_memories WHERE scope = 'connection' AND connection_id = ?1",
        params![connection_id],
    )?;
    let table = vec_table_name(connection_id);
    conn.execute_batch(&format!("DROP TABLE IF EXISTS {table}"))?;
    Ok(())
}

pub fn delete_memories_for_group(conn: &Connection, group_id: &str) -> Result<()> {
    conn.execute(
        "DELETE FROM ai_memories WHERE scope = 'group' AND group_id = ?1",
        params![group_id],
    )?;
    let table = group_vec_table_name(group_id);
    conn.execute_batch(&format!("DROP TABLE IF EXISTS {table}"))?;
    Ok(())
}

pub fn get_memory_embedding_texts_scoped(
    conn: &Connection,
    scope: MemoryScope,
    owner_id: Option<&str>,
) -> Result<Vec<(i64, String)>, String> {
    let memories = list_memories_scoped(conn, scope, owner_id)?;
    let mut rows: Vec<(i64, String)> = memories
        .into_iter()
        .map(|memory| (memory.id, embedding_text(&memory.summary, &memory.content)))
        .collect();
    rows.sort_by_key(|(id, _)| *id);
    Ok(rows)
}

pub struct LexicalSearch<'a> {
    pub connection_id: &'a str,
    pub group_id: Option<&'a str>,
    pub query: &'a str,
    pub limit: usize,
}

pub fn search_memories_lexical(
    conn: &Connection,
    search: &LexicalSearch<'_>,
) -> Result<Vec<AiMemory>, String> {
    let mut matches = rank_memories_lexically(conn, search).map_err(|error| error.to_string())?;
    matches.truncate(search.limit);
    Ok(matches)
}

pub fn search_memories_without_vectors(
    conn: &Connection,
    search: &LexicalSearch<'_>,
) -> Result<Vec<AiMemory>, String> {
    let matches = rank_memories_lexically(conn, search).map_err(|error| error.to_string())?;
    let mut unindexed = without_vectors(conn, matches)?;
    unindexed.truncate(search.limit);
    Ok(unindexed)
}

fn rank_memories_lexically(conn: &Connection, search: &LexicalSearch<'_>) -> Result<Vec<AiMemory>> {
    let sql = format!(
        "SELECT {MEMORY_COLUMNS} FROM ai_memories
         WHERE scope = 'global'
            OR (scope = 'group' AND group_id = ?1)
            OR (scope = 'connection' AND connection_id = ?2)
         ORDER BY updated_at DESC, id DESC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let candidates: Vec<AiMemory> = stmt
        .query_map(
            params![search.group_id, search.connection_id],
            map_memory_row,
        )?
        .collect::<Result<Vec<_>>>()?;

    let lowered_query = search.query.trim().to_lowercase();
    if lowered_query.is_empty() {
        return Ok(Vec::new());
    }
    let terms: Vec<&str> = lowered_query.split_whitespace().collect();
    let mut scored: Vec<(usize, AiMemory)> = candidates
        .into_iter()
        .filter_map(|memory| {
            let score = lexical_match_score(&memory, &lowered_query, &terms);
            (score > 0).then_some((score, memory))
        })
        .collect();

    scored.sort_by(|left, right| {
        right
            .0
            .cmp(&left.0)
            .then_with(|| right.1.updated_at.cmp(&left.1.updated_at))
            .then_with(|| right.1.id.cmp(&left.1.id))
    });
    Ok(scored.into_iter().map(|(_, memory)| memory).collect())
}

fn lexical_match_score(memory: &AiMemory, lowered_query: &str, terms: &[&str]) -> usize {
    let summary_lower = memory.summary.to_lowercase();
    let content_lower = memory.content.to_lowercase();
    let mut score = 0;
    if summary_lower.contains(lowered_query) {
        score += 4;
    }
    if content_lower.contains(lowered_query) {
        score += 2;
    }
    for term in terms {
        if summary_lower.contains(term) {
            score += 2;
        }
        if content_lower.contains(term) {
            score += 1;
        }
    }
    score
}

pub fn ensure_vec_table(conn: &Connection, connection_id: &str, dim: usize) -> Result<String> {
    ensure_vec_table_named(conn, &vec_table_name(connection_id), dim)
}

pub fn ensure_vec_table_named(conn: &Connection, table: &str, dim: usize) -> Result<String> {
    conn.execute_batch(&format!(
        "CREATE VIRTUAL TABLE IF NOT EXISTS {table} USING vec0(id INTEGER PRIMARY KEY, embedding FLOAT[{dim}] distance_metric=cosine)"
    ))
    .map_err(|error| {
        tracing::error!(table, dim, %error, "ensure_vec_table: failed to create vec0 table");
        error
    })?;
    Ok(table.to_string())
}

pub fn ensure_vec_table_for_scope(
    conn: &Connection,
    owner: MemoryOwner<'_>,
    dim: usize,
) -> Result<String, String> {
    let table = vec_table_for_scope(owner.scope, owner.owner_id)?;
    ensure_vec_table_named(conn, &table, dim).map_err(|error| error.to_string())
}

pub fn insert_memory_vector(
    conn: &Connection,
    table_name: &str,
    vector: &MemoryVector<'_>,
) -> Result<()> {
    let memory_id = vector.memory_id;
    let bytes = embedding_to_bytes(vector.embedding);
    conn.execute(
        &format!("INSERT INTO {table_name} (id, embedding) VALUES (?1, ?2)"),
        params![memory_id, bytes],
    )
    .map_err(|error| {
        tracing::error!(table_name, memory_id, %error, "insert_memory_vector: failed to insert vector");
        error
    })?;
    Ok(())
}

pub fn upsert_memory_vector(
    conn: &Connection,
    table_name: &str,
    vector: &MemoryVector<'_>,
) -> Result<()> {
    delete_vector_from_table(conn, table_name, vector.memory_id)?;
    insert_memory_vector(conn, table_name, vector)
}

pub fn delete_vector_from_table(conn: &Connection, table: &str, memory_id: i64) -> Result<()> {
    let result = conn.execute(
        &format!("DELETE FROM {table} WHERE id = ?1"),
        params![memory_id],
    );
    match result {
        Ok(_) => Ok(()),
        Err(error) if error.to_string().contains("no such table") => {
            tracing::debug!(
                table,
                memory_id,
                "delete_vector_from_table: vec table does not exist, skipping"
            );
            Ok(())
        }
        Err(error) => Err(error),
    }
}

pub fn delete_memory_vector_scoped(
    conn: &Connection,
    owner: MemoryOwner<'_>,
    memory_id: i64,
) -> Result<(), String> {
    let table = vec_table_for_scope(owner.scope, owner.owner_id)?;
    delete_vector_from_table(conn, &table, memory_id).map_err(|error| error.to_string())
}

fn has_memory_vector(conn: &Connection, memory: &AiMemory) -> Result<bool, String> {
    let table = vec_table_for_scope(memory.scope, memory.owner_id())?;
    if !table_exists(conn, &table).map_err(|error| error.to_string())? {
        return Ok(false);
    }
    let sql = format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE id = ?1)");
    conn.query_row(&sql, params![memory.id], |row| row.get(0))
        .map_err(|error| error.to_string())
}

pub fn without_vectors(
    conn: &Connection,
    memories: Vec<AiMemory>,
) -> Result<Vec<AiMemory>, String> {
    let mut missing = Vec::new();
    for memory in memories {
        if !has_memory_vector(conn, &memory)? {
            missing.push(memory);
        }
    }
    Ok(missing)
}

pub fn list_memory_ids_without_vectors(conn: &Connection) -> Result<Vec<i64>, String> {
    let memories = list_all_memories(conn).map_err(|error| error.to_string())?;
    let missing = without_vectors(conn, memories)?;
    Ok(missing.into_iter().map(|memory| memory.id).collect())
}

fn list_all_memories(conn: &Connection) -> Result<Vec<AiMemory>> {
    let sql = format!("SELECT {MEMORY_COLUMNS} FROM ai_memories ORDER BY id");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], map_memory_row)?;
    rows.collect()
}

fn invalid_text(column: usize, text: &str) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(
        column,
        rusqlite::types::Type::Text,
        format!("unexpected value '{text}'").into(),
    )
}

pub(super) fn map_memory_row(row: &Row<'_>) -> Result<AiMemory> {
    let scope_text: String = row.get(1)?;
    let scope = MemoryScope::parse(&scope_text).ok_or_else(|| invalid_text(1, &scope_text))?;
    let type_text: String = row.get(4)?;
    let memory_type = MemoryType::parse(&type_text).ok_or_else(|| invalid_text(4, &type_text))?;
    let source_text: String = row.get(7)?;
    let source = MemorySource::parse(&source_text).ok_or_else(|| invalid_text(7, &source_text))?;
    Ok(AiMemory {
        id: row.get(0)?,
        scope,
        group_id: row.get(2)?,
        connection_id: row.get(3)?,
        memory_type,
        summary: row.get(5)?,
        content: row.get(6)?,
        source,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}
