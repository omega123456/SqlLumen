use serde::{Deserialize, Serialize};

pub use crate::assistant_scope::AssistantScope;

pub const INSTRUCTIONS_CHARACTER_LIMIT: usize = 8_000;
pub const SKILL_BODY_CHARACTER_LIMIT: usize = 20_000;
pub const SKILL_DESCRIPTION_CHARACTER_LIMIT: usize = 1_024;
pub const SKILL_NAME_CHARACTER_LIMIT: usize = 64;
pub const BUILT_IN_COMMAND_NAMES: [&str; 1] = ["remember"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScopeOwner {
    pub scope: AssistantScope,
    pub owner_id: Option<String>,
}

impl ScopeOwner {
    pub fn global() -> Self {
        Self {
            scope: AssistantScope::Global,
            owner_id: None,
        }
    }

    pub fn group_id(&self) -> Option<&str> {
        match self.scope {
            AssistantScope::Group => self.owner_id.as_deref(),
            AssistantScope::Connection | AssistantScope::Global => None,
        }
    }

    pub fn connection_id(&self) -> Option<&str> {
        match self.scope {
            AssistantScope::Connection => self.owner_id.as_deref(),
            AssistantScope::Group | AssistantScope::Global => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredInstructions {
    pub id: i64,
    pub scope: AssistantScope,
    pub group_id: Option<String>,
    pub connection_id: Option<String>,
    pub content: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SkillInvocationMode {
    Both,
    User,
    Model,
}

impl SkillInvocationMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            SkillInvocationMode::Both => "both",
            SkillInvocationMode::User => "user",
            SkillInvocationMode::Model => "model",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "both" => Some(SkillInvocationMode::Both),
            "user" => Some(SkillInvocationMode::User),
            "model" => Some(SkillInvocationMode::Model),
            _ => None,
        }
    }

    pub fn user_can_run(&self) -> bool {
        *self != SkillInvocationMode::Model
    }

    pub fn model_can_load(&self) -> bool {
        *self != SkillInvocationMode::User
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSkill {
    pub id: i64,
    pub scope: AssistantScope,
    pub group_id: Option<String>,
    pub connection_id: Option<String>,
    pub name: String,
    pub description: String,
    pub argument_hint: String,
    pub invocation: SkillInvocationMode,
    pub body: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillDraft {
    pub name: String,
    pub description: String,
    pub argument_hint: String,
    pub invocation: SkillInvocationMode,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroupOwner {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectionOwners {
    pub connection_id: String,
    pub connection_name: String,
    pub group: Option<GroupOwner>,
}

impl ConnectionOwners {
    pub fn owner_for(&self, scope: AssistantScope) -> Option<ScopeOwner> {
        let owner_id = match scope {
            AssistantScope::Global => None,
            AssistantScope::Group => Some(self.group.as_ref()?.id.clone()),
            AssistantScope::Connection => Some(self.connection_id.clone()),
        };
        Some(ScopeOwner { scope, owner_id })
    }

    pub fn owner_label(&self, scope: AssistantScope) -> Option<String> {
        match scope {
            AssistantScope::Global => Some(GLOBAL_LABEL.to_string()),
            AssistantScope::Group => Some(self.group.as_ref()?.name.clone()),
            AssistantScope::Connection => Some(self.connection_name.clone()),
        }
    }

    fn has_owner(&self, scope: AssistantScope) -> bool {
        self.owner_for(scope).is_some()
    }

    pub fn applicable_scopes(&self) -> Vec<AssistantScope> {
        AssistantScope::broadest_first()
            .into_iter()
            .filter(|scope| self.has_owner(*scope))
            .collect()
    }

    pub fn owns(&self, scope: AssistantScope, owner_id: Option<&str>) -> bool {
        let Some(owner) = self.owner_for(scope) else {
            return false;
        };
        let expected_owner_id = owner.owner_id.as_deref();
        expected_owner_id == owner_id
    }
}

pub const GLOBAL_LABEL: &str = "Global";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionEntry {
    pub scope: AssistantScope,
    pub owner_label: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveSkill {
    pub skill: AiSkill,
    pub owner_label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overridden_by: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveSkills {
    pub skills: Vec<EffectiveSkill>,
    pub overridden: Vec<EffectiveSkill>,
}

impl EffectiveSkills {
    pub fn find(&self, name: &str) -> Option<&EffectiveSkill> {
        self.skills.iter().find(|entry| entry.skill.name == name)
    }

    pub fn model_loadable(&self) -> impl Iterator<Item = &EffectiveSkill> {
        self.skills
            .iter()
            .filter(|entry| entry.skill.invocation.model_can_load())
    }
}
