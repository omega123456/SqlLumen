use crate::common;
use sqllumen_lib::db::ssl_mode::SslMode;

use sqllumen_lib::db::connection_groups::{
    GroupChanges, delete_group, get_group, insert_group, list_groups, update_group,
};
use sqllumen_lib::db::connections::{NewConnectionData, get_connection, insert_connection};

#[test]
fn test_insert_group_returns_uuid() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let id = insert_group(&conn, "Production").expect("should insert");
    assert!(!id.is_empty());
    assert!(uuid::Uuid::parse_str(&id).is_ok());
}

#[test]
fn test_get_group_returns_record() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let id = insert_group(&conn, "Production").expect("should insert");

    let record = get_group(&conn, &id)
        .expect("should not error")
        .expect("should find");

    assert_eq!(record.id, id);
    assert_eq!(record.name, "Production");
    assert!(record.parent_id.is_none());
    assert_eq!(record.sort_order, 0);
    assert!(!record.created_at.is_empty());
}

#[test]
fn test_get_group_returns_none_for_missing() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let result = get_group(&conn, "nonexistent").expect("should not error");
    assert!(result.is_none());
}

#[test]
fn test_list_groups_empty() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let list = list_groups(&conn).expect("should list");
    assert!(list.is_empty());
}

#[test]
fn test_list_groups_returns_all_sorted() {
    let conn = common::migrated_test_db_without_foreign_keys();
    insert_group(&conn, "Beta").expect("should insert");
    insert_group(&conn, "Alpha").expect("should insert");

    let list = list_groups(&conn).expect("should list");
    let names: Vec<&str> = list.iter().map(|group| group.name.as_str()).collect();
    assert_eq!(names, vec!["Alpha", "Beta"]);
}

#[test]
fn test_update_group_writes_name_and_colour() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let id = insert_group(&conn, "Old Name").expect("should insert");
    let inserted = get_group(&conn, &id)
        .expect("should not error")
        .expect("should find");
    assert!(inserted.color.is_none());

    let coloured = GroupChanges {
        name: "New Name",
        color: Some("#d13438"),
    };
    update_group(&conn, &id, &coloured).expect("should update");
    let record = get_group(&conn, &id)
        .expect("should not error")
        .expect("should find");
    assert_eq!(record.name, "New Name");
    assert_eq!(record.color.as_deref(), Some("#d13438"));

    let cleared = GroupChanges {
        name: "New Name",
        color: None,
    };
    update_group(&conn, &id, &cleared).expect("should clear colour");
    let listed = list_groups(&conn).expect("should list");
    assert!(listed[0].color.is_none());
}

#[test]
fn test_update_group_errors_for_missing() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let changes = GroupChanges {
        name: "Name",
        color: None,
    };
    let result = update_group(&conn, "nonexistent", &changes);
    assert!(result.is_err());
}

#[test]
fn test_delete_group_removes_record() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let id = insert_group(&conn, "To Delete").expect("should insert");

    delete_group(&conn, &id).expect("should delete");

    let result = get_group(&conn, &id).expect("should not error");
    assert!(result.is_none());
}

#[test]
fn test_delete_group_errors_for_missing() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let result = delete_group(&conn, "nonexistent");
    assert!(result.is_err());
}

#[test]
fn test_delete_group_nullifies_connections() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let group_id = insert_group(&conn, "My Group").expect("should insert");

    let conn_data = NewConnectionData {
        name: "Test DB".to_string(),
        host: "localhost".to_string(),
        port: 3306,
        username: "root".to_string(),
        default_database: None,
        ssl_mode: SslMode::Disabled,
        ssl_ca_path: None,
        ssl_cert_path: None,
        ssl_key_path: None,
        color: None,
        group_id: Some(group_id.clone()),
        read_only: false,
        sort_order: 0,
        connect_timeout_secs: None,
        keepalive_interval_secs: None,
    };
    let conn_id = insert_connection(&conn, &conn_data).expect("should insert");

    delete_group(&conn, &group_id).expect("should delete");

    let record = get_connection(&conn, &conn_id)
        .expect("should not error")
        .expect("connection should still exist");
    assert!(record.group_id.is_none());
}

fn group_memory_owner(group_id: &str) -> sqllumen_lib::ai_memory::types::MemoryOwner<'_> {
    sqllumen_lib::ai_memory::types::MemoryOwner {
        scope: sqllumen_lib::ai_memory::types::MemoryScope::Group,
        owner_id: Some(group_id),
    }
}

fn seed_group_memory(conn: &rusqlite::Connection, group_id: &str, text: &str) -> i64 {
    use sqllumen_lib::ai_memory::storage;
    use sqllumen_lib::ai_memory::types::{MemorySource, MemoryType, MemoryWrite};
    storage::insert_memory(
        conn,
        &MemoryWrite {
            owner: group_memory_owner(group_id),
            memory_type: MemoryType::Domain,
            summary: text,
            content: text,
            source: MemorySource::Manual,
        },
    )
    .expect("insert group memory")
}

#[test]
fn test_delete_group_cascades_group_memories_and_vec_table() {
    use sqllumen_lib::ai_memory::storage;
    use sqllumen_lib::ai_memory::types::{MemoryScope, MemoryVector};

    sqllumen_lib::init_sqlite_vec();
    let conn = common::migrated_test_db_without_foreign_keys();
    let group_id = insert_group(&conn, "Cascade Group").expect("should insert");
    let other_id = insert_group(&conn, "Other Group").expect("should insert");

    let first_id = seed_group_memory(&conn, &group_id, "A");
    let table = storage::ensure_vec_table_for_scope(&conn, group_memory_owner(&group_id), 4)
        .expect("ensure vec table");
    storage::insert_memory_vector(
        &conn,
        &table,
        &MemoryVector {
            memory_id: first_id,
            embedding: &[1.0, 0.0, 0.0, 0.0],
        },
    )
    .expect("insert vector");
    seed_group_memory(&conn, &other_id, "Keep");

    delete_group(&conn, &group_id).expect("should delete");

    assert!(
        storage::list_memories_scoped(&conn, MemoryScope::Group, Some(&group_id))
            .unwrap()
            .is_empty(),
        "group memories should be cascade-deleted"
    );
    let vec_exists: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?1",
            [&table],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(vec_exists, 0, "group vec table should be dropped");
    let preserved =
        storage::list_memories_scoped(&conn, MemoryScope::Group, Some(&other_id)).unwrap();
    let preserved_contents: Vec<&str> = preserved
        .iter()
        .map(|memory| memory.content.as_str())
        .collect();
    assert_eq!(preserved_contents, vec!["Keep"]);
}

#[test]
fn test_insert_group_timestamp_is_iso8601() {
    let conn = common::migrated_test_db_without_foreign_keys();
    let id = insert_group(&conn, "Test").expect("should insert");

    let record = get_group(&conn, &id)
        .expect("should not error")
        .expect("should find");

    assert!(
        record.created_at.contains('T') && record.created_at.ends_with('Z'),
        "created_at should be ISO 8601: {}",
        record.created_at
    );
}
