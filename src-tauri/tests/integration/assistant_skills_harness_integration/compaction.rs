use super::*;
use crate::common::ai_fixtures::ScriptedRound;
use sqllumen_lib::ai::harness::StartTurnRequest;
use sqllumen_lib::ai::harness::events::TurnOutcome;
use sqllumen_lib::ai::harness::instructions::{ResolvedSkill, ScopeLabel, TurnPreparation};
use sqllumen_lib::ai::provider::{ProviderError, ProviderErrorKind};

const FOLLOW_UP: &str = "How can I fix them?";
const PROVIDER_OVERFLOW_MESSAGE: &str = "maximum context length";
const SECTION_SEPARATOR: &str = "\n\n";

fn assert_pinned_skill(conversation: &[ConversationItem]) {
    let pinned = instructions_text("pinnedSkillSection");
    let heading = pinned.lines().next().expect("pinned skill heading");
    let prompt = system_text(conversation);
    let section = prompt
        .split(SECTION_SEPARATOR)
        .find(|section| section.lines().next() == Some(heading));
    assert_eq!(section, Some(pinned.as_str()));
    let body = instructions_text("checkNamingBody");
    assert!(!conversation.iter().any(|item| matches!(
        item,
        ConversationItem::ToolResult { content, .. } if content == &body
    )));
}

#[tokio::test]
async fn a_skill_dropped_by_compaction_stays_in_the_system_prompt() {
    let harness = AssistantHarness::new();
    let key = harness.open_chat();
    let skill = ResolvedSkill {
        name: CHECK_NAMING.to_string(),
        scope: ScopeLabel {
            scope: AssistantScope::Connection,
            owner_label: CHECK_NAMING_DESCRIPTION.to_string(),
        },
        body: instructions_text("checkNamingBody"),
    };
    let overflow = ProviderError::new(
        ProviderErrorKind::ContextExceeded,
        PROVIDER_OVERFLOW_MESSAGE,
    );
    let summary = crate::ai_harness_integration::fixture_text("validSummary");
    harness.model.push_all(vec![
        probe_round(),
        text_round(ANSWER),
        ScriptedRound::Fail(overflow),
        text_round(&summary),
        text_round(ANSWER),
        text_round(ANSWER),
    ]);

    let first = harness
        .ask_with(StartTurnRequest {
            key: key.clone(),
            question: QUESTION.to_string(),
            model: harness.settings(),
            round_limit: None,
            preparation: TurnPreparation {
                skill: Some(skill),
                ..TurnPreparation::default()
            },
        })
        .await;
    assert_eq!(first.outcome, TurnOutcome::Answered);
    let compacted = harness.ask(&key, FOLLOW_UP).await;
    assert_eq!(compacted.outcome, TurnOutcome::Answered);
    let snapshot = harness.runtime.snapshot(&key.session).expect("snapshot");
    assert_eq!(snapshot.chats[0].summary, Some(summary));
    let after_compaction = harness.model.requests().last().cloned().expect("retry");
    assert_pinned_skill(&after_compaction.conversation);

    let later = harness.ask(&key, QUESTION).await;
    assert_eq!(later.outcome, TurnOutcome::Answered);
    let next_turn = harness.model.requests().last().cloned().expect("request");
    assert_pinned_skill(&next_turn.conversation);
}
