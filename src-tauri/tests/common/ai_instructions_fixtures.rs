use std::sync::LazyLock;

use rusqlite::Connection;
use serde_json::Value;
use sqllumen_lib::ai_instructions::resolve_owners;
use sqllumen_lib::ai_instructions::types::{
    AssistantScope, ConnectionOwners, ScopeOwner, SkillDraft, SkillInvocationMode,
};
use sqllumen_lib::db::{connection_groups, connections};

use super::new_connection_data;

pub static INSTRUCTIONS_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/instructions.json"))
        .expect("instructions fixture is valid JSON")
});

pub const GROUP_NAME: &str = "Production";
pub const GROUPED_CONNECTION_NAME: &str = "Commerce";
pub const LOOSE_CONNECTION_NAME: &str = "Analytics";

pub fn instructions_fixture(key: &str) -> Value {
    INSTRUCTIONS_FIXTURE[key].clone()
}

pub fn instructions_text(key: &str) -> String {
    INSTRUCTIONS_FIXTURE[key]
        .as_str()
        .unwrap_or_default()
        .to_string()
}

pub struct SeededOwners {
    pub group_id: String,
    pub grouped_connection_id: String,
    pub loose_connection_id: String,
}

impl SeededOwners {
    pub fn global(&self) -> ScopeOwner {
        ScopeOwner::global()
    }

    pub fn group(&self) -> ScopeOwner {
        ScopeOwner {
            scope: AssistantScope::Group,
            owner_id: Some(self.group_id.clone()),
        }
    }

    pub fn grouped_connection(&self) -> ScopeOwner {
        ScopeOwner {
            scope: AssistantScope::Connection,
            owner_id: Some(self.grouped_connection_id.clone()),
        }
    }

    pub fn grouped_owners(&self, conn: &Connection) -> ConnectionOwners {
        resolve_owners(conn, &self.grouped_connection_id).expect("grouped connection resolves")
    }

    pub fn loose_owners(&self, conn: &Connection) -> ConnectionOwners {
        resolve_owners(conn, &self.loose_connection_id).expect("loose connection resolves")
    }
}

pub fn seed_owners(conn: &Connection) -> SeededOwners {
    let group_id = connection_groups::insert_group(conn, GROUP_NAME).expect("group is created");
    let grouped = new_connection_data(GROUPED_CONNECTION_NAME, Some(group_id.clone()));
    let loose = new_connection_data(LOOSE_CONNECTION_NAME, None);
    SeededOwners {
        grouped_connection_id: connections::insert_connection(conn, &grouped)
            .expect("grouped connection is created"),
        loose_connection_id: connections::insert_connection(conn, &loose)
            .expect("loose connection is created"),
        group_id,
    }
}

pub struct DraftSpec<'a> {
    pub name: &'a str,
    pub description: &'a str,
    pub invocation: SkillInvocationMode,
}

pub fn skill_draft(spec: &DraftSpec<'_>) -> SkillDraft {
    SkillDraft {
        name: spec.name.to_string(),
        description: spec.description.to_string(),
        argument_hint: String::new(),
        invocation: spec.invocation,
        body: format!("Steps for {}.", spec.name),
    }
}
