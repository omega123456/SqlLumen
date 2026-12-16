use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::StartTurnRequest;
use sqllumen_lib::ai::harness::instructions::{
    LOAD_SKILL_TOOL, ResolvedSkill, ScopeLabel, TurnPreparation,
};
use sqllumen_lib::ai::harness::session::{ChatKey, ConnectedSessionInfo};
use sqllumen_lib::ai::provider::{ConversationItem, ReasoningLevel, Thinking, ToolDefinition};
use sqllumen_lib::ai::tools::CapabilityProvider;
use sqllumen_lib::ai::tools::skills::SkillProvider;
use sqllumen_lib::ai_instructions::storage::{self, SkillWrite};
use sqllumen_lib::ai_instructions::types::{
    AssistantScope, INSTRUCTIONS_CHARACTER_LIMIT, ScopeOwner, SkillDraft, SkillInvocationMode,
};
use sqllumen_lib::commands::ai::sessions::{SendTurnRequest, assistant_send_turn_impl};
use sqllumen_lib::db::settings::set_setting;
use sqllumen_lib::state::AppState;

use crate::ai_commands_integration::fixture as ipc_fixture;
use crate::common::ai_fixtures::{
    AssistantHarness, native_call, probe_round, settings_with_window, text_round, tool_round,
};
use crate::common::ai_instructions_fixtures::{
    SeededOwners, instructions_fixture, instructions_text, seed_owners,
};
use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until};
use crate::common::{test_app_state_with_db, test_db_fk_enabled};

const CHECK_NAMING: &str = "check-naming";
const CHECK_NAMING_DESCRIPTION: &str = "Check tables against our naming rules.";
const REVENUE: &str = "monthly-revenue";
const UNKNOWN_SKILL: &str = "missing-skill";
const REVENUE_DESCRIPTION: &str = "Build the monthly revenue report.";
const PII_SCAN: &str = "pii-scan";
const PII_SCAN_DESCRIPTION: &str = "Find columns that may hold personal data.";
const LARGE_BODY_CHARACTER: &str = "é";
const ANSWER: &str = "Done.";
const QUESTION: &str = "Which tables break the rules?";
const SKILL_CALL_ID: &str = "call-skill";
const USER_ONLY_CALL_ID: &str = "call-user-only";
const SESSION_CONNECTION_ID: &str = "session-commerce";
const SMALL_CONTEXT_WINDOW: usize = 4_096;
const LONG_QUESTION_CHARACTERS: usize = 4_000;
const QUESTION_PHRASE: &str = "where are late deliveries ";
const SKILL_FAILED_STATUS: &str = "failed";
const SKILL_COMPLETED_STATUS: &str = "completed";

struct SkillHarness {
    harness: AssistantHarness,
    state: Arc<AppState>,
    owners: SeededOwners,
}

impl SkillHarness {
    fn new() -> Self {
        let harness = AssistantHarness::new();
        let db = test_db_fk_enabled();
        let owners = seed_owners(&db);
        configure_model(&db);
        let state = Arc::new(AppState {
            assistant: Arc::clone(&harness.runtime),
            ..test_app_state_with_db(Arc::new(Mutex::new(db)))
        });
        let provider = Arc::new(SkillProvider::shared(&state));
        harness
            .runtime
            .register_provider(provider as Arc<dyn CapabilityProvider>);
        Self {
            harness,
            state,
            owners,
        }
    }

    fn open_chat(&self) -> ChatKey {
        let session = self.harness.runtime.open_session(ConnectedSessionInfo {
            connection_id: SESSION_CONNECTION_ID.to_string(),
            profile_id: self.owners.grouped_connection_id.clone(),
            label: SESSION_CONNECTION_ID.to_string(),
        });
        let chat = self
            .harness
            .runtime
            .create_chat(&session, None)
            .expect("chat is created");
        ChatKey { session, chat }
    }

    fn with_db<Output>(&self, write: impl FnOnce(&rusqlite::Connection) -> Output) -> Output {
        let connection = self.state.db.lock().expect("settings database");
        write(&connection)
    }

    fn save_skill(&self, owner: &ScopeOwner, draft: &SkillDraft) {
        self.with_db(|conn| {
            storage::insert_skill(conn, &SkillWrite { owner, draft }).expect("skill saved")
        });
    }

    fn save_instructions(&self, owner: &ScopeOwner, key: &str) {
        self.with_db(|conn| {
            storage::save_instructions(conn, owner, &instructions_text(key))
                .expect("instructions saved")
        });
    }

    fn seed_skills(&self) {
        let connection = self.owners.grouped_connection();
        self.save_skill(
            &connection,
            &draft(
                CHECK_NAMING,
                CHECK_NAMING_DESCRIPTION,
                SkillInvocationMode::Both,
            ),
        );
        self.save_skill(
            &connection,
            &draft(REVENUE, REVENUE_DESCRIPTION, SkillInvocationMode::User),
        );
        self.save_skill(
            &ScopeOwner::global(),
            &draft(PII_SCAN, PII_SCAN_DESCRIPTION, SkillInvocationMode::Model),
        );
    }

    async fn send(&self, key: &ChatKey, request: TurnText<'_>) -> Result<(), String> {
        assistant_send_turn_impl(
            &self.state,
            SendTurnRequest {
                session: key.session.clone(),
                chat: key.chat.clone(),
                question: request.question.to_string(),
                attachment: None,
                skill: request.skill.map(str::to_string),
            },
        )?;
        let idle = wait_until(BACKGROUND_WORK_DEADLINE, || self.is_idle(key)).await;
        assert!(idle, "turn finishes");
        Ok(())
    }

    fn is_idle(&self, key: &ChatKey) -> bool {
        let snapshot = self
            .harness
            .runtime
            .snapshot(&key.session)
            .expect("snapshot");
        snapshot.chats.iter().any(|chat| is_idle_chat(chat, key))
    }

    fn exchanges(&self, key: &ChatKey) -> Value {
        let snapshot = self
            .harness
            .runtime
            .snapshot(&key.session)
            .expect("snapshot");
        let transcript = serde_json::to_value(&snapshot.chats[0].transcript).expect("serializes");
        transcript["exchanges"].clone()
    }

    fn last_system_prompt(&self) -> String {
        let requests = self.harness.model.requests();
        let last = requests.last().expect("a model request");
        system_text(&last.conversation)
    }
}

fn is_idle_chat(chat: &sqllumen_lib::ai::harness::ChatSnapshot, key: &ChatKey) -> bool {
    let is_this_chat = chat.chat == key.chat;
    is_this_chat && chat.active_turn.is_none()
}

struct TurnText<'a> {
    question: &'a str,
    skill: Option<&'a str>,
}

fn configure_model(conn: &rusqlite::Connection) {
    for (key, value) in ipc_fixture("modelSettings")
        .as_object()
        .expect("model settings")
    {
        set_setting(conn, key, value.as_str().unwrap_or_default()).expect("setting saved");
    }
}

fn draft(name: &str, description: &str, invocation: SkillInvocationMode) -> SkillDraft {
    SkillDraft {
        name: name.to_string(),
        description: description.to_string(),
        argument_hint: String::new(),
        invocation,
        body: instructions_text("checkNamingBody"),
    }
}

fn system_text(conversation: &[ConversationItem]) -> String {
    match conversation.first() {
        Some(ConversationItem::System { text }) => text.clone(),
        _ => String::new(),
    }
}

fn definition_json(definition: &ToolDefinition) -> Value {
    json!({
        "name": definition.name,
        "description": definition.description,
        "parameters": definition.parameters,
    })
}

fn without_call_id(mut exchange: Value) -> Value {
    if let Some(skill) = exchange["skill"].as_object_mut() {
        skill.remove("callId");
    }
    json!({ "question": exchange["question"], "skill": exchange["skill"] })
}

fn expected_user_skill_conversation(call_id: &str) -> [ConversationItem; 3] {
    [
        ConversationItem::User {
            text: instructions_fixture("userSkillExchange")["question"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
        },
        ConversationItem::Assistant {
            text: None,
            tool_calls: vec![native_call(
                call_id,
                LOAD_SKILL_TOOL,
                json!({ "name": CHECK_NAMING }),
            )],
        },
        ConversationItem::ToolResult {
            call_id: call_id.to_string(),
            content: instructions_text("checkNamingBody"),
        },
    ]
}

fn seed_all_instructions(skills: &SkillHarness) {
    skills.save_instructions(&skills.owners.global(), "globalInstructions");
    skills.save_instructions(&skills.owners.group(), "groupInstructions");
    skills.save_instructions(
        &skills.owners.grouped_connection(),
        "connectionInstructions",
    );
}

#[tokio::test]
async fn a_user_run_skill_reaches_the_model_as_a_load_skill_pair_after_the_instructions() {
    let skills = SkillHarness::new();
    skills.seed_skills();
    seed_all_instructions(&skills);
    let key = skills.open_chat();
    skills
        .harness
        .model
        .push_all(vec![probe_round(), text_round(ANSWER)]);

    let model_only = TurnText {
        question: "",
        skill: Some(PII_SCAN),
    };
    let unknown = TurnText {
        question: "",
        skill: Some(UNKNOWN_SKILL),
    };
    assert!(skills.send(&key, model_only).await.is_err());
    assert!(skills.send(&key, unknown).await.is_err());
    let run = TurnText {
        question: "",
        skill: Some(CHECK_NAMING),
    };
    skills.send(&key, run).await.expect("skill runs");

    let exchange = skills.exchanges(&key)[0].clone();
    assert_eq!(
        without_call_id(exchange.clone()),
        instructions_fixture("userSkillExchange")
    );
    let call_id = exchange["skill"]["callId"].as_str().unwrap_or_default();
    let request = skills
        .harness
        .model
        .requests()
        .last()
        .cloned()
        .expect("request");
    let preview = instructions_fixture("commercePreview");
    let composed = preview["composed"].as_str().unwrap_or_default();
    assert!(system_text(&request.conversation).ends_with(composed));
    assert_eq!(
        request.conversation[1..4],
        expected_user_skill_conversation(call_id)
    );
    let load_skill = request
        .tools
        .iter()
        .find(|definition| definition.name == LOAD_SKILL_TOOL)
        .map(definition_json);
    assert_eq!(
        load_skill,
        Some(instructions_fixture("loadSkillDefinition"))
    );
}

#[tokio::test]
async fn the_assistant_loads_a_skill_whole_even_past_the_inline_limit() {
    let skills = SkillHarness::new();
    let large = SkillDraft {
        body: LARGE_BODY_CHARACTER.repeat(INSTRUCTIONS_CHARACTER_LIMIT),
        ..draft(
            CHECK_NAMING,
            CHECK_NAMING_DESCRIPTION,
            SkillInvocationMode::Both,
        )
    };
    skills.save_skill(&skills.owners.grouped_connection(), &large);
    skills.save_skill(
        &skills.owners.grouped_connection(),
        &draft(REVENUE, REVENUE_DESCRIPTION, SkillInvocationMode::User),
    );
    let key = skills.open_chat();
    skills.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![
            native_call(
                SKILL_CALL_ID,
                LOAD_SKILL_TOOL,
                json!({ "name": CHECK_NAMING }),
            ),
            native_call(
                USER_ONLY_CALL_ID,
                LOAD_SKILL_TOOL,
                json!({ "name": REVENUE }),
            ),
        ]),
        text_round(ANSWER),
    ]);

    let ask = TurnText {
        question: QUESTION,
        skill: None,
    };
    skills.send(&key, ask).await.expect("turn runs");

    let round = &skills.exchanges(&key)[0]["turns"][0];
    let calls = &round["calls"];
    let results = &round["results"];
    assert_eq!(
        (calls[0]["label"].clone(), calls[0]["target"].clone()),
        (json!("Commerce"), json!("connection"))
    );
    assert_eq!(results[0]["content"], json!(large.body));
    assert_eq!(results[0]["reference"], Value::Null);
    assert_eq!(results[0]["status"], json!(SKILL_COMPLETED_STATUS));
    assert_eq!(results[1]["status"], json!(SKILL_FAILED_STATUS));
}

#[tokio::test]
async fn changed_instructions_are_marked_on_the_next_message_only() {
    let skills = SkillHarness::new();
    let key = skills.open_chat();
    skills.harness.model.push_all(vec![
        probe_round(),
        text_round(ANSWER),
        text_round(ANSWER),
        text_round(ANSWER),
    ]);
    let ask = || TurnText {
        question: QUESTION,
        skill: None,
    };

    skills.send(&key, ask()).await.expect("first turn");
    skills.save_instructions(&skills.owners.group(), "groupInstructions");
    skills.send(&key, ask()).await.expect("second turn");
    let prompt_after_edit = skills.last_system_prompt();
    skills.send(&key, ask()).await.expect("third turn");

    let exchanges = skills.exchanges(&key);
    assert_eq!(exchanges[0]["instructionsUpdate"], Value::Null);
    assert_eq!(
        exchanges[1]["instructionsUpdate"],
        instructions_fixture("groupUpdate")
    );
    assert_eq!(exchanges[2]["instructionsUpdate"], Value::Null);
    assert!(prompt_after_edit.ends_with(&instructions_text("groupInstructions")));
}

fn long_question() -> String {
    QUESTION_PHRASE
        .chars()
        .cycle()
        .take(LONG_QUESTION_CHARACTERS)
        .collect()
}

fn long_turn(key: &ChatKey, skill: Option<ResolvedSkill>) -> StartTurnRequest {
    let mut model = settings_with_window(SMALL_CONTEXT_WINDOW);
    model.thinking = Thinking::from_level(ReasoningLevel::Medium, None);
    StartTurnRequest {
        key: key.clone(),
        question: long_question(),
        model,
        preparation: TurnPreparation {
            instructions: Default::default(),
            memory_index: None,
            skill,
        },
    }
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
    harness.model.push_all(vec![
        probe_round(),
        text_round(ANSWER),
        text_round(&crate::ai_harness_integration::fixture_text("validSummary")),
        text_round(ANSWER),
        text_round(ANSWER),
    ]);

    harness.ask_with(long_turn(&key, Some(skill))).await;
    harness.ask_with(long_turn(&key, None)).await;
    let after_compaction = harness.model.requests().last().cloned().expect("request");
    harness.ask(&key, QUESTION).await;
    let next_turn = harness.model.requests().last().cloned().expect("request");

    let pinned = instructions_text("pinnedSkillSection");
    assert!(system_text(&after_compaction.conversation).contains(&pinned));
    assert!(system_text(&next_turn.conversation).contains(&pinned));
}
