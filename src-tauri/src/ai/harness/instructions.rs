use serde::Serialize;

use crate::assistant_scope::AssistantScope;

pub const LOAD_SKILL_TOOL: &str = "load_skill";
const USER_SKILL_QUESTION_PREFIX: &str = "Use the /";
const USER_SKILL_QUESTION_SUFFIX: &str = " skill.";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScopeLabel {
    pub scope: AssistantScope,
    pub owner_label: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScopeFingerprint {
    pub label: ScopeLabel,
    pub digest: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct InstructionsFingerprint {
    pub scopes: Vec<ScopeFingerprint>,
}

impl InstructionsFingerprint {
    fn digest_of(&self, scope: AssistantScope) -> Option<&str> {
        self.scopes
            .iter()
            .find(|candidate| candidate.label.scope == scope)
            .and_then(|candidate| candidate.digest.as_deref())
    }

    fn lists(&self, scope: AssistantScope) -> bool {
        self.scopes
            .iter()
            .any(|candidate| candidate.label.scope == scope)
    }

    fn differs_from(&self, earlier: &InstructionsFingerprint, scope: &ScopeFingerprint) -> bool {
        let earlier_digest = earlier.digest_of(scope.label.scope);
        scope.digest.as_deref() != earlier_digest
    }

    fn dropped_with_content(&self, earlier: &ScopeFingerprint) -> bool {
        let had_content = earlier.digest.is_some();
        had_content && !self.lists(earlier.label.scope)
    }

    pub fn changes_since(&self, previous: &InstructionsFingerprint) -> Vec<ScopeLabel> {
        let changed = self
            .scopes
            .iter()
            .filter(|current| self.differs_from(previous, current));
        let dropped = previous
            .scopes
            .iter()
            .filter(|earlier| self.dropped_with_content(earlier));
        changed
            .chain(dropped)
            .map(|scope| scope.label.clone())
            .collect()
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct InstructionSet {
    pub composed: Option<String>,
    pub fingerprint: InstructionsFingerprint,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionsUpdate {
    pub scopes: Vec<ScopeLabel>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResolvedSkill {
    pub name: String,
    pub scope: ScopeLabel,
    pub body: String,
}

impl ResolvedSkill {
    pub fn default_question(&self) -> String {
        user_skill_question(&self.name)
    }
}

pub fn user_skill_question(name: &str) -> String {
    format!("{USER_SKILL_QUESTION_PREFIX}{name}{USER_SKILL_QUESTION_SUFFIX}")
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TurnPreparation {
    pub instructions: InstructionSet,
    pub memory_index: Option<String>,
    pub skill: Option<ResolvedSkill>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillInvocation {
    pub call_id: String,
    pub name: String,
    pub scope: ScopeLabel,
    pub content: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PinnedSkill {
    pub name: String,
    pub body: String,
}
