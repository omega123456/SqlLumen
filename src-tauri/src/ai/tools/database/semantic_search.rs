use super::discovery::Discovery;
#[cfg(not(coverage))]
use super::discovery::{Hint, Record};
use crate::ai::tools::contracts::AvailabilityScope;
use crate::commands::schema_index;
use crate::mysql::registry::PoolLease;
use crate::state::AppState;

pub fn available(state: &AppState, scope: &AvailabilityScope<'_>) -> bool {
    let Ok(snapshot) = state.assistant.snapshot(scope.session) else {
        return false;
    };
    schema_index::get_index_status_impl(state, snapshot.info.connection_id)
        .is_ok_and(|status| status.status == "ready")
}

#[cfg(not(coverage))]
pub(super) async fn search(
    state: &AppState,
    lease: &PoolLease,
    query: &str,
) -> Result<Discovery, String> {
    let verified = schema_index::assistant_search(state, lease, query).await?;
    let mut records = Vec::new();
    for item in verified {
        let metadata = serde_json::from_str(&item.ddl_text).map_err(|error| error.to_string())?;
        records.push(candidate(metadata, query));
    }
    Ok(Discovery {
        records,
        exhaustive: false,
    })
}

#[cfg(not(coverage))]
pub(crate) fn order_by_relevance(lease: &PoolLease, results: &mut [schema_index::SearchResult]) {
    let preferred = lease.params.default_database.as_ref();
    results.sort_by(|left, right| {
        let left_local = preferred == Some(&left.db_name);
        let right_local = preferred == Some(&right.db_name);
        right
            .score
            .total_cmp(&left.score)
            .then(right_local.cmp(&left_local))
            .then(left.db_name.cmp(&right.db_name))
            .then(left.table_name.cmp(&right.table_name))
            .then(left.chunk_id.cmp(&right.chunk_id))
    });
}

#[cfg(not(coverage))]
fn candidate(metadata: super::metadata::Metadata, query: &str) -> Record {
    const MAX_HINTS: usize = 4;
    let query = query.to_lowercase();
    let mut fields = metadata.columns;
    let priority = |field: &super::metadata::Field| {
        let name = field.name.to_lowercase();
        let matches = query.split_whitespace().any(|term| name.contains(term));
        let temporal = matches!(field.kind.as_str(), "date" | "datetime" | "timestamp");
        match () {
            _ if field.key == "PRI" => 0,
            _ if temporal => 1,
            _ if matches => 2,
            _ if !field.key.is_empty() => 3,
            _ => 4,
        }
    };
    fields.sort_by_cached_key(priority);
    let columns = fields
        .into_iter()
        .take(MAX_HINTS)
        .map(|field| Hint {
            name: field.name,
            kind: field.kind,
            key: field.key,
        })
        .collect();
    Record::Candidate {
        table: format!("{}.{}", metadata.database, metadata.table),
        reason: "verified index or related table".into(),
        columns,
    }
}

#[cfg(coverage)]
pub(super) async fn search(
    _state: &AppState,
    _lease: &PoolLease,
    _query: &str,
) -> Result<Discovery, String> {
    Err(crate::mysql::logged_query::UNAVAILABLE_IN_COVERAGE_MESSAGE.into())
}

#[cfg(not(coverage))]
pub(crate) async fn visible(
    lease: &PoolLease,
    candidates: Vec<schema_index::SearchResult>,
) -> Result<Vec<schema_index::SearchResult>, String> {
    use super::{metadata, read_request::Table};
    let mut connection = lease
        .pool
        .checkout()
        .await
        .map_err(|error| error.to_string())?;
    let mut seen = std::collections::HashSet::new();
    let mut visible = Vec::new();
    for mut candidate in candidates.into_iter().take(super::SEARCH_LIMIT) {
        let table = Table {
            database: candidate.db_name.clone(),
            table: candidate.table_name.clone(),
        };
        let eligible = candidate.chunk_type == "table" && seen.insert(table.clone());
        if !eligible {
            continue;
        }
        let Ok(live) = metadata::lookup(&mut connection, &table).await else {
            tracing::debug!("skipped invisible indexed object");
            continue;
        };
        let ordinary =
            live.object_type == "BASE TABLE" && live.columns.iter().all(|field| field.complete);
        if !ordinary {
            continue;
        }
        let unchanged = matches_index(&mut connection, &table, &candidate.ddl_text).await;
        if !unchanged {
            continue;
        }
        candidate.ddl_text = serde_json::to_string(&live).map_err(|error| error.to_string())?;
        candidate.chunk_key.clear();
        candidate.ref_db_name = None;
        candidate.ref_table_name = None;
        visible.push(candidate);
    }
    Ok(visible)
}

#[cfg(not(coverage))]
async fn matches_index(
    connection: &mut mysql_async::Conn,
    table: &super::read_request::Table,
    indexed: &str,
) -> bool {
    use crate::mysql::schema_queries::{SchemaObjectRef, query_ddl_on_connection};
    use crate::schema_index::builder::{compact_ddl_for_llm, normalize_table_ddl};
    let object = SchemaObjectRef {
        database: &table.database,
        object_name: &table.table,
        object_type: "table",
    };
    let Ok(ddl) = query_ddl_on_connection(connection, object).await else {
        tracing::debug!("assistant could not verify indexed definition");
        return false;
    };
    let normalized = normalize_table_ddl(&table.database, &table.table, &compact_ddl_for_llm(&ddl));
    let expected =
        normalize_table_ddl(&table.database, &table.table, &compact_ddl_for_llm(indexed));
    !normalized.is_empty() && normalized == expected
}
