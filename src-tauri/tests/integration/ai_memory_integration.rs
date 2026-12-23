use crate::common::{self, insert_memory_vector_or_panic};
use rusqlite::{Connection, params};
use sqllumen_lib::ai_memory::storage::{self, LexicalSearch};
use sqllumen_lib::ai_memory::types::{
    MemoryOwner, MemoryScope, MemorySource, MemoryType, MemoryUpdate, MemoryVector, MemoryWrite,
    derive_summary, embedding_text, normalize_content, normalize_summary, resolve_summary,
};
use sqllumen_lib::db::connection_groups::insert_group;
use sqllumen_lib::db::connections::insert_connection;

const CONNECTION_NAME: &str = "Primary DB";

fn seed_connection(conn: &Connection) -> String {
    insert_connection(conn, &common::new_connection_data(CONNECTION_NAME, None))
        .expect("insert connection")
}

fn connection_write<'a>(connection_id: &'a str, content: &'a str) -> MemoryWrite<'a> {
    MemoryWrite {
        owner: MemoryOwner::connection(connection_id),
        memory_type: MemoryType::Domain,
        summary: content,
        content,
        source: MemorySource::Manual,
    }
}

#[test]
fn unknown_memory_tags_are_reported_instead_of_assigned_defaults() {
    const CONTENT: &str = "Billing rule";
    const UNKNOWN: &str = "unsupported";
    const SCOPE_COLUMN: usize = 1;
    const TYPE_COLUMN: usize = 4;
    const SOURCE_COLUMN: usize = 7;
    let mut conn = common::test_db_with_vec();
    let connection_id = seed_connection(&conn);
    let id = storage::insert_memory(&conn, &connection_write(&connection_id, CONTENT)).unwrap();
    conn.pragma_update(None, "ignore_check_constraints", true)
        .unwrap();
    for (field, expected_column) in [
        ("scope", SCOPE_COLUMN),
        ("memory_type", TYPE_COLUMN),
        ("source", SOURCE_COLUMN),
    ] {
        let transaction = conn.transaction().unwrap();
        let statement = format!("UPDATE ai_memories SET {field} = ?1 WHERE id = ?2");
        transaction
            .execute(&statement, params![UNKNOWN, id])
            .unwrap();
        let error = storage::get_memory(&transaction, id).unwrap_err();
        let rusqlite::Error::FromSqlConversionFailure(column, kind, cause) = error else {
            panic!("expected a decoding failure for {field}: {error}")
        };
        assert_eq!(column, expected_column);
        assert_eq!(kind, rusqlite::types::Type::Text);
        assert_eq!(cause.to_string(), format!("unexpected value '{UNKNOWN}'"));
        transaction.rollback().unwrap();
    }
}

#[test]
fn migration_creates_unified_ai_memories_table_and_indexes() {
    let conn = common::test_db_with_vec();
    let table_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='ai_memories'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(table_count, 1);

    for legacy in ["connection_memories", "group_memories", "global_memories"] {
        let legacy_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
                [legacy],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(legacy_count, 0, "legacy table {legacy} should be dropped");
    }
}

#[test]
fn insert_get_update_delete_and_list_unified_memory() {
    let conn = common::test_db_with_vec();
    let connection_id = seed_connection(&conn);
    let other_connection =
        insert_connection(&conn, &common::new_connection_data("Other DB", None)).unwrap();

    let first_id = storage::insert_memory(&conn, &connection_write(&connection_id, "First note"))
        .expect("insert first");
    let second_id = storage::insert_memory(
        &conn,
        &MemoryWrite {
            owner: MemoryOwner::connection(&connection_id),
            memory_type: MemoryType::Gotcha,
            summary: "Timezone gotcha",
            content: "Events use Europe/London",
            source: MemorySource::Assistant,
        },
    )
    .expect("insert second");
    let _other = storage::insert_memory(&conn, &connection_write(&other_connection, "Other"))
        .expect("insert other");

    assert!(first_id > 0 && second_id > first_id);

    let loaded = storage::get_memory(&conn, second_id)
        .unwrap()
        .expect("memory found");
    assert_eq!(loaded.scope, MemoryScope::Connection);
    assert_eq!(
        loaded.connection_id.as_deref(),
        Some(connection_id.as_str())
    );
    assert_eq!(loaded.memory_type, MemoryType::Gotcha);
    assert_eq!(loaded.summary, "Timezone gotcha");
    assert_eq!(loaded.content, "Events use Europe/London");
    assert_eq!(loaded.source, MemorySource::Assistant);
    assert!(loaded.created_at > 0);
    assert_eq!(loaded.updated_at, loaded.created_at);

    let listed =
        storage::list_memories_scoped(&conn, MemoryScope::Connection, Some(&connection_id))
            .unwrap();
    assert_eq!(listed.len(), 2);

    let updated = storage::update_memory(
        &conn,
        &MemoryUpdate {
            id: second_id,
            owner: None,
            memory_type: Some(MemoryType::Schema),
            summary: Some("Updated summary"),
            content: Some("Updated body"),
        },
    )
    .unwrap()
    .expect("updated memory");
    assert_eq!(updated.memory_type, MemoryType::Schema);
    assert_eq!(updated.summary, "Updated summary");
    assert_eq!(updated.content, "Updated body");
    assert!(updated.updated_at >= loaded.updated_at);

    let deleted = storage::delete_memory(&conn, first_id).unwrap();
    assert!(deleted.is_some());
    assert!(storage::get_memory(&conn, first_id).unwrap().is_none());
}

#[test]
fn vector_upsert_delete_and_cascade_cleanup_work_on_unified_ids() {
    let conn = common::test_db_with_vec();
    let connection_id = seed_connection(&conn);
    let memory_id =
        storage::insert_memory(&conn, &connection_write(&connection_id, "Orders rule")).unwrap();
    let table = storage::ensure_vec_table(&conn, &connection_id, 4).unwrap();
    insert_memory_vector_or_panic(
        &conn,
        &table,
        MemoryVector {
            memory_id,
            embedding: &[1.0, 0.0, 0.0, 0.0],
        },
    );

    storage::upsert_memory_vector(
        &conn,
        &table,
        &MemoryVector {
            memory_id,
            embedding: &[0.0, 1.0, 0.0, 0.0],
        },
    )
    .expect("upsert replaces existing vector");

    let count: i64 = conn
        .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(count, 1);

    storage::delete_memories_for_connection(&conn, &connection_id).unwrap();
    assert!(storage::get_memory(&conn, memory_id).unwrap().is_none());
    let vec_exists: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
            params![table],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(vec_exists, 0);
}

#[test]
fn lexical_search_ranks_summary_and_content_matches_across_scopes() {
    let conn = common::test_db_with_vec();
    let group_id = insert_group(&conn, "Analytics").unwrap();
    let connection_id = insert_connection(
        &conn,
        &common::new_connection_data("Warehouse", Some(group_id.clone())),
    )
    .unwrap();
    let other_group = insert_group(&conn, "Other").unwrap();

    storage::insert_memory(
        &conn,
        &MemoryWrite {
            owner: MemoryOwner::global(),
            memory_type: MemoryType::Preference,
            summary: "Prefer CTEs",
            content: "Avoid nested subqueries for bookings queries",
            source: MemorySource::Manual,
        },
    )
    .unwrap();
    storage::insert_memory(
        &conn,
        &MemoryWrite {
            owner: MemoryOwner::group(&group_id),
            memory_type: MemoryType::Domain,
            summary: "Valid bookings definition",
            content: "Exclude cancelled and test bookings",
            source: MemorySource::Manual,
        },
    )
    .unwrap();
    storage::insert_memory(
        &conn,
        &MemoryWrite {
            owner: MemoryOwner::group(&other_group),
            memory_type: MemoryType::Domain,
            summary: "Other group bookings",
            content: "Should not leak across groups",
            source: MemorySource::Manual,
        },
    )
    .unwrap();

    let results = storage::search_memories_lexical(
        &conn,
        &LexicalSearch {
            connection_id: &connection_id,
            group_id: Some(&group_id),
            query: "valid bookings",
            limit: 10,
        },
    )
    .unwrap();
    assert_eq!(results.len(), 2);
    assert_eq!(results[0].summary, "Valid bookings definition");
    assert_eq!(results[1].summary, "Prefer CTEs");
}

#[test]
fn batched_reads_skip_deleted_ids_without_reordering_the_other_notes() {
    const FIRST_NOTE: &str = "Use the invoice date";
    const DELETED_NOTE: &str = "Former billing rule";
    const LAST_NOTE: &str = "Use the settlement date for refunds";
    let conn = common::test_db_with_vec();
    let connection_id = seed_connection(&conn);
    let save = |content| {
        let write = connection_write(&connection_id, content);
        let id = storage::insert_memory(&conn, &write).unwrap();
        storage::get_memory(&conn, id).unwrap().unwrap()
    };
    let first = save(FIRST_NOTE);
    let removed = save(DELETED_NOTE);
    let last = save(LAST_NOTE);
    assert_eq!(
        storage::delete_memory(&conn, removed.id).unwrap(),
        Some(removed.clone())
    );

    let loaded = storage::get_memories_by_ids(&conn, &[last.id, removed.id, first.id]).unwrap();

    assert_eq!(loaded, [last, first]);
    assert_eq!(storage::delete_memory(&conn, removed.id).unwrap(), None);
}

#[test]
fn an_incompatible_vector_table_blocks_index_lookup_and_text_edits_without_losing_the_note() {
    const ORIGINAL: &str = "Invoices use the posting date";
    const EDITED: &str = "Invoices use the due date";
    const SEARCH_LIMIT: usize = 1;
    const INCOMPATIBLE_INDEX: &str = "CREATE TABLE ai_memory_vectors_global (embedding BLOB)";
    let conn = common::test_db_with_vec();
    let connection_id = seed_connection(&conn);
    let owner = MemoryOwner::global();
    let write = MemoryWrite {
        owner,
        ..connection_write(&connection_id, ORIGINAL)
    };
    let id = storage::insert_memory(&conn, &write).unwrap();
    let original = storage::get_memory(&conn, id).unwrap();
    conn.execute_batch(INCOMPATIBLE_INDEX).unwrap();

    let search = LexicalSearch {
        connection_id: &connection_id,
        group_id: None,
        query: ORIGINAL,
        limit: SEARCH_LIMIT,
    };
    let update = MemoryUpdate {
        id,
        owner: None,
        memory_type: None,
        summary: None,
        content: Some(EDITED),
    };
    let expected: String = serde_json::from_str(include_str!(
        "../fixtures/assistant/memory-index-error.json"
    ))
    .unwrap();

    let lookup_error = storage::search_memories_without_vectors(&conn, &search).unwrap_err();
    let edit_error = storage::update_memory(&conn, &update).unwrap_err();

    assert_eq!(lookup_error.split(" in ").next(), Some(expected.as_str()));
    assert_eq!(edit_error.split(" in ").next(), Some(expected.as_str()));
    assert_eq!(storage::get_memory(&conn, id).unwrap(), original);
    assert_eq!(
        storage::search_memories_lexical(&conn, &search).unwrap(),
        original.into_iter().collect::<Vec<_>>()
    );
}

#[test]
fn summary_and_validation_helpers_enforce_bounds() {
    assert_eq!(
        derive_summary("\n  First   line  \nSecond line"),
        "First line"
    );
    assert_eq!(
        resolve_summary(None, "Line one\nLine two").unwrap(),
        "Line one"
    );
    assert_eq!(
        resolve_summary(Some("Custom  hook"), "Body").unwrap(),
        "Custom hook"
    );
    assert!(normalize_summary("   ").is_err());
    assert!(normalize_summary(&"a".repeat(200)).is_err());
    assert!(normalize_content("   ").is_err());
    assert!(normalize_content(&"a".repeat(4_500)).is_err());
    assert_eq!(embedding_text("Same", "Same"), "Same");
    assert_eq!(embedding_text("Hook", "Details"), "Hook\nDetails");
}
