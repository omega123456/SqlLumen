use std::sync::{Arc, Mutex};

use rusqlite::params;
use serde_json::Value;
use sqllumen_lib::ai_instructions::compose::compose_instructions_block;
use sqllumen_lib::ai_instructions::effective_instructions;
use sqllumen_lib::ai_instructions::storage;
use sqllumen_lib::ai_instructions::types::{
    AssistantScope, INSTRUCTIONS_CHARACTER_LIMIT, SkillInvocationMode,
};
use sqllumen_lib::commands::ai_instructions::{
    SaveInstructionsRequest, list_ai_instructions_impl, preview_ai_instructions_impl,
    save_ai_instructions_impl,
};
use sqllumen_lib::db::{connection_groups, connections};

use crate::common::ai_instructions_fixtures::{
    DraftSpec, SeededOwners, instructions_fixture, instructions_text, seed_owners, skill_draft,
};
use crate::common::{test_app_state_with_db, test_db_fk_enabled};

const SKILL_NAME: &str = "check-naming";
const SKILL_DESCRIPTION: &str = "Check naming rules.";
const GLOBAL_ROW_WITH_GROUP: &str = "INSERT INTO ai_instructions (scope, group_id, connection_id, content, updated_at) VALUES ('global', ?1, NULL, 'x', 'now')";
const UNKNOWN_SCOPE_ROW: &str = "INSERT INTO ai_instructions (scope, group_id, connection_id, content, updated_at) VALUES ('team', NULL, NULL, 'x', 'now')";
const SECOND_GLOBAL_ROW: &str = "INSERT INTO ai_instructions (scope, group_id, connection_id, content, updated_at) VALUES ('global', NULL, NULL, 'x', 'now')";

fn to_json(value: impl serde::Serialize) -> Value {
    serde_json::to_value(value).expect("value serializes")
}

fn save_request(
    scope: AssistantScope,
    owner_id: Option<&str>,
    content: &str,
) -> SaveInstructionsRequest {
    SaveInstructionsRequest {
        scope,
        owner_id: owner_id.map(str::to_string),
        content: content.to_string(),
    }
}

fn save_all_scopes(conn: &rusqlite::Connection, owners: &SeededOwners) {
    storage::save_instructions(
        conn,
        &owners.global(),
        &instructions_text("globalInstructions"),
    )
    .expect("global saved");
    storage::save_instructions(
        conn,
        &owners.group(),
        &instructions_text("groupInstructions"),
    )
    .expect("group saved");
    storage::save_instructions(
        conn,
        &owners.grouped_connection(),
        &instructions_text("connectionInstructions"),
    )
    .expect("connection saved");
}

fn scopes_of(conn: &rusqlite::Connection) -> Vec<AssistantScope> {
    storage::list_instructions(conn)
        .expect("instructions list")
        .into_iter()
        .map(|row| row.scope)
        .collect()
}

fn skill_names(conn: &rusqlite::Connection) -> Vec<String> {
    storage::list_skills(conn)
        .expect("skills list")
        .into_iter()
        .map(|skill| skill.name)
        .collect()
}

fn save_through_commands(state: &sqllumen_lib::state::AppState, owners: &SeededOwners) {
    let global = save_request(
        AssistantScope::Global,
        None,
        &instructions_text("globalInstructions"),
    );
    let group = save_request(
        AssistantScope::Group,
        Some(&owners.group_id),
        &instructions_text("groupInstructions"),
    );
    let connection = save_request(
        AssistantScope::Connection,
        Some(&owners.grouped_connection_id),
        &instructions_text("connectionInstructions"),
    );
    for request in [global, group, connection] {
        save_ai_instructions_impl(state, &request).expect("instructions saved");
    }
}

#[test]
fn scope_constraints_reject_mismatched_owners_and_owner_deletion_cascades() {
    let conn = test_db_fk_enabled();
    let owners = seed_owners(&conn);
    save_all_scopes(&conn, &owners);
    let draft = skill_draft(&DraftSpec {
        name: SKILL_NAME,
        description: SKILL_DESCRIPTION,
        invocation: SkillInvocationMode::Both,
    });
    for owner in [owners.group(), owners.grouped_connection()] {
        storage::insert_skill(
            &conn,
            &storage::SkillWrite {
                owner: &owner,
                draft: &draft,
            },
        )
        .expect("skill saved");
    }

    assert!(
        conn.execute(GLOBAL_ROW_WITH_GROUP, params![owners.group_id])
            .is_err()
    );
    assert!(conn.execute(UNKNOWN_SCOPE_ROW, []).is_err());
    assert!(conn.execute(SECOND_GLOBAL_ROW, []).is_err());

    let owner = owners.grouped_connection();
    let instructions = storage::find_instructions(&conn, &owner).unwrap().unwrap();
    assert_eq!(
        instructions.content,
        instructions_text("connectionInstructions")
    );
    connections::delete_connection(&conn, &owners.grouped_connection_id)
        .expect("connection deleted");
    assert_eq!(storage::find_instructions(&conn, &owner).unwrap(), None);
    assert_eq!(
        scopes_of(&conn),
        vec![AssistantScope::Global, AssistantScope::Group]
    );
    assert_eq!(skill_names(&conn), vec![SKILL_NAME.to_string()]);

    connection_groups::delete_group(&conn, &owners.group_id).expect("group deleted");
    assert_eq!(scopes_of(&conn), vec![AssistantScope::Global]);
    assert_eq!(skill_names(&conn), Vec::<String>::new());
}

#[test]
fn effective_instructions_compose_in_scope_order() {
    let conn = test_db_fk_enabled();
    let owners = seed_owners(&conn);
    save_all_scopes(&conn, &owners);

    let grouped = effective_instructions(&conn, &owners.grouped_owners(&conn)).expect("resolves");
    let loose = effective_instructions(&conn, &owners.loose_owners(&conn)).expect("resolves");

    let expected = instructions_fixture("commercePreview");
    assert_eq!(to_json(&grouped), expected["entries"]);
    assert_eq!(
        compose_instructions_block(&grouped).map(Value::from),
        Some(expected["composed"].clone())
    );
    assert_eq!(
        to_json(&loose),
        instructions_fixture("analyticsPreview")["entries"]
    );
    assert_eq!(compose_instructions_block(&[]), None);
}

#[test]
fn instruction_commands_save_preview_and_clear_each_scope() {
    let db = test_db_fk_enabled();
    let owners = seed_owners(&db);
    let state = test_app_state_with_db(Arc::new(Mutex::new(db)));
    let too_long = "x".repeat(INSTRUCTIONS_CHARACTER_LIMIT + 1);

    let over_limit = save_ai_instructions_impl(
        &state,
        &save_request(AssistantScope::Global, None, &too_long),
    );
    let missing_owner =
        save_ai_instructions_impl(&state, &save_request(AssistantScope::Group, None, "x"));
    let global_with_owner = save_ai_instructions_impl(
        &state,
        &save_request(AssistantScope::Global, Some(&owners.group_id), "x"),
    );
    assert!(over_limit.is_err());
    assert!(missing_owner.is_err());
    assert!(global_with_owner.is_err());

    save_through_commands(&state, &owners);
    let commerce = preview_ai_instructions_impl(&state, &owners.grouped_connection_id)
        .expect("preview resolves");
    let analytics = preview_ai_instructions_impl(&state, &owners.loose_connection_id)
        .expect("preview resolves");
    assert_eq!(to_json(&commerce), instructions_fixture("commercePreview"));
    assert_eq!(
        to_json(&analytics),
        instructions_fixture("analyticsPreview")
    );

    let remaining = save_ai_instructions_impl(
        &state,
        &save_request(AssistantScope::Group, Some(&owners.group_id), "   "),
    )
    .expect("blank content clears the scope");
    let scopes: Vec<AssistantScope> = remaining.iter().map(|row| row.scope).collect();
    assert_eq!(
        scopes,
        vec![AssistantScope::Global, AssistantScope::Connection]
    );
    assert_eq!(list_ai_instructions_impl(&state), Ok(remaining));
}
