use sqllumen_lib::ai::harness::access::{AccessDefaults, AccessOverrides, AccessSetting};
use sqllumen_lib::ai::provider::{ReasoningLevel, Thinking};
use sqllumen_lib::commands::ai::sessions::{
    ChatAccessRequest, ChatReasoningRequest, TurnAttachment, assistant_access_defaults_impl,
    assistant_delete_chat_impl, assistant_send_turn_impl, assistant_session_snapshot_impl,
    assistant_set_access_defaults_impl, assistant_set_chat_access_impl,
    assistant_set_chat_reasoning_impl, assistant_stop_turn_impl, load_access_defaults,
    load_model_settings, load_round_limit, restore_access_defaults,
};
use sqllumen_lib::db::settings::{get_setting, set_setting};

use super::{CommandHarness, fixture, fixture_text, send_request};
use crate::common::ai_fixtures::{TEST_CONNECTION_ID, probe_round, text_round};

const AI_ENABLED_SETTING: &str = "ai.enabled";
const STEPS_PER_ANSWER_SETTING: &str = "ai.assistant.stepsPerAnswer";
const ALLOW_SELECT_SETTING: &str = "ai.assistant.allowSelect";
const REQUIRE_APPROVAL_SETTING: &str = "ai.assistant.requireApproval";
const ATTACHED_TAB_ID: &str = "tab-query-1";

fn to_json(value: impl serde::Serialize) -> serde_json::Value {
    serde_json::to_value(value).expect("value serializes")
}

#[test]
fn snapshot_is_absent_until_the_connection_opens_a_session() {
    let commands = CommandHarness::new();
    assert!(assistant_session_snapshot_impl(&commands.state, TEST_CONNECTION_ID).is_none());

    let session = commands.open_session(TEST_CONNECTION_ID);
    let snapshot = commands.snapshot();

    assert_eq!(snapshot.session, session);
    assert_eq!(to_json(&snapshot.info), fixture("sessionInfo"));
    assert!(snapshot.chats.is_empty());
}

#[test]
fn send_turn_reports_setup_failures_before_starting_a_turn() {
    let commands = CommandHarness::new();
    let key = commands.open_chat();

    let disabled = assistant_send_turn_impl(&commands.state, send_request(&key, "Why?"));
    {
        let connection = commands.state.db.lock().expect("settings database");
        set_setting(&connection, AI_ENABLED_SETTING, "true").expect("setting saved");
    }
    let missing_model = assistant_send_turn_impl(&commands.state, send_request(&key, "Why?"));

    assert_eq!(disabled.err(), Some(fixture_text("disabledError")));
    assert_eq!(missing_model.err(), Some(fixture_text("missingModelError")));
    assert_eq!(commands.snapshot().chats[0].active_turn, None);
}

#[test]
fn model_settings_come_from_the_saved_ai_settings() {
    let commands = CommandHarness::new();
    commands.configure_model();

    let connection = commands.state.db.lock().expect("settings database");

    assert_eq!(
        load_model_settings(&connection),
        Ok(commands.harness.settings())
    );

    set_setting(&connection, "ai.reasoningLevel", "high").expect("level saved");
    set_setting(&connection, "ai.reasoningBudgetTokens", "12000").expect("budget saved");
    let custom = load_model_settings(&connection).expect("custom settings load");
    assert_eq!(
        custom.thinking,
        Thinking {
            level: ReasoningLevel::High,
            budget_tokens: 12_000,
        }
    );
    assert_eq!(custom.reasoning_budget_override, Some(12_000));

    set_setting(&connection, "ai.reasoningBudgetTokens", "500").expect("low budget saved");
    assert!(load_model_settings(&connection).is_err());

    set_setting(&connection, "ai.reasoningBudgetTokens", "200000").expect("high budget saved");
    assert!(load_model_settings(&connection).is_err());

    set_setting(&connection, "ai.reasoningBudgetTokens", "abc").expect("bad budget saved");
    assert!(load_model_settings(&connection).is_err());
}

#[derive(serde::Deserialize)]
struct StepLimitCase {
    saved: String,
    loaded: Option<usize>,
}

#[test]
fn saved_step_limit_is_parsed_clamped_or_ignored() {
    let commands = CommandHarness::new();
    let connection = commands.state.db.lock().expect("settings database");
    let cases: Vec<StepLimitCase> =
        serde_json::from_value(fixture("stepLimits")).expect("step limit cases");
    assert_eq!(load_round_limit(&connection), None);
    for case in cases {
        set_setting(&connection, STEPS_PER_ANSWER_SETTING, &case.saved).expect("limit saved");
        assert_eq!(load_round_limit(&connection), case.loaded);
    }
}

#[tokio::test]
async fn a_new_chat_is_schema_only_and_titles_itself_from_the_first_question() {
    let commands = CommandHarness::new();
    commands.configure_model();
    commands
        .harness
        .model
        .push_all(vec![probe_round(), text_round(&fixture_text("answer"))]);
    let key = commands.open_chat();
    assert_eq!(
        to_json(commands.snapshot().chats[0].access),
        fixture("newChatAccess")
    );

    let mut request = send_request(&key, &fixture_text("question"));
    request.attachment = Some(TurnAttachment {
        tab_id: ATTACHED_TAB_ID.to_string(),
        sql: fixture_text("attachedSql"),
    });
    let sent = assistant_send_turn_impl(&commands.state, request).expect("turn starts");

    assert_eq!(sent.snapshot.chats[0].title, fixture_text("expectedTitle"));
    assert_eq!(sent.snapshot.chats[0].active_turn, Some(sent.turn));
    assert!(commands.wait_for_idle(&key).await);
    let chat = commands.snapshot().chats.remove(0);
    assert_eq!(to_json(&chat.attachment), fixture("expectedAttachment"));
    assert_eq!(to_json(&chat.transcript), fixture("answeredTranscript"));
}

#[tokio::test]
async fn chat_access_overrides_stay_within_one_chat() {
    let commands = CommandHarness::new();
    let first = commands.open_chat();
    let second_snapshot = super::assistant_create_chat_impl(
        &commands.state,
        super::CreateChatRequest {
            session: first.session.clone(),
            title: None,
        },
    )
    .expect("second chat");

    let changed = assistant_set_chat_access_impl(
        &commands.state,
        ChatAccessRequest {
            session: first.session.clone(),
            chat: first.chat.clone(),
            overrides: AccessOverrides {
                allow_select: AccessSetting::On,
                require_approval: AccessSetting::Inherit,
            },
        },
    )
    .expect("access changes");

    assert_eq!(to_json(changed), fixture("selectOnAccess"));
    let untouched = commands
        .snapshot()
        .chats
        .into_iter()
        .find(|chat| chat.chat == second_snapshot.chats[1].chat)
        .expect("second chat remains");
    assert_eq!(to_json(untouched.access), fixture("newChatAccess"));
}

#[tokio::test]
async fn chat_reasoning_override_stays_within_one_chat_and_routes_into_turn() {
    let commands = CommandHarness::new();
    commands.configure_model();
    {
        let connection = commands.state.db.lock().expect("settings database");
        set_setting(&connection, "ai.reasoningBudgetTokens", "10000").expect("budget saved");
    }
    commands
        .harness
        .model
        .push_all(vec![probe_round(), text_round(&fixture_text("answer"))]);
    let first = commands.open_chat();
    let second_snapshot = super::assistant_create_chat_impl(
        &commands.state,
        super::CreateChatRequest {
            session: first.session.clone(),
            title: None,
        },
    )
    .expect("second chat");

    let changed = assistant_set_chat_reasoning_impl(
        &commands.state,
        ChatReasoningRequest {
            session: first.session.clone(),
            chat: first.chat.clone(),
            reasoning: Some(ReasoningLevel::High),
        },
    )
    .expect("reasoning changes");

    assert_eq!(changed, Some(ReasoningLevel::High));
    let chats = commands.snapshot().chats;
    assert_eq!(chats[0].reasoning, Some(ReasoningLevel::High));
    assert_eq!(
        chats
            .iter()
            .find(|chat| chat.chat == second_snapshot.chats[1].chat)
            .expect("second chat remains")
            .reasoning,
        None
    );

    assistant_send_turn_impl(
        &commands.state,
        send_request(&first, &fixture_text("question")),
    )
    .expect("turn starts");
    assert!(commands.wait_for_idle(&first).await);
    let created = commands
        .harness
        .factory
        .created_with
        .lock()
        .expect("factory lock");
    assert_eq!(
        created[0].thinking,
        Thinking {
            level: ReasoningLevel::High,
            budget_tokens: 10_000,
        }
    );
}

#[test]
fn access_defaults_are_saved_and_restored_on_startup() {
    let commands = CommandHarness::new();
    let relaxed = AccessDefaults {
        allow_select: true,
        require_approval: false,
    };

    let saved = assistant_set_access_defaults_impl(&commands.state, relaxed).expect("saved");
    let restarted = CommandHarness::new();
    restore_access_defaults(&restarted.harness.runtime, &commands.state.db);

    let connection = commands.state.db.lock().expect("settings database");
    assert_eq!(saved, relaxed);
    assert_eq!(assistant_access_defaults_impl(&commands.state), relaxed);
    assert_eq!(restarted.harness.runtime.access_board().defaults(), relaxed);
    assert_eq!(load_access_defaults(&connection), relaxed);
    assert_eq!(
        get_setting(&connection, ALLOW_SELECT_SETTING).expect("read"),
        Some("true".to_string())
    );
    assert_eq!(
        get_setting(&connection, REQUIRE_APPROVAL_SETTING).expect("read"),
        Some("false".to_string())
    );
}

#[test]
fn deleting_a_chat_forgets_it_and_rejects_stale_identities() {
    let commands = CommandHarness::new();
    let key = commands.open_chat();
    assert_eq!(assistant_stop_turn_impl(&commands.state, &key), Ok(false));

    let after_delete = assistant_delete_chat_impl(&commands.state, &key).expect("deleted");

    assert!(after_delete.chats.is_empty());
    assert_eq!(
        assistant_delete_chat_impl(&commands.state, &key).err(),
        Some(fixture_text("unknownChatError"))
    );
    assert_eq!(
        assistant_stop_turn_impl(&commands.state, &key).err(),
        Some(fixture_text("unknownChatError"))
    );
}
