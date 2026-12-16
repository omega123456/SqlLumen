use serde::Serialize;
use serde_json::Value;

use super::PreToolDecision;
use crate::ai::tools::contracts::ToolKind;

pub const OPERATION_FIELDS: [&str; 3] = ["operation", "action", "mode"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DeniedOperation {
    UnknownTool,
    MalformedRequest,
    RawSql,
    Write,
    SchemaChange,
    TableLock,
    LockingRead,
    AdvisoryLock,
    TransactionStart,
    Savepoint,
    Commit,
    Rollback,
    Autocommit,
    SessionChange,
    Procedure,
    UnknownOperation,
    AmbiguousOperation,
}

impl DeniedOperation {
    pub fn description(self) -> &'static str {
        match self {
            Self::UnknownTool => "the requested tool is not available",
            Self::MalformedRequest => "the request was malformed",
            Self::RawSql => "raw SQL execution is not available to the assistant",
            Self::Write => "writing or changing data is not allowed",
            Self::SchemaChange => "changing the schema or privileges is not allowed",
            Self::TableLock => "table locks are not allowed",
            Self::LockingRead => "locking reads are not allowed",
            Self::AdvisoryLock => "advisory locks are not allowed",
            Self::TransactionStart => "starting a transaction is not allowed",
            Self::Savepoint => "savepoints are not allowed",
            Self::Commit => "committing a transaction is not allowed",
            Self::Rollback => "rolling back a transaction is not allowed",
            Self::Autocommit => "changing autocommit is not allowed",
            Self::SessionChange => "changing session settings is not allowed",
            Self::Procedure => "calling procedures or executing statements is not allowed",
            Self::UnknownOperation => "the requested database operation is not recognised",
            Self::AmbiguousOperation => "the requested database operation does not match this tool",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AllowedOperation {
    NotDatabase,
    Metadata,
    StructuredRead,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "verdict", content = "operation", rename_all = "camelCase")]
pub enum SafetyVerdict {
    Allowed(AllowedOperation),
    Denied(DeniedOperation),
}

const CONTROL_KEYS: &[(&str, DeniedOperation)] = &[
    ("sql", DeniedOperation::RawSql),
    ("raw_sql", DeniedOperation::RawSql),
    ("sql_text", DeniedOperation::RawSql),
    ("statement", DeniedOperation::RawSql),
    ("native_sql", DeniedOperation::RawSql),
    ("query_sql", DeniedOperation::RawSql),
    ("lock", DeniedOperation::LockingRead),
    ("lock_mode", DeniedOperation::LockingRead),
    ("locking", DeniedOperation::LockingRead),
    ("for_update", DeniedOperation::LockingRead),
    ("for_share", DeniedOperation::LockingRead),
    ("lock_in_share_mode", DeniedOperation::LockingRead),
    ("nowait", DeniedOperation::LockingRead),
    ("skip_locked", DeniedOperation::LockingRead),
    ("lock_tables", DeniedOperation::TableLock),
    ("table_lock", DeniedOperation::TableLock),
    ("unlock_tables", DeniedOperation::TableLock),
    ("flush_tables", DeniedOperation::TableLock),
    ("advisory_lock", DeniedOperation::AdvisoryLock),
    ("get_lock", DeniedOperation::AdvisoryLock),
    ("release_lock", DeniedOperation::AdvisoryLock),
    ("transaction", DeniedOperation::TransactionStart),
    ("begin", DeniedOperation::TransactionStart),
    ("start_transaction", DeniedOperation::TransactionStart),
    ("transaction_mode", DeniedOperation::TransactionStart),
    ("read_only_transaction", DeniedOperation::TransactionStart),
    ("savepoint", DeniedOperation::Savepoint),
    ("release_savepoint", DeniedOperation::Savepoint),
    ("rollback_to", DeniedOperation::Savepoint),
    ("commit", DeniedOperation::Commit),
    ("rollback", DeniedOperation::Rollback),
    ("autocommit", DeniedOperation::Autocommit),
    ("isolation", DeniedOperation::SessionChange),
    ("isolation_level", DeniedOperation::SessionChange),
    ("session", DeniedOperation::SessionChange),
    ("session_variables", DeniedOperation::SessionChange),
    ("set_variables", DeniedOperation::SessionChange),
    ("variables", DeniedOperation::SessionChange),
    ("use_database", DeniedOperation::SessionChange),
    ("time_zone", DeniedOperation::SessionChange),
    ("sql_mode", DeniedOperation::SessionChange),
    ("insert", DeniedOperation::Write),
    ("update", DeniedOperation::Write),
    ("delete", DeniedOperation::Write),
    ("replace", DeniedOperation::Write),
    ("upsert", DeniedOperation::Write),
    ("truncate", DeniedOperation::Write),
    ("merge", DeniedOperation::Write),
    ("load_data", DeniedOperation::Write),
    ("into_outfile", DeniedOperation::Write),
    ("assignments", DeniedOperation::Write),
    ("set", DeniedOperation::Write),
    ("create", DeniedOperation::SchemaChange),
    ("alter", DeniedOperation::SchemaChange),
    ("drop", DeniedOperation::SchemaChange),
    ("rename", DeniedOperation::SchemaChange),
    ("ddl", DeniedOperation::SchemaChange),
    ("grant", DeniedOperation::SchemaChange),
    ("revoke", DeniedOperation::SchemaChange),
    ("procedure", DeniedOperation::Procedure),
    ("call", DeniedOperation::Procedure),
    ("execute", DeniedOperation::Procedure),
    ("prepare", DeniedOperation::Procedure),
    ("handler", DeniedOperation::Procedure),
];

#[derive(Clone, Copy, PartialEq, Eq)]
enum OperationClass {
    Read,
    Metadata,
    Denied(DeniedOperation),
}

const OPERATION_NAMES: &[(&str, OperationClass)] = &[
    ("read", OperationClass::Read),
    ("select", OperationClass::Read),
    ("aggregate", OperationClass::Read),
    ("count", OperationClass::Read),
    ("search", OperationClass::Metadata),
    ("metadata", OperationClass::Metadata),
    ("describe", OperationClass::Metadata),
    ("describe_table", OperationClass::Metadata),
    ("list_databases", OperationClass::Metadata),
    ("list_tables", OperationClass::Metadata),
    ("list_columns", OperationClass::Metadata),
    ("list_indexes", OperationClass::Metadata),
    ("list_foreign_keys", OperationClass::Metadata),
    ("insert", OperationClass::Denied(DeniedOperation::Write)),
    ("update", OperationClass::Denied(DeniedOperation::Write)),
    ("delete", OperationClass::Denied(DeniedOperation::Write)),
    ("replace", OperationClass::Denied(DeniedOperation::Write)),
    ("upsert", OperationClass::Denied(DeniedOperation::Write)),
    ("merge", OperationClass::Denied(DeniedOperation::Write)),
    ("truncate", OperationClass::Denied(DeniedOperation::Write)),
    ("write", OperationClass::Denied(DeniedOperation::Write)),
    (
        "create",
        OperationClass::Denied(DeniedOperation::SchemaChange),
    ),
    (
        "alter",
        OperationClass::Denied(DeniedOperation::SchemaChange),
    ),
    (
        "drop",
        OperationClass::Denied(DeniedOperation::SchemaChange),
    ),
    (
        "rename",
        OperationClass::Denied(DeniedOperation::SchemaChange),
    ),
    ("lock", OperationClass::Denied(DeniedOperation::TableLock)),
    (
        "lock_tables",
        OperationClass::Denied(DeniedOperation::TableLock),
    ),
    (
        "unlock_tables",
        OperationClass::Denied(DeniedOperation::TableLock),
    ),
    (
        "select_for_update",
        OperationClass::Denied(DeniedOperation::LockingRead),
    ),
    (
        "for_update",
        OperationClass::Denied(DeniedOperation::LockingRead),
    ),
    (
        "for_share",
        OperationClass::Denied(DeniedOperation::LockingRead),
    ),
    (
        "lock_in_share_mode",
        OperationClass::Denied(DeniedOperation::LockingRead),
    ),
    (
        "locking_read",
        OperationClass::Denied(DeniedOperation::LockingRead),
    ),
    (
        "get_lock",
        OperationClass::Denied(DeniedOperation::AdvisoryLock),
    ),
    (
        "advisory_lock",
        OperationClass::Denied(DeniedOperation::AdvisoryLock),
    ),
    (
        "begin",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "begin_work",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "transaction",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "start_transaction",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "start_transaction_read_only",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "start_transaction_read_write",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "start_transaction_with_consistent_snapshot",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "xa_start",
        OperationClass::Denied(DeniedOperation::TransactionStart),
    ),
    (
        "savepoint",
        OperationClass::Denied(DeniedOperation::Savepoint),
    ),
    (
        "release_savepoint",
        OperationClass::Denied(DeniedOperation::Savepoint),
    ),
    (
        "rollback_to_savepoint",
        OperationClass::Denied(DeniedOperation::Savepoint),
    ),
    ("commit", OperationClass::Denied(DeniedOperation::Commit)),
    (
        "rollback",
        OperationClass::Denied(DeniedOperation::Rollback),
    ),
    (
        "autocommit",
        OperationClass::Denied(DeniedOperation::Autocommit),
    ),
    (
        "set_autocommit",
        OperationClass::Denied(DeniedOperation::Autocommit),
    ),
    (
        "set",
        OperationClass::Denied(DeniedOperation::SessionChange),
    ),
    (
        "set_session",
        OperationClass::Denied(DeniedOperation::SessionChange),
    ),
    (
        "set_transaction",
        OperationClass::Denied(DeniedOperation::SessionChange),
    ),
    (
        "set_isolation",
        OperationClass::Denied(DeniedOperation::SessionChange),
    ),
    (
        "use",
        OperationClass::Denied(DeniedOperation::SessionChange),
    ),
    ("call", OperationClass::Denied(DeniedOperation::Procedure)),
    (
        "execute",
        OperationClass::Denied(DeniedOperation::Procedure),
    ),
    ("raw_sql", OperationClass::Denied(DeniedOperation::RawSql)),
    ("sql", OperationClass::Denied(DeniedOperation::RawSql)),
];

pub struct SafetyRequest<'a> {
    pub tool: &'a str,
    pub kind: Option<ToolKind>,
    pub arguments: &'a Value,
}

pub fn evaluate(request: &SafetyRequest<'_>) -> SafetyVerdict {
    let Some(kind) = request.kind else {
        return SafetyVerdict::Denied(DeniedOperation::UnknownTool);
    };
    let Some(declared) = declared_operation(kind) else {
        return SafetyVerdict::Allowed(AllowedOperation::NotDatabase);
    };
    let Some(arguments) = request.arguments.as_object() else {
        return SafetyVerdict::Denied(DeniedOperation::MalformedRequest);
    };
    if let Some(denied) = first_control_key(request.arguments) {
        return SafetyVerdict::Denied(denied);
    }
    for field in OPERATION_FIELDS {
        let Some(requested) = arguments.get(field) else {
            continue;
        };
        let verdict = requested_operation_verdict(declared, requested);
        if verdict != SafetyVerdict::Allowed(declared) {
            return verdict;
        }
    }
    SafetyVerdict::Allowed(declared)
}

fn declared_operation(kind: ToolKind) -> Option<AllowedOperation> {
    match kind {
        ToolKind::SchemaSearch | ToolKind::SchemaMetadata | ToolKind::SessionContext => {
            Some(AllowedOperation::Metadata)
        }
        ToolKind::DatabaseRead => Some(AllowedOperation::StructuredRead),
        ToolKind::ResultInspection
        | ToolKind::MemorySearch
        | ToolKind::MemoryRead
        | ToolKind::MemoryWrite
        | ToolKind::Skill
        | ToolKind::RemoteDiscovery
        | ToolKind::Remote => None,
    }
}

fn requested_operation_verdict(declared: AllowedOperation, requested: &Value) -> SafetyVerdict {
    let Some(name) = requested.as_str() else {
        return SafetyVerdict::Denied(DeniedOperation::MalformedRequest);
    };
    let normalized = normalize_name(name);
    let class = OPERATION_NAMES
        .iter()
        .find(|(known, _)| *known == normalized)
        .map(|(_, class)| *class);
    match class {
        None => SafetyVerdict::Denied(DeniedOperation::UnknownOperation),
        Some(OperationClass::Denied(denied)) => SafetyVerdict::Denied(denied),
        Some(OperationClass::Read) => matching_class(declared, AllowedOperation::StructuredRead),
        Some(OperationClass::Metadata) => matching_class(declared, AllowedOperation::Metadata),
    }
}

fn matching_class(declared: AllowedOperation, requested: AllowedOperation) -> SafetyVerdict {
    if declared == requested {
        return SafetyVerdict::Allowed(declared);
    }
    SafetyVerdict::Denied(DeniedOperation::AmbiguousOperation)
}

fn normalize_name(name: &str) -> String {
    name.trim()
        .to_lowercase()
        .split(|character: char| character.is_whitespace() || character == '-' || character == '_')
        .filter(|part| !part.is_empty())
        .collect::<Vec<&str>>()
        .join("_")
}

fn first_control_key(value: &Value) -> Option<DeniedOperation> {
    match value {
        Value::Object(object) => object
            .iter()
            .find_map(|(key, nested)| control_key(key).or_else(|| first_control_key(nested))),
        Value::Array(items) => items.iter().find_map(first_control_key),
        _ => None,
    }
}

fn control_key(key: &str) -> Option<DeniedOperation> {
    let normalized = normalize_name(key);
    CONTROL_KEYS
        .iter()
        .find(|(control, _)| *control == normalized)
        .map(|(_, denied)| *denied)
}

pub fn denial_message(denied: DeniedOperation) -> String {
    format!(
        "The database safety policy refused this request because {}. The assistant can only inspect metadata and run structured, non-locking reads that SqlLumen builds. This request will not be retried.",
        denied.description()
    )
}

pub struct DatabaseSafetyHook;

impl DatabaseSafetyHook {
    pub fn screen(&self, request: &SafetyRequest<'_>) -> PreToolDecision {
        match evaluate(request) {
            SafetyVerdict::Allowed(_) => PreToolDecision::Allow,
            SafetyVerdict::Denied(denied) => PreToolDecision::Deny(denial_message(denied)),
        }
    }
}
