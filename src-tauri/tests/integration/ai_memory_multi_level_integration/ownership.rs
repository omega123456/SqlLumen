use super::*;
use crate::common::ai_instructions_fixtures::seed_owners;
use serde::Deserialize;
use sqllumen_lib::commands::ai_memory::{MoveMemoryRequest, move_memory_full};

const INVALID_OWNERS: &str = include_str!("../../fixtures/assistant/memory-owners.json");
const UNGROUPED_SESSION: &str = "ungrouped";
const REMOVED_SESSION: &str = "removed";
const MISSING_CONNECTION: &str = "missing";
const CONTENT: &str = "Use the billing calendar";

#[derive(Deserialize)]
struct InvalidOwner {
    request: SaveMemoryRequest,
    error: String,
}

#[test]
fn invalid_owners_do_not_fall_back_to_global_memory() {
    let state = common::test_app_state();
    let owners = seed_owners(&state.db.lock().unwrap());
    common::map_session(&state, UNGROUPED_SESSION, &owners.loose_connection_id);
    common::map_session(&state, REMOVED_SESSION, MISSING_CONNECTION);
    let cases: Vec<InvalidOwner> = serde_json::from_str(INVALID_OWNERS).unwrap();
    for case in cases {
        assert_eq!(save_memory_impl(&state, &case.request), Err(case.error));
    }
    assert!(list_global_memories_impl(&state).unwrap().is_empty());
}

#[tokio::test]
async fn stale_scope_cannot_move_or_delete_a_connection_note() {
    let (state, group_id, connection_id) = seed_owner_state();
    let request = SaveMemoryRequest {
        scope: MemoryScope::Connection,
        connection_id: Some(format!(" {connection_id} ")),
        session_id: None,
        group_id: None,
        memory_type: None,
        summary: None,
        content: CONTENT.to_string(),
    };
    let saved = save_memory_impl(&state, &request).unwrap();
    assert_eq!(saved.connection_id.as_ref(), Some(&connection_id));
    let move_request = MoveMemoryRequest {
        memory_id: saved.id,
        from_scope: MemoryScope::Group,
        from_group_id: Some(group_id),
        from_connection_id: None,
        to_scope: MemoryScope::Global,
        to_group_id: None,
        to_connection_id: None,
    };
    let wrong_scope = format!("Memory with id {} not found at source scope", saved.id);
    assert_eq!(
        move_memory_full(&state, &move_request).await,
        Err(wrong_scope)
    );
    let stale = DeleteMemoryRequest {
        scope: Some(MemoryScope::Group),
        memory_id: saved.id,
    };
    let missing = format!("Memory with id {} not found", saved.id);
    assert_eq!(delete_memory_impl(&state, &stale), Err(missing.clone()));
    let remaining = list_connection_memories_impl(&state, &connection_id).unwrap();
    assert_eq!(remaining, vec![saved]);
    let current = DeleteMemoryRequest {
        scope: Some(MemoryScope::Connection),
        ..stale
    };
    delete_memory_impl(&state, &current).unwrap();
    assert_eq!(delete_memory_impl(&state, &current), Err(missing));
}
