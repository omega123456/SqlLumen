use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use sqllumen_lib::ai_instructions::types::{
    AiSkill, AssistantScope, EffectiveSkill, EffectiveSkills, SKILL_BODY_CHARACTER_LIMIT,
    SKILL_DESCRIPTION_CHARACTER_LIMIT, SkillDraft, SkillInvocationMode,
};
use sqllumen_lib::commands::ai_instructions::{
    SaveSkillRequest, delete_ai_skill_impl, list_ai_skills_impl, list_effective_skills_impl,
    save_ai_skill_impl,
};
use sqllumen_lib::state::AppState;

use crate::common::ai_instructions_fixtures::{
    DraftSpec, SeededOwners, instructions_fixture, instructions_text, seed_owners, skill_draft,
};
use crate::common::{test_app_state_with_db, test_db_fk_enabled};

const SLOW_QUERY_SKILL: &str = "explain-slow-query";
const REVENUE_SKILL: &str = "monthly-revenue";
const PII_SKILL: &str = "pii-scan";
const DESCRIPTION: &str = "Use when it fits.";
const RENAMED_DESCRIPTION: &str = "Use when the user asks.";

struct SkillsHarness {
    state: AppState,
    owners: SeededOwners,
}

impl SkillsHarness {
    fn new() -> Self {
        let db = test_db_fk_enabled();
        let owners = seed_owners(&db);
        Self {
            state: test_app_state_with_db(Arc::new(Mutex::new(db))),
            owners,
        }
    }

    fn owner_id(&self, scope: AssistantScope) -> Option<String> {
        match scope {
            AssistantScope::Global => None,
            AssistantScope::Group => Some(self.owners.group_id.clone()),
            AssistantScope::Connection => Some(self.owners.grouped_connection_id.clone()),
        }
    }

    fn save(&self, scope: AssistantScope, draft: SkillDraft) -> Result<AiSkill, String> {
        let request = SaveSkillRequest {
            id: None,
            scope,
            owner_id: self.owner_id(scope),
            draft,
        };
        save_ai_skill_impl(&self.state, &request)
    }
}

fn draft(name: &str, invocation: SkillInvocationMode) -> SkillDraft {
    skill_draft(&DraftSpec {
        name,
        description: DESCRIPTION,
        invocation,
    })
}

fn summary_of(entry: &EffectiveSkill) -> Value {
    json!({
        "name": entry.skill.name,
        "ownerLabel": entry.owner_label,
        "overriddenBy": entry.overridden_by,
    })
}

fn summarise(effective: &EffectiveSkills) -> Value {
    json!({
        "skills": effective.skills.iter().map(summary_of).collect::<Vec<Value>>(),
        "overridden": effective.overridden.iter().map(summary_of).collect::<Vec<Value>>(),
    })
}

#[test]
fn the_narrowest_scope_wins_and_overridden_copies_are_listed() {
    let harness = SkillsHarness::new();
    harness
        .save(
            AssistantScope::Global,
            draft(SLOW_QUERY_SKILL, SkillInvocationMode::Both),
        )
        .expect("global skill saved");
    harness
        .save(
            AssistantScope::Group,
            draft(SLOW_QUERY_SKILL, SkillInvocationMode::Both),
        )
        .expect("group override saved");
    harness
        .save(
            AssistantScope::Connection,
            draft(REVENUE_SKILL, SkillInvocationMode::User),
        )
        .expect("connection skill saved");
    harness
        .save(
            AssistantScope::Global,
            draft(PII_SKILL, SkillInvocationMode::Model),
        )
        .expect("model-only skill saved");

    let commerce =
        list_effective_skills_impl(&harness.state, &harness.owners.grouped_connection_id)
            .expect("effective skills resolve");
    let analytics = list_effective_skills_impl(&harness.state, &harness.owners.loose_connection_id)
        .expect("effective skills resolve");

    assert_eq!(
        summarise(&commerce),
        instructions_fixture("effectiveSkillsForCommerce")
    );
    assert_eq!(
        summarise(&analytics),
        instructions_fixture("effectiveSkillsForAnalytics")
    );
    let model_loadable: Vec<&str> = commerce
        .model_loadable()
        .map(|entry| entry.skill.name.as_str())
        .collect();
    assert_eq!(model_loadable, vec![SLOW_QUERY_SKILL, PII_SKILL]);
}

#[test]
fn skill_drafts_are_validated_and_names_are_unique_per_scope() {
    let harness = SkillsHarness::new();
    let invalid_names = instructions_fixture("invalidSkillNames");
    for name in invalid_names.as_array().expect("names list") {
        let rejected = harness.save(
            AssistantScope::Global,
            draft(name.as_str().unwrap_or_default(), SkillInvocationMode::Both),
        );
        assert!(rejected.is_err(), "{name} should be rejected");
    }
    let long_description = SkillDraft {
        description: "d".repeat(SKILL_DESCRIPTION_CHARACTER_LIMIT + 1),
        ..draft(PII_SKILL, SkillInvocationMode::Both)
    };
    let long_body = SkillDraft {
        body: "b".repeat(SKILL_BODY_CHARACTER_LIMIT + 1),
        ..draft(PII_SKILL, SkillInvocationMode::Both)
    };
    let blank_description = SkillDraft {
        description: String::new(),
        ..draft(PII_SKILL, SkillInvocationMode::Both)
    };
    for invalid in [long_description, long_body, blank_description] {
        assert!(harness.save(AssistantScope::Global, invalid).is_err());
    }

    let saved = harness
        .save(
            AssistantScope::Global,
            draft(PII_SKILL, SkillInvocationMode::Both),
        )
        .expect("first copy saved");
    let duplicate = harness.save(
        AssistantScope::Global,
        draft(PII_SKILL, SkillInvocationMode::Both),
    );
    let narrower = harness
        .save(
            AssistantScope::Group,
            draft(PII_SKILL, SkillInvocationMode::Both),
        )
        .expect("a narrower scope may reuse the name");
    assert_eq!(duplicate, Err(instructions_text("duplicateSkillError")));

    let edited = save_ai_skill_impl(
        &harness.state,
        &SaveSkillRequest {
            id: Some(saved.id),
            scope: AssistantScope::Global,
            owner_id: None,
            draft: SkillDraft {
                description: RENAMED_DESCRIPTION.to_string(),
                ..draft(PII_SKILL, SkillInvocationMode::User)
            },
        },
    )
    .expect("editing keeps its own name");
    assert_eq!(
        (edited.id, edited.description.as_str(), edited.invocation),
        (saved.id, RENAMED_DESCRIPTION, SkillInvocationMode::User)
    );

    delete_ai_skill_impl(&harness.state, saved.id).expect("skill deleted");
    assert_eq!(list_ai_skills_impl(&harness.state), Ok(vec![narrower]));
}
