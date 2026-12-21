mod access;
mod approvals;
mod compaction;
mod environment;
mod evidence;
#[cfg(not(coverage))]
mod grouped_reads;
mod records;
mod runtime;
mod sessions;
mod tools;
mod turns;

use sqllumen_lib::ai::harness::instructions::TurnPreparation;
use std::sync::{Arc, LazyLock};

use serde_json::Value;
use sqllumen_lib::ai::harness::session::ChatKey;
use sqllumen_lib::ai::harness::{StartTurnRequest, StartedTurn};
use sqllumen_lib::ai::tools::{CapabilityProvider, ProviderOrigin, ToolKind};

use crate::common::ai_fixtures::{
    AssistantHarness, FakeBehaviour, FakeCapabilityProvider, FakeTool,
};
use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until};

pub static HARNESS_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/harness.json"))
        .expect("harness fixture is valid JSON")
});

pub const SEARCH_TOOL: &str = "schema_search";
pub const READ_TOOL: &str = "read_rows";
pub const SLOW_TOOL: &str = "slow_lookup";
pub const BIG_TOOL: &str = "fetch_document";

pub fn fixture(key: &str) -> Value {
    HARNESS_FIXTURE[key].clone()
}

pub fn fixture_text(key: &str) -> String {
    HARNESS_FIXTURE[key]
        .as_str()
        .unwrap_or_default()
        .to_string()
}

pub struct ToolHarness {
    pub harness: AssistantHarness,
    pub provider: Arc<FakeCapabilityProvider>,
}

pub fn tool_harness(tools: Vec<FakeTool>) -> ToolHarness {
    let harness = AssistantHarness::new();
    let provider = FakeCapabilityProvider::new(ProviderOrigin::BuiltIn, tools);
    harness
        .runtime
        .register_provider(Arc::clone(&provider) as Arc<dyn CapabilityProvider>);
    ToolHarness { harness, provider }
}

pub fn search_tool(reply: &str) -> FakeTool {
    FakeTool::new(
        SEARCH_TOOL,
        ToolKind::SchemaSearch,
        FakeBehaviour::Text(reply.to_string()),
    )
}

pub fn start(harness: &AssistantHarness, key: &ChatKey, question: &str) -> StartedTurn {
    harness
        .runtime
        .start_turn(StartTurnRequest {
            key: key.clone(),
            question: question.to_string(),
            model: harness.settings(),
            preparation: TurnPreparation::default(),
            round_limit: None,
        })
        .expect("turn starts")
}

pub async fn wait_for(condition: impl FnMut() -> bool) {
    assert!(
        wait_until(BACKGROUND_WORK_DEADLINE, condition).await,
        "condition was not reached"
    );
}

pub fn transcript(harness: &AssistantHarness, key: &ChatKey) -> Value {
    let snapshot = harness
        .runtime
        .snapshot(&key.session)
        .expect("session snapshot");
    let chat = snapshot
        .chats
        .into_iter()
        .find(|chat| chat.chat == key.chat)
        .expect("chat snapshot");
    serde_json::to_value(chat.transcript).expect("transcript serializes")
}

pub fn result_statuses(transcript: &Value) -> Vec<Value> {
    transcript["exchanges"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|exchange| exchange["turns"].as_array().cloned().unwrap_or_default())
        .flat_map(|turn| turn["results"].as_array().cloned().unwrap_or_default())
        .map(|result| result["status"].clone())
        .collect()
}
