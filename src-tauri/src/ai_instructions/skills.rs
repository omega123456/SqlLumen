use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;

use super::types::{
    AiSkill, AssistantScope, BUILT_IN_COMMAND_NAMES, ConnectionOwners, EffectiveSkill,
    EffectiveSkills, INSTRUCTIONS_CHARACTER_LIMIT, SKILL_BODY_CHARACTER_LIMIT,
    SKILL_DESCRIPTION_CHARACTER_LIMIT, SKILL_NAME_CHARACTER_LIMIT, SkillDraft,
};

static SKILL_NAME_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[a-z0-9]+(-[a-z0-9]+)*$").expect("skill name pattern is valid"));

fn character_count(text: &str) -> usize {
    text.chars().count()
}

pub fn validate_instructions(content: &str) -> Result<(), String> {
    let too_long = character_count(content) > INSTRUCTIONS_CHARACTER_LIMIT;
    if too_long {
        return Err(format!(
            "Instructions are limited to {INSTRUCTIONS_CHARACTER_LIMIT} characters"
        ));
    }
    Ok(())
}

fn validate_name(name: &str) -> Result<(), String> {
    if name.is_empty() {
        return Err("Give the skill a name".to_string());
    }
    if character_count(name) > SKILL_NAME_CHARACTER_LIMIT {
        return Err(format!(
            "Skill names are limited to {SKILL_NAME_CHARACTER_LIMIT} characters"
        ));
    }
    if !SKILL_NAME_PATTERN.is_match(name) {
        return Err(
            "Use lowercase letters, digits and single hyphens, like check-naming".to_string(),
        );
    }
    if BUILT_IN_COMMAND_NAMES.contains(&name) {
        return Err(format!("/{name} is a built-in command"));
    }
    Ok(())
}

fn validate_description(description: &str) -> Result<(), String> {
    if description.trim().is_empty() {
        return Err("Describe what the skill does and when to use it".to_string());
    }
    if character_count(description) > SKILL_DESCRIPTION_CHARACTER_LIMIT {
        return Err(format!(
            "Descriptions are limited to {SKILL_DESCRIPTION_CHARACTER_LIMIT} characters"
        ));
    }
    Ok(())
}

fn validate_body(body: &str) -> Result<(), String> {
    if body.trim().is_empty() {
        return Err("Write the skill's instructions".to_string());
    }
    if character_count(body) > SKILL_BODY_CHARACTER_LIMIT {
        return Err(format!(
            "Skill instructions are limited to {SKILL_BODY_CHARACTER_LIMIT} characters"
        ));
    }
    Ok(())
}

pub fn normalize_draft(draft: &SkillDraft) -> SkillDraft {
    SkillDraft {
        name: draft.name.trim().to_string(),
        description: draft.description.trim().to_string(),
        argument_hint: draft.argument_hint.trim().to_string(),
        invocation: draft.invocation,
        body: draft.body.trim_end().to_string(),
    }
}

pub fn validate_draft(draft: &SkillDraft) -> Result<(), String> {
    validate_name(&draft.name)?;
    validate_description(&draft.description)?;
    validate_body(&draft.body)
}

fn scope_rank(scope: AssistantScope) -> usize {
    AssistantScope::broadest_first()
        .iter()
        .position(|candidate| *candidate == scope)
        .unwrap_or_default()
}

fn applies_to(skill: &AiSkill, owners: &ConnectionOwners) -> bool {
    let owner_id = skill.group_id.as_deref().or(skill.connection_id.as_deref());
    owners.owns(skill.scope, owner_id)
}

fn scope_display(owners: &ConnectionOwners, scope: AssistantScope) -> String {
    let label = owners.owner_label(scope).unwrap_or_default();
    match scope {
        AssistantScope::Global => label,
        AssistantScope::Group => format!("Group: {label}"),
        AssistantScope::Connection => format!("Connection: {label}"),
    }
}

pub fn effective_skills(skills: Vec<AiSkill>, owners: &ConnectionOwners) -> EffectiveSkills {
    let mut applicable: Vec<AiSkill> = skills
        .into_iter()
        .filter(|skill| applies_to(skill, owners))
        .collect();
    applicable.sort_by_key(|skill| std::cmp::Reverse(scope_rank(skill.scope)));
    let mut winners: HashMap<String, AssistantScope> = HashMap::new();
    let mut effective = EffectiveSkills::default();
    for skill in applicable {
        let owner_label = owners.owner_label(skill.scope).unwrap_or_default();
        let winning_scope = winners.get(&skill.name).copied();
        let overridden_by = winning_scope.map(|scope| scope_display(owners, scope));
        let entry = EffectiveSkill {
            skill,
            owner_label,
            overridden_by,
        };
        if entry.overridden_by.is_some() {
            effective.overridden.push(entry);
            continue;
        }
        winners.insert(entry.skill.name.clone(), entry.skill.scope);
        effective.skills.push(entry);
    }
    effective
        .skills
        .sort_by(|left, right| left.skill.name.cmp(&right.skill.name));
    effective
}
