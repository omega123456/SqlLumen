mod activity;
mod mcp;
mod models;
mod sessions;

use std::sync::{Arc, LazyLock};

use serde_json::Value;
use sqllumen_lib::ai::harness::SessionSnapshot;
use sqllumen_lib::ai::harness::session::{ChatKey, ConnectedSessionId, ConnectedSessionInfo};
use sqllumen_lib::ai::tools::{CapabilityProvider, ProviderOrigin, ToolKind};
use sqllumen_lib::commands::ai::sessions::{
    CreateChatRequest, SendTurnRequest, assistant_create_chat_impl, assistant_session_snapshot_impl,
};
use sqllumen_lib::db::settings::set_setting;
use sqllumen_lib::state::AppState;

use crate::common::ai_fixtures::{
    AssistantHarness, FakeBehaviour, FakeCapabilityProvider, FakeTool, TEST_CONNECTION_ID,
};
use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until};

pub static IPC_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/ipc.json"))
        .expect("IPC fixture is valid JSON")
});

pub const READ_TOOL: &str = "read_rows";
pub const OTHER_CONNECTION_ID: &str = "conn-other";

pub fn fixture(key: &str) -> Value {
    IPC_FIXTURE[key].clone()
}

pub fn fixture_text(key: &str) -> String {
    IPC_FIXTURE[key].as_str().unwrap_or_default().to_string()
}

pub struct CommandHarness {
    pub harness: AssistantHarness,
    pub state: AppState,
    pub provider: Arc<FakeCapabilityProvider>,
}

impl CommandHarness {
    pub fn new() -> Self {
        let harness = AssistantHarness::new();
        let provider = FakeCapabilityProvider::new(
            ProviderOrigin::BuiltIn,
            vec![FakeTool::new(
                READ_TOOL,
                ToolKind::DatabaseRead,
                FakeBehaviour::RequestApproval,
            )],
        );
        harness
            .runtime
            .register_provider(Arc::clone(&provider) as Arc<dyn CapabilityProvider>);
        let state = AppState {
            assistant: Arc::clone(&harness.runtime),
            ..crate::common::test_app_state()
        };
        Self {
            harness,
            state,
            provider,
        }
    }

    pub fn configure_model(&self) {
        let connection = self.state.db.lock().expect("settings database");
        for (key, value) in fixture("modelSettings")
            .as_object()
            .expect("model settings")
        {
            set_setting(&connection, key, value.as_str().unwrap_or_default())
                .expect("setting saved");
        }
    }

    pub fn open_session(&self, connection_id: &str) -> ConnectedSessionId {
        self.harness.runtime.open_session(ConnectedSessionInfo {
            connection_id: connection_id.to_string(),
            profile_id: connection_id.to_string(),
            label: connection_id.to_string(),
        })
    }

    pub fn open_chat(&self) -> ChatKey {
        let session = self.open_session(TEST_CONNECTION_ID);
        let snapshot = assistant_create_chat_impl(
            &self.state,
            CreateChatRequest {
                session: session.clone(),
                title: None,
            },
        )
        .expect("chat is created");
        ChatKey {
            session,
            chat: snapshot.chats[0].chat.clone(),
        }
    }

    pub fn snapshot(&self) -> SessionSnapshot {
        assistant_session_snapshot_impl(&self.state, TEST_CONNECTION_ID).expect("session is open")
    }

    pub async fn wait_for_idle(&self, key: &ChatKey) -> bool {
        wait_until(BACKGROUND_WORK_DEADLINE, || {
            self.snapshot()
                .chats
                .iter()
                .any(|chat| chat.chat == key.chat && chat.active_turn.is_none())
        })
        .await
    }
}

pub fn send_request(key: &ChatKey, question: &str) -> SendTurnRequest {
    SendTurnRequest {
        session: key.session.clone(),
        chat: key.chat.clone(),
        question: question.to_string(),
        attachment: None,
        skill: None,
    }
}
