use std::collections::HashSet;
use std::sync::Arc;

use futures::future::BoxFuture;
use serde_json::{Value, json};
use tauri::Manager;

use super::contracts::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, RemainingBudget, SearchMatching,
    SearchRequest, ToolInvocation, ToolKind, ToolOutcome, ToolPayload, ToolSpec, ToolStatus,
    ToolText, ValidatedInput, ValidationRequest,
};
use super::state_source::StateSource;
use crate::ai::harness::hooks::MAX_SEARCH_QUERY_CHARS;
use crate::ai::harness::memory_recall::{MemoryRecallRequest, MemoryRecallSource, RecalledMemory};
use crate::ai::harness::session::ConnectedSessionId;
use crate::ai::provider::ToolDefinition;
use crate::ai::tool_results::{Completeness, INLINE_LIMIT_BYTES, KIB, longest_utf8_prefix};
use crate::ai_instructions::resolve_owners;
use crate::ai_instructions::types::ConnectionOwners;
use crate::ai_memory::embed;
use crate::ai_memory::search::{
    MemorySearch, RECALL_LIMIT, RECALL_MAX_DISTANCE, RECALL_TIMEOUT, SEARCH_TIMEOUT,
    search_memories_impl,
};
use crate::ai_memory::storage::{self, LexicalSearch};
use crate::ai_memory::types::{
    AiMemory, MEMORY_CONTENT_MAX_CHARS, MEMORY_SUMMARY_MAX_CHARS, MemoryOwner, MemoryScope,
    MemorySource, MemoryType, MemoryUpdate, MemoryWrite, normalize_content, normalize_summary,
};
use crate::commands::ai_memory::emit_memories_changed;
use crate::commands::helpers::lock_db;
use crate::state::AppState;

pub const READ_MEMORY_TOOL: &str = "read_memory";
pub const SEARCH_MEMORIES_TOOL: &str = "search_memories";
pub const SAVE_MEMORY_TOOL: &str = "save_memory";
pub const EDIT_MEMORY_TOOL: &str = "edit_memory";
pub const DELETE_MEMORY_TOOL: &str = "delete_memory";

const MAX_READ_IDS: usize = 10;
const SEARCH_LIMIT: usize = 50;
const MEMORY_TYPES: [&str; 4] = ["domain", "schema", "gotcha", "preference"];
const SESSION_ENDED_ERROR: &str = "The assistant session has ended.";
const CONNECTION_ONLY_EDIT_ERROR: &str = "Only memories saved for this connection can be edited by the assistant. Group and global memories are read-only.";
const CONNECTION_ONLY_DELETE_ERROR: &str = "Only memories saved for this connection can be deleted by the assistant. Group and global memories are read-only.";

#[derive(Clone)]
pub struct MemoryProvider {
    state: StateSource,
}

impl MemoryProvider {
    pub fn desktop(app: tauri::AppHandle) -> Self {
        Self {
            state: StateSource::Desktop(app),
        }
    }

    pub fn shared(state: &Arc<AppState>) -> Self {
        Self {
            state: StateSource::shared(state),
        }
    }

    async fn invoke(&self, invocation: ToolInvocation) -> ToolOutcome {
        match &self.state {
            StateSource::Desktop(app) => dispatch(&app.state::<AppState>(), invocation).await,
            StateSource::Shared(weak) => match weak.upgrade() {
                Some(state) => dispatch(state.as_ref(), invocation).await,
                None => ToolOutcome::ended(ToolStatus::Invalidated, SESSION_ENDED_ERROR),
            },
        }
    }

    async fn recall_for_state(&self, request: MemoryRecallRequest) -> Vec<RecalledMemory> {
        match &self.state {
            StateSource::Desktop(app) => recall_impl(&app.state::<AppState>(), &request).await,
            StateSource::Shared(weak) => match weak.upgrade() {
                Some(state) => recall_impl(state.as_ref(), &request).await,
                None => Vec::new(),
            },
        }
    }
}

impl MemoryRecallSource for MemoryProvider {
    fn recall(&self, request: MemoryRecallRequest) -> BoxFuture<'static, Vec<RecalledMemory>> {
        let provider = self.clone();
        Box::pin(async move { provider.recall_for_state(request).await })
    }
}

impl CapabilityProvider for MemoryProvider {
    fn origin(&self) -> ProviderOrigin {
        ProviderOrigin::BuiltIn
    }

    fn tools(&self, _scope: &AvailabilityScope<'_>) -> Vec<ToolSpec> {
        vec![
            tool_spec(
                MemoryToolSpec {
                    name: READ_MEMORY_TOOL,
                    kind: ToolKind::MemoryRead,
                    description: "Read full content of saved memories by id from the Saved Memories Index. Pass 1 to 10 ids.",
                },
                read_schema(),
            ),
            tool_spec(
                MemoryToolSpec {
                    name: SEARCH_MEMORIES_TOOL,
                    kind: ToolKind::MemorySearch,
                    description: "Search global, group and connection memories by concept or keywords when not already in the index or recalled. Verify definitions against live metadata.",
                },
                search_schema(),
            ),
            tool_spec(
                MemoryToolSpec {
                    name: SAVE_MEMORY_TOOL,
                    kind: ToolKind::MemoryWrite,
                    description: "Save a connection-only memory when asked or during memory_review for a new, verified business or schema fact. Skip timings, paging and tool limits. Examples: 'The retry worked after a timeout' or 'All current rows have one status' → NONE.",
                },
                save_schema(),
            ),
            tool_spec(
                MemoryToolSpec {
                    name: EDIT_MEMORY_TOOL,
                    kind: ToolKind::MemoryWrite,
                    description: "Correct a connection memory by id instead of saving a duplicate. Apply the same rules as save_memory. Group and global memories are read-only.",
                },
                edit_schema(),
            ),
            tool_spec(
                MemoryToolSpec {
                    name: DELETE_MEMORY_TOOL,
                    kind: ToolKind::MemoryWrite,
                    description: "Delete an obsolete or incorrect connection-scoped memory by id. Group and global memories are read-only.",
                },
                delete_schema(),
            ),
        ]
    }

    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        let input = ValidatedInput::new(request.arguments.clone());
        match request.tool {
            READ_MEMORY_TOOL => validate_read(input),
            SEARCH_MEMORIES_TOOL => validate_search(input),
            SAVE_MEMORY_TOOL => validate_save(input),
            EDIT_MEMORY_TOOL => validate_edit(input),
            DELETE_MEMORY_TOOL => validate_delete(input),
            _ => Err("Memory tool unavailable.".to_string()),
        }
    }

    fn execute(&self, invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome> {
        let provider = self.clone();
        Box::pin(async move { provider.invoke(invocation).await })
    }
}

struct MemoryToolSpec<'a> {
    name: &'a str,
    kind: ToolKind,
    description: &'a str,
}

fn tool_spec(meta: MemoryToolSpec<'_>, parameters: Value) -> ToolSpec {
    ToolSpec {
        definition: ToolDefinition {
            name: meta.name.to_string(),
            description: meta.description.to_string(),
            parameters,
        },
        kind: meta.kind,
    }
}

fn read_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "ids": {
                "type": "array",
                "items": { "type": "integer", "minimum": 1 },
                "minItems": 1,
                "maxItems": MAX_READ_IDS,
                "description": "Memory IDs from the Saved Memories Index"
            }
        },
        "required": ["ids"]
    })
}

fn search_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "query": {
                "type": "string",
                "minLength": 1,
                "maxLength": MAX_SEARCH_QUERY_CHARS,
                "description": "Key concept or keywords to search for"
            }
        },
        "required": ["query"]
    })
}

fn save_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "type": {
                "type": "string",
                "enum": MEMORY_TYPES,
                "description": "domain (business rules or table mappings), schema (non-obvious joins), gotcha (stable exceptions such as a column's time zone), preference (explicit user preferences)"
            },
            "summary": {
                "type": "string",
                "minLength": 1,
                "maxLength": MEMORY_SUMMARY_MAX_CHARS,
                "description": "Short one-line hook shown in the memory index"
            },
            "content": {
                "type": "string",
                "minLength": 1,
                "maxLength": MEMORY_CONTENT_MAX_CHARS,
                "description": "State only the fact or preference. Omit the investigation and query results."
            }
        },
        "required": ["type", "summary", "content"]
    })
}

fn edit_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "id": {
                "type": "integer",
                "minimum": 1,
                "description": "ID of the connection-scoped memory to update"
            },
            "type": {
                "type": "string",
                "enum": MEMORY_TYPES
            },
            "summary": {
                "type": "string",
                "minLength": 1,
                "maxLength": MEMORY_SUMMARY_MAX_CHARS
            },
            "content": {
                "type": "string",
                "minLength": 1,
                "maxLength": MEMORY_CONTENT_MAX_CHARS
            }
        },
        "required": ["id"]
    })
}

fn delete_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "properties": {
            "id": {
                "type": "integer",
                "minimum": 1,
                "description": "ID of the connection-scoped memory to delete"
            }
        },
        "required": ["id"]
    })
}

fn expect_object(value: &Value) -> Result<&serde_json::Map<String, Value>, String> {
    value
        .as_object()
        .ok_or_else(|| "Use a JSON object.".to_string())
}

fn reject_unknown_keys(
    object: &serde_json::Map<String, Value>,
    allowed: &[&str],
) -> Result<(), String> {
    for key in object.keys() {
        if !allowed.contains(&key.as_str()) {
            return Err(format!("Unknown argument '{key}'."));
        }
    }
    Ok(())
}

fn parse_positive_id(value: Option<&Value>, label: &str) -> Result<i64, String> {
    let id = value
        .and_then(Value::as_i64)
        .ok_or_else(|| format!("Supply a positive integer for {label}."))?;
    if id <= 0 {
        return Err(format!("{label} must be a positive integer."));
    }
    Ok(id)
}

fn parse_memory_type(value: Option<&Value>) -> Result<MemoryType, String> {
    let raw = value
        .and_then(Value::as_str)
        .ok_or_else(|| "Supply type: domain, schema, gotcha, or preference.".to_string())?;
    MemoryType::parse(raw)
        .ok_or_else(|| "Use type: domain, schema, gotcha, or preference.".to_string())
}

fn parse_ids(value: Option<&Value>) -> Result<Vec<i64>, String> {
    let items = value
        .and_then(Value::as_array)
        .ok_or_else(|| "Supply ids as a non-empty array of integers.".to_string())?;
    if items.is_empty() || items.len() > MAX_READ_IDS {
        return Err(format!("Supply between 1 and {MAX_READ_IDS} memory ids."));
    }
    let mut ids: Vec<i64> = Vec::with_capacity(items.len());
    for item in items {
        let id = parse_positive_id(Some(item), "ids item")?;
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    Ok(ids)
}

fn validate_read(input: ValidatedInput) -> Result<ValidatedInput, String> {
    let object = expect_object(&input.canonical)?;
    reject_unknown_keys(object, &["ids"])?;
    let ids = parse_ids(object.get("ids"))?;
    let target = ids
        .iter()
        .map(|id| format!("#{id}"))
        .collect::<Vec<_>>()
        .join(", ");
    Ok(input.with_target(target))
}

fn validate_search(input: ValidatedInput) -> Result<ValidatedInput, String> {
    let object = expect_object(&input.canonical)?;
    reject_unknown_keys(object, &["query"])?;
    let query = object
        .get("query")
        .and_then(Value::as_str)
        .ok_or_else(|| "Supply query.".to_string())?;
    let trimmed = query.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_SEARCH_QUERY_CHARS {
        return Err(format!(
            "Use 1 to {MAX_SEARCH_QUERY_CHARS} characters for query."
        ));
    }
    let owned_query = trimmed.to_string();
    Ok(input.with_search(SearchRequest {
        scope: SEARCH_MEMORIES_TOOL.to_string(),
        query: owned_query,
        matching: SearchMatching::Concept,
    }))
}

fn validate_save(input: ValidatedInput) -> Result<ValidatedInput, String> {
    let object = expect_object(&input.canonical)?;
    reject_unknown_keys(object, &["type", "summary", "content"])?;
    let _memory_type = parse_memory_type(object.get("type"))?;
    let summary = object
        .get("summary")
        .and_then(Value::as_str)
        .ok_or_else(|| "Supply summary.".to_string())?;
    let normalized_summary = normalize_summary(summary)?;
    let content = object
        .get("content")
        .and_then(Value::as_str)
        .ok_or_else(|| "Supply content.".to_string())?;
    let _normalized_content = normalize_content(content)?;
    Ok(input
        .with_label(normalized_summary)
        .with_target(MemoryScope::Connection.as_str()))
}

fn validate_edit(input: ValidatedInput) -> Result<ValidatedInput, String> {
    let object = expect_object(&input.canonical)?;
    reject_unknown_keys(object, &["id", "type", "summary", "content"])?;
    let id = parse_positive_id(object.get("id"), "id")?;
    let has_change = object.contains_key("type")
        || object.contains_key("summary")
        || object.contains_key("content");
    if !has_change {
        return Err("Provide at least one field to update: type, summary, or content.".to_string());
    }
    if let Some(raw_type) = object.get("type") {
        let _ = parse_memory_type(Some(raw_type))?;
    }
    let label = match object.get("summary") {
        Some(raw) => {
            let text = raw
                .as_str()
                .ok_or_else(|| "summary must be a string.".to_string())?;
            Some(normalize_summary(text)?)
        }
        None => None,
    };
    if let Some(raw_content) = object.get("content") {
        let text = raw_content
            .as_str()
            .ok_or_else(|| "content must be a string.".to_string())?;
        let _ = normalize_content(text)?;
    }
    let validated = input.with_target(format!("#{id}"));
    match label {
        Some(text) => Ok(validated.with_label(text)),
        None => Ok(validated),
    }
}

fn validate_delete(input: ValidatedInput) -> Result<ValidatedInput, String> {
    let object = expect_object(&input.canonical)?;
    reject_unknown_keys(object, &["id"])?;
    let id = parse_positive_id(object.get("id"), "id")?;
    Ok(input.with_target(format!("#{id}")))
}

fn session_owners(
    state: &AppState,
    session: &ConnectedSessionId,
) -> Result<ConnectionOwners, String> {
    let info = state
        .assistant
        .session_info(session)
        .ok_or_else(|| SESSION_ENDED_ERROR.to_string())?;
    let conn = lock_db(state)?;
    resolve_owners(&conn, &info.profile_id)
}

fn is_accessible(owners: &ConnectionOwners, memory: &AiMemory) -> bool {
    owners.owns(memory.scope, memory.owner_id())
}

fn is_owned_connection_memory(owners: &ConnectionOwners, memory: &AiMemory) -> bool {
    memory.scope == MemoryScope::Connection
        && memory.connection_id.as_deref() == Some(owners.connection_id.as_str())
}

async fn dispatch(state: &AppState, invocation: ToolInvocation) -> ToolOutcome {
    if invocation.cancellation.is_cancelled() {
        return ToolOutcome::ended(ToolStatus::Cancelled, "Memory operation cancelled.");
    }
    let owners = match session_owners(state, &invocation.identity.session) {
        Ok(owners) => owners,
        Err(message) => return ToolOutcome::ended(ToolStatus::Invalidated, message),
    };
    match invocation.tool.as_str() {
        READ_MEMORY_TOOL => run_read(state, &owners, &invocation),
        SEARCH_MEMORIES_TOOL => run_search(state, &owners, &invocation).await,
        SAVE_MEMORY_TOOL => run_save(state, &owners, &invocation).await,
        EDIT_MEMORY_TOOL => run_edit(state, &owners, &invocation).await,
        DELETE_MEMORY_TOOL => run_delete(state, &owners, &invocation),
        _ => ToolOutcome::ended(ToolStatus::Unavailable, "Unknown memory tool."),
    }
}

fn memory_json(memory: &AiMemory) -> Value {
    json!({
        "id": memory.id,
        "scope": memory.scope,
        "type": memory.memory_type,
        "summary": memory.summary,
        "content": memory.content,
        "updatedAt": memory.updated_at,
        "shortened": false,
    })
}

fn run_read(
    state: &AppState,
    owners: &ConnectionOwners,
    invocation: &ToolInvocation,
) -> ToolOutcome {
    let ids = match parse_ids(invocation.input.canonical.get("ids")) {
        Ok(ids) => ids,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let conn = match lock_db(state) {
        Ok(conn) => conn,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let found = match storage::get_memories_by_ids(&conn, &ids) {
        Ok(memories) => memories,
        Err(error) => return ToolOutcome::ended(ToolStatus::Failed, error.to_string()),
    };
    let rows: Vec<Value> = found
        .into_iter()
        .filter(|memory| is_accessible(owners, memory))
        .map(|memory| memory_json(&memory))
        .collect();
    render_memory_rows(rows, invocation.budget, MAX_READ_IDS + 1)
}

async fn run_search(
    state: &AppState,
    owners: &ConnectionOwners,
    invocation: &ToolInvocation,
) -> ToolOutcome {
    let query = invocation
        .input
        .canonical
        .get("query")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let group_id = owners.group.as_ref().map(|group| group.id.as_str());
    let search = MemorySearch {
        connection_id: &owners.connection_id,
        group_id,
        query,
        limit: SEARCH_LIMIT,
        max_distance: None,
        exclude_ids: &[],
        timeout: SEARCH_TIMEOUT,
    };
    let semantic = search_memories_impl(state, &search)
        .await
        .unwrap_or_else(|error| {
            tracing::warn!(%error, "assistant memory search: semantic search failed; using lexical search");
            Vec::new()
        });
    let keyword_search = LexicalSearch {
        connection_id: &owners.connection_id,
        group_id,
        query,
        limit: SEARCH_LIMIT,
    };
    let memories = match with_keyword_matches(state, &keyword_search, semantic) {
        Ok(memories) => memories,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let rows: Vec<Value> = memories
        .into_iter()
        .filter(|memory| is_accessible(owners, memory))
        .map(|memory| memory_json(&memory))
        .collect();
    render_memory_rows(rows, invocation.budget, SEARCH_LIMIT)
}

fn with_keyword_matches(
    state: &AppState,
    search: &LexicalSearch<'_>,
    semantic: Vec<AiMemory>,
) -> Result<Vec<AiMemory>, String> {
    let conn = lock_db(state)?;
    if semantic.is_empty() {
        return storage::search_memories_lexical(&conn, search);
    }
    let mut merged = storage::search_memories_without_vectors(&conn, search)?;
    let unindexed_ids: HashSet<i64> = merged.iter().map(|memory| memory.id).collect();
    merged.extend(
        semantic
            .into_iter()
            .filter(|memory| !unindexed_ids.contains(&memory.id)),
    );
    merged.truncate(search.limit);
    Ok(merged)
}

async fn run_save(
    state: &AppState,
    owners: &ConnectionOwners,
    invocation: &ToolInvocation,
) -> ToolOutcome {
    let args = &invocation.input.canonical;
    let memory_type = match parse_memory_type(args.get("type")) {
        Ok(value) => value,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let summary = match args
        .get("summary")
        .and_then(Value::as_str)
        .map(normalize_summary)
    {
        Some(Ok(value)) => value,
        Some(Err(message)) => return ToolOutcome::ended(ToolStatus::Failed, message),
        None => return ToolOutcome::ended(ToolStatus::Failed, "Supply summary."),
    };
    let content = match args
        .get("content")
        .and_then(Value::as_str)
        .map(normalize_content)
    {
        Some(Ok(value)) => value,
        Some(Err(message)) => return ToolOutcome::ended(ToolStatus::Failed, message),
        None => return ToolOutcome::ended(ToolStatus::Failed, "Supply content."),
    };

    let inserted = {
        let conn = match lock_db(state) {
            Ok(conn) => conn,
            Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
        };
        let write = MemoryWrite {
            owner: MemoryOwner::connection(&owners.connection_id),
            memory_type,
            summary: &summary,
            content: &content,
            source: MemorySource::Assistant,
        };
        let id = match storage::insert_memory(&conn, &write) {
            Ok(id) => id,
            Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
        };
        match storage::get_memory(&conn, id) {
            Ok(Some(memory)) => memory,
            Ok(None) => {
                return ToolOutcome::ended(ToolStatus::Failed, "Failed to read back saved memory.");
            }
            Err(error) => return ToolOutcome::ended(ToolStatus::Failed, error.to_string()),
        }
    };

    let _ = embed::try_embed_memory(state, &inserted).await;
    emit_memories_changed(state);

    let text = json!({
        "saved": true,
        "id": inserted.id,
        "scope": inserted.scope,
        "type": inserted.memory_type,
        "summary": inserted.summary,
    })
    .to_string();
    ToolOutcome::completed_text(text).evidenced(vec![format!("memory:{}", inserted.id)])
}

struct ParsedEditArgs {
    id: i64,
    memory_type: Option<MemoryType>,
    summary: Option<String>,
    content: Option<String>,
}

fn parse_edit_args(args: &Value) -> Result<ParsedEditArgs, String> {
    let id = parse_positive_id(args.get("id"), "id")?;
    let memory_type = match args.get("type") {
        Some(raw) => Some(parse_memory_type(Some(raw))?),
        None => None,
    };
    let summary = match args.get("summary") {
        Some(raw) => Some(normalize_summary(
            raw.as_str()
                .ok_or_else(|| "summary must be a string.".to_string())?,
        )?),
        None => None,
    };
    let content = match args.get("content") {
        Some(raw) => Some(normalize_content(
            raw.as_str()
                .ok_or_else(|| "content must be a string.".to_string())?,
        )?),
        None => None,
    };
    Ok(ParsedEditArgs {
        id,
        memory_type,
        summary,
        content,
    })
}

async fn run_edit(
    state: &AppState,
    owners: &ConnectionOwners,
    invocation: &ToolInvocation,
) -> ToolOutcome {
    let parsed = match parse_edit_args(&invocation.input.canonical) {
        Ok(parsed) => parsed,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };

    let updated = {
        let conn = match lock_db(state) {
            Ok(conn) => conn,
            Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
        };
        let existing = match storage::get_memory(&conn, parsed.id) {
            Ok(Some(memory)) => memory,
            Ok(None) => {
                return ToolOutcome::ended(
                    ToolStatus::Failed,
                    format!("Memory #{} not found.", parsed.id),
                );
            }
            Err(error) => return ToolOutcome::ended(ToolStatus::Failed, error.to_string()),
        };
        if !is_owned_connection_memory(owners, &existing) {
            return ToolOutcome::ended(ToolStatus::Denied, CONNECTION_ONLY_EDIT_ERROR);
        }
        let update = MemoryUpdate {
            id: parsed.id,
            owner: None,
            memory_type: parsed.memory_type,
            summary: parsed.summary.as_deref(),
            content: parsed.content.as_deref(),
        };
        match storage::update_memory(&conn, &update) {
            Ok(Some(memory)) => memory,
            Ok(None) => {
                return ToolOutcome::ended(
                    ToolStatus::Failed,
                    format!("Memory #{} not found.", parsed.id),
                );
            }
            Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
        }
    };

    let _ = embed::try_embed_memory(state, &updated).await;
    emit_memories_changed(state);

    let text = json!({
        "updated": true,
        "id": updated.id,
        "scope": updated.scope,
        "type": updated.memory_type,
        "summary": updated.summary,
    })
    .to_string();
    ToolOutcome::completed_text(text).evidenced(vec![format!("memory:{}", updated.id)])
}

fn run_delete(
    state: &AppState,
    owners: &ConnectionOwners,
    invocation: &ToolInvocation,
) -> ToolOutcome {
    let id = match parse_positive_id(invocation.input.canonical.get("id"), "id") {
        Ok(id) => id,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let conn = match lock_db(state) {
        Ok(conn) => conn,
        Err(message) => return ToolOutcome::ended(ToolStatus::Failed, message),
    };
    let existing = match storage::get_memory(&conn, id) {
        Ok(Some(memory)) => memory,
        Ok(None) => {
            return ToolOutcome::ended(ToolStatus::Failed, format!("Memory #{id} not found."));
        }
        Err(error) => return ToolOutcome::ended(ToolStatus::Failed, error.to_string()),
    };
    if !is_owned_connection_memory(owners, &existing) {
        return ToolOutcome::ended(ToolStatus::Denied, CONNECTION_ONLY_DELETE_ERROR);
    }
    if let Err(message) = storage::delete_memory_vector_scoped(&conn, existing.owner(), id) {
        return ToolOutcome::ended(ToolStatus::Failed, message);
    }
    if let Err(error) = storage::delete_memory(&conn, id) {
        return ToolOutcome::ended(ToolStatus::Failed, error.to_string());
    }
    drop(conn);
    emit_memories_changed(state);

    let text = json!({ "deleted": true, "id": id }).to_string();
    ToolOutcome::completed_text(text).evidenced(vec![format!("memory-deleted:{id}")])
}

async fn recall_impl(state: &AppState, request: &MemoryRecallRequest) -> Vec<RecalledMemory> {
    let Ok(owners) = session_owners(state, &request.session) else {
        return Vec::new();
    };
    let group_id = owners.group.as_ref().map(|group| group.id.as_str());
    let has_candidates = match lock_db(state) {
        Ok(conn) => {
            let count = storage::count_effective_memories(&conn, &owners.connection_id, group_id)
                .unwrap_or(0);
            count > request.exclude_ids.len()
        }
        Err(_) => false,
    };
    if !has_candidates {
        return Vec::new();
    }
    let search = MemorySearch {
        connection_id: &owners.connection_id,
        group_id,
        query: &request.question,
        limit: RECALL_LIMIT,
        max_distance: Some(RECALL_MAX_DISTANCE),
        exclude_ids: &request.exclude_ids,
        timeout: RECALL_TIMEOUT,
    };
    let memories = match search_memories_impl(state, &search).await {
        Ok(memories) => memories,
        Err(error) => {
            tracing::debug!(%error, "per-turn memory recall skipped");
            return Vec::new();
        }
    };
    memories
        .into_iter()
        .filter(|memory| is_accessible(&owners, memory))
        .map(|memory| RecalledMemory {
            id: memory.id,
            scope: memory.scope,
            memory_type: memory.memory_type,
            summary: memory.summary,
            content: memory.content,
            updated_at: memory.updated_at,
        })
        .collect()
}

fn fit_row(mut row: Value, allowance: usize) -> Option<Value> {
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

fn render_memory_rows(rows: Vec<Value>, budget: RemainingBudget, limit_cap: usize) -> ToolOutcome {
    let limit = budget.max_result_bytes.min(INLINE_LIMIT_BYTES);
    let mut remaining = limit.saturating_sub("[]".len());
    let total = rows.len();
    let mut displayed = Vec::new();
    for row in rows {
        let Some(entry) = fit_row(row, remaining) else {
            break;
        };
        remaining = remaining.saturating_sub(entry.to_string().len() + 1);
        displayed.push(entry);
    }
    let insufficient = limit < "[]".len() || (total > 0 && displayed.is_empty());
    if insufficient {
        return ToolOutcome::ended(ToolStatus::Failed, "Not enough space for a memory entry.");
    }
    let partial =
        total > displayed.len() || displayed.iter().any(|entry| entry["shortened"] == true);
    let completeness = match partial {
        true => Completeness::Incomplete,
        false if total >= limit_cap => Completeness::Unknown,
        false => Completeness::Complete,
    };
    let evidence = displayed
        .iter()
        .filter_map(|entry| entry["id"].as_i64().map(|id| format!("memory:{id}")))
        .collect();
    let text = Value::Array(displayed).to_string();
    ToolOutcome::completed(ToolPayload::Text(ToolText { text, completeness }))
        .counted(total)
        .evidenced(evidence)
}
