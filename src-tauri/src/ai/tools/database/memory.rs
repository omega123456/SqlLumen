use crate::ai::tool_results::{Completeness, INLINE_LIMIT_BYTES, KIB, longest_utf8_prefix};
use crate::ai::tools::contracts::{
    RemainingBudget, ToolOutcome, ToolPayload, ToolStatus, ToolText,
};
use crate::commands::ai_memory::{
    SearchMemoriesRequest, SearchOwners, resolve_search_owners, search_session_memories,
};
use crate::mysql::registry::PoolLease;
use crate::state::AppState;
use serde_json::{Value, json};

const CONTENT_LIMIT: i64 = 8192;
const SCOPED_SEARCH: &str = "SELECT scope, substr(content, 1, ?4), length(content) > ?4 FROM (
 SELECT 'global' AS scope, content FROM global_memories
 UNION ALL SELECT 'group', content FROM group_memories WHERE group_id = ?1
 UNION ALL SELECT 'connection', content FROM connection_memories WHERE connection_id = ?2
 ) WHERE instr(lower(content), lower(?3)) > 0 LIMIT ?5";

pub async fn search(
    state: &AppState,
    lease: &PoolLease,
    query: &str,
) -> Result<Vec<Value>, String> {
    let owners = resolve_search_owners(state, &lease.connection_id)?;
    if owners.connection_id != lease.params.profile_id {
        return Err("Memory scope changed".into());
    }
    let request = SearchMemoriesRequest {
        session_id: lease.connection_id.clone(),
        query: query.into(),
        limit: super::SEARCH_LIMIT,
    };
    let semantic = semantic_hints(state, &request, &owners)
        .await
        .unwrap_or_else(|error| {
            tracing::warn!(
                error = %error,
                "assistant memory search: semantic search failed; using text search"
            );
            Vec::new()
        });
    if !semantic.is_empty() {
        return Ok(semantic);
    }
    lexical_hints(state, &owners, query)
}

async fn semantic_hints(
    state: &AppState,
    request: &SearchMemoriesRequest,
    owners: &SearchOwners,
) -> Result<Vec<Value>, String> {
    let memories = search_session_memories(state, request).await?;
    Ok(memories
        .into_iter()
        .filter(|memory| {
            let connection_matches = memory
                .connection_id
                .as_ref()
                .is_none_or(|id| id == &owners.connection_id);
            let group_matches = memory.group_id.is_none() || memory.group_id == owners.group_id;
            connection_matches && group_matches
        })
        .map(|memory| json!({"scope":memory.scope,"content":memory.content,"shortened":false}))
        .collect())
}

fn lexical_hints(
    state: &AppState,
    owners: &SearchOwners,
    query: &str,
) -> Result<Vec<Value>, String> {
    let database = state.db.lock().map_err(|error| error.to_string())?;
    let mut statement = database
        .prepare(SCOPED_SEARCH)
        .map_err(|error| error.to_string())?;
    let binds = rusqlite::params![
        owners.group_id,
        owners.connection_id,
        query,
        CONTENT_LIMIT,
        i64::try_from(super::SEARCH_LIMIT).expect("bounded memory limit")
    ];
    let rows=statement.query_map(binds,|row|Ok(json!({"scope":row.get::<_,String>(0)?,"content":row.get::<_,String>(1)?,"shortened":row.get::<_,bool>(2)?}))).map_err(|error|error.to_string())?;
    rows.collect::<Result<_, _>>()
        .map_err(|error| error.to_string())
}

fn fit(mut row: Value, allowance: usize) -> Option<Value> {
    let content = row["content"].as_str()?.to_owned();
    let mut bytes = content.len().min(KIB).min(allowance);
    while bytes > 0 {
        let text = longest_utf8_prefix(&content, bytes);
        if text.is_empty() {
            return None;
        }
        if text.len() < content.len() {
            row["shortened"] = json!(true);
        }
        row["content"] = json!(text);
        let length = row.to_string().len();
        if length <= allowance {
            return Some(row);
        }
        bytes = bytes.saturating_sub(length - allowance);
    }
    None
}

pub(super) fn render(rows: Vec<Value>, budget: RemainingBudget) -> ToolOutcome {
    let limit = budget.max_result_bytes.min(INLINE_LIMIT_BYTES);
    let mut remaining = limit.saturating_sub("[]".len());
    let total = rows.len();
    let mut displayed = Vec::new();
    for row in rows {
        let Some(hint) = fit(row, remaining) else {
            break;
        };
        remaining = remaining.saturating_sub(hint.to_string().len() + 1);
        displayed.push(hint);
    }
    let insufficient = limit < "[]".len() || (total > 0 && displayed.is_empty());
    if insufficient {
        return ToolOutcome::ended(ToolStatus::Failed, "Not enough space for a memory hint.");
    }
    let partial = total > displayed.len() || displayed.iter().any(|hint| hint["shortened"] == true);
    let completeness = match partial {
        true => Completeness::Incomplete,
        false if total >= super::SEARCH_LIMIT => Completeness::Unknown,
        false => Completeness::Complete,
    };
    let evidence = displayed.iter().map(Value::to_string).collect();
    let text = Value::Array(displayed).to_string();
    ToolOutcome::completed(ToolPayload::Text(ToolText { text, completeness }))
        .counted(total)
        .evidenced(evidence)
}
