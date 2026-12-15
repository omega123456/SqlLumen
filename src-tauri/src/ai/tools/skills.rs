use std::sync::Arc;

use futures::future::BoxFuture;
use serde_json::{Value, json};

use super::contracts::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, ToolInvocation, ToolKind, ToolOutcome,
    ToolSpec, ToolStatus, ValidatedInput, ValidationRequest,
};
use super::state_source::StateSource;
use crate::ai::harness::instructions::LOAD_SKILL_TOOL;
use crate::ai::harness::session::ConnectedSessionId;
use crate::ai::provider::ToolDefinition;
use crate::ai_instructions::types::EffectiveSkill;
use crate::ai_instructions::{effective_skills, resolve_owners};
use crate::commands::helpers::lock_db;
use crate::state::AppState;

const NAME_ARGUMENT: &str = "name";
const DESCRIPTION_INTRO: &str = "Load the full instructions of a saved skill when one fits the request, then follow them. Available skills:";
const UNKNOWN_SKILL: &str = "No skill by that name is available for this connection.";
const REMOVED_SKILL: &str = "The skill is no longer available.";

fn session_skills(
    state: &AppState,
    session: &ConnectedSessionId,
) -> Result<Vec<EffectiveSkill>, String> {
    let info = state
        .assistant
        .session_info(session)
        .ok_or_else(|| "The assistant session has ended".to_string())?;
    let conn = lock_db(state)?;
    let owners = resolve_owners(&conn, &info.profile_id)?;
    let effective = effective_skills(&conn, &owners)?;
    Ok(effective.model_loadable().cloned().collect())
}

fn skill_line(entry: &EffectiveSkill) -> String {
    format!("- {}: {}", entry.skill.name, entry.skill.description)
}

fn definition(skills: &[EffectiveSkill]) -> ToolDefinition {
    let lines: Vec<String> = skills.iter().map(skill_line).collect();
    let names: Vec<&str> = skills
        .iter()
        .map(|entry| entry.skill.name.as_str())
        .collect();
    ToolDefinition {
        name: LOAD_SKILL_TOOL.to_string(),
        description: format!("{DESCRIPTION_INTRO}\n{}", lines.join("\n")),
        parameters: json!({
            "type": "object",
            "properties": { NAME_ARGUMENT: { "type": "string", "enum": names } },
            "required": [NAME_ARGUMENT],
            "additionalProperties": false
        }),
    }
}

fn requested_name(arguments: &Value) -> Option<&str> {
    arguments.get(NAME_ARGUMENT)?.as_str()
}

fn find_skill<'a>(skills: &'a [EffectiveSkill], name: &str) -> Option<&'a EffectiveSkill> {
    skills.iter().find(|entry| entry.skill.name == name)
}

#[derive(Clone)]
pub struct SkillProvider {
    state: StateSource,
}

impl SkillProvider {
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

    fn loadable_skills(&self, session: &ConnectedSessionId) -> Vec<EffectiveSkill> {
        let resolved = self
            .state
            .read(|state| session_skills(state, session))
            .unwrap_or_else(|| Ok(Vec::new()));
        resolved.unwrap_or_else(|error| {
            tracing::warn!(%error, "assistant skills could not be listed");
            Vec::new()
        })
    }

    fn load_body(&self, invocation: &ToolInvocation) -> ToolOutcome {
        let skills = self.loadable_skills(&invocation.identity.session);
        let found =
            requested_name(&invocation.input.canonical).and_then(|name| find_skill(&skills, name));
        match found {
            Some(entry) => ToolOutcome::completed_text(entry.skill.body.clone()),
            None => ToolOutcome::ended(ToolStatus::Failed, REMOVED_SKILL),
        }
    }
}

impl CapabilityProvider for SkillProvider {
    fn origin(&self) -> ProviderOrigin {
        ProviderOrigin::BuiltIn
    }

    fn tools(&self, scope: &AvailabilityScope<'_>) -> Vec<ToolSpec> {
        let skills = self.loadable_skills(scope.session);
        if skills.is_empty() {
            return Vec::new();
        }
        vec![ToolSpec {
            definition: definition(&skills),
            kind: ToolKind::Skill,
        }]
    }

    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        let skills = self.loadable_skills(request.scope.session);
        let name = requested_name(request.arguments).ok_or(UNKNOWN_SKILL)?;
        let entry = find_skill(&skills, name).ok_or(UNKNOWN_SKILL)?;
        Ok(ValidatedInput::new(json!({ NAME_ARGUMENT: name }))
            .with_label(entry.owner_label.clone())
            .with_target(entry.skill.scope.as_str()))
    }

    fn execute(&self, invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome> {
        let outcome = self.load_body(&invocation);
        Box::pin(async move { outcome })
    }
}
