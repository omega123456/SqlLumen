use crate::common::{self, mock_mysql_server::*, mock_session::*, polling::*};
use serde_json::Value;
use sqllumen_lib::ai::{
    harness::{access::*, events::*, session::*},
    tool_results::ChatResults,
    tools::{database::DatabaseProvider, *},
};
use sqllumen_lib::mysql::{
    connection_options::mysql_opts,
    pool::{BackgroundPool, PoolSettings},
};
use sqllumen_lib::state::AppState;
use std::sync::Arc;
use tokio_util::sync::CancellationToken;

#[cfg(not(coverage))]
mod approval;
#[cfg(not(coverage))]
mod cancellation;
#[cfg(not(coverage))]
mod clock;
mod coordination;
#[cfg(not(coverage))]
mod execution;
#[cfg(not(coverage))]
mod extension;
#[cfg(not(coverage))]
mod live_reads;
mod policy;
#[cfg(not(coverage))]
mod read_limits;
#[cfg(not(coverage))]
mod schema;
mod verification;

const CONNECTION: &str = common::DEFAULT_CONNECTION_ID;
const READ: &str = "read_data";
const POLICY: &str = include_str!("../fixtures/assistant/policy.json");
const EXECUTION: &str = include_str!("../fixtures/assistant/execution.json");
const READ_EXTENSION: &str = include_str!("../fixtures/assistant/read-extension.json");
const SCHEMA: &str = include_str!("../fixtures/assistant/schema.json");
fn data(source: &str) -> Value {
    serde_json::from_str(source).unwrap()
}
fn request() -> Value {
    data(POLICY)["read"].clone()
}
#[cfg(not(coverage))]
fn application_text(server: &MockMySqlServer) -> Vec<String> {
    let driver = data(EXECUTION)["driver"].clone();
    server
        .text_queries()
        .into_iter()
        .filter(|query| driver != *query)
        .collect()
}
fn fixture_text(source: &str, key: &str) -> &'static str {
    data(source)[key].as_str().unwrap().to_owned().leak()
}

struct WatchedRead {
    task: tokio::task::JoinHandle<ToolOutcome>,
    events: ToolEventPublisher,
}

struct FinishedRead {
    outcome: ToolOutcome,
    operation: OperationRecord,
}

impl WatchedRead {
    async fn finish(self) -> FinishedRead {
        let outcome = self.task.await.unwrap();
        let operation = self
            .events
            .take_recorded_operation()
            .expect("recorded operation");
        FinishedRead { outcome, operation }
    }
}

struct Harness {
    state: Arc<AppState>,
    provider: DatabaseProvider,
    session: ConnectedSessionId,
    chat: ChatId,
    operations: Arc<OperationBoard>,
}
fn access_setting(enabled: bool) -> AccessSetting {
    if enabled {
        return AccessSetting::On;
    }
    AccessSetting::Off
}

impl Harness {
    fn new(pool: BackgroundPool) -> Self {
        Self::with_session(pool, MockSession::new(CONNECTION))
    }
    fn reporting_version(server_version: &str) -> Self {
        let session = MockSession {
            server_version,
            ..MockSession::new(CONNECTION)
        };
        Self::with_session(unreachable_pool(), session)
    }
    fn with_session(pool: BackgroundPool, session: MockSession<'_>) -> Self {
        let state = Arc::new(common::test_app_state());
        register_session_pool(&state, session, pool);
        common::map_session(&state, CONNECTION, CONNECTION);
        state.registry.bind_assistant(&state.assistant);
        let provider = DatabaseProvider::shared(&state);
        let session = state.assistant.open_session(ConnectedSessionInfo {
            connection_id: CONNECTION.into(),
            profile_id: CONNECTION.into(),
            label: CONNECTION.into(),
        });
        let chat = state.assistant.create_chat(&session, None).unwrap();
        Self {
            state,
            provider,
            session,
            chat,
            operations: Arc::default(),
        }
    }
    fn mock(server: &MockMySqlServer) -> Self {
        const POOL_SIZE: usize = 10;
        let opts = mysql_opts(&mock_connection_input(server.port)).unwrap();
        Self::new(BackgroundPool::connect_lazily(
            opts,
            PoolSettings {
                max_connections: POOL_SIZE,
                connect_timeout: BACKGROUND_WORK_DEADLINE,
            },
        ))
    }
    fn permissions(&self, allow_select: bool, require_approval: bool) {
        self.state.assistant.set_access_defaults(AccessDefaults {
            allow_select,
            require_approval,
        });
        let overrides = AccessOverrides {
            allow_select: access_setting(allow_select),
            require_approval: access_setting(require_approval),
        };
        self.override_access(&self.chat, overrides);
    }
    fn override_access(&self, chat: &ChatId, overrides: AccessOverrides) {
        let key = ChatKey {
            session: self.session.clone(),
            chat: chat.clone(),
        };
        self.state
            .assistant
            .set_chat_access(&key, overrides)
            .unwrap();
    }
    fn call(&self, tool: &str, arguments: Value) -> ToolInvocation {
        let mut call = self.read(&self.chat, arguments.clone());
        let scope = AvailabilityScope {
            session: &self.session,
            chat: &self.chat,
            permissions: &call.permissions.effective,
        };
        call.tool = tool.into();
        call.kind = self
            .provider
            .tools(&scope)
            .into_iter()
            .find(|spec| spec.definition.name == tool)
            .unwrap()
            .kind;
        call.input = self
            .provider
            .validate(&ValidationRequest {
                tool,
                arguments: &arguments,
                scope: &scope,
            })
            .unwrap();
        call
    }
    fn read(&self, chat: &ChatId, arguments: Value) -> ToolInvocation {
        let runtime = &self.state.assistant;
        let identity = CallIdentity {
            session: self.session.clone(),
            connection_id: CONNECTION.into(),
            chat: chat.clone(),
            turn: TurnId::generate(),
            call: CallId::generate(),
            pool_generation: self.state.registry.current_generation(CONNECTION),
        };
        let events = ToolEventPublisher::new(ToolEventParts {
            publisher: runtime.events().clone(),
            operations: self.operations.clone(),
            identity: identity.clone(),
            environment: None,
        });
        let access = AccessWatch::new(runtime.access_board().clone(), chat.clone());
        let permissions = access.current().unwrap();
        let scope = AvailabilityScope {
            session: &self.session,
            chat,
            permissions: &permissions.effective,
        };
        let input = self
            .provider
            .validate(&ValidationRequest {
                tool: READ,
                arguments: &arguments,
                scope: &scope,
            })
            .unwrap_or_else(|_| ValidatedInput::new(arguments));
        ToolInvocation {
            identity,
            tool: READ.into(),
            kind: ToolKind::DatabaseRead,
            input,
            permissions,
            access,
            cancellation: CancellationToken::new(),
            budget: RemainingBudget {
                max_result_bytes: usize::MAX,
            },
            events,
            results: ChatResults::unavailable(),
            approvals: runtime.approvals().clone(),
        }
    }
    fn start(&self, chat: &ChatId) -> tokio::task::JoinHandle<ToolOutcome> {
        tokio::spawn(self.provider.execute(self.read(chat, request())))
    }
    fn start_watched(&self) -> WatchedRead {
        self.watch_read(request())
    }
    fn watch_read(&self, arguments: Value) -> WatchedRead {
        let invocation = self.read(&self.chat, arguments);
        let events = invocation.events.clone();
        WatchedRead {
            task: tokio::spawn(self.provider.execute(invocation)),
            events,
        }
    }
    async fn pending(&self) -> ApprovalSnapshot {
        let desk = self.state.assistant.approvals();
        assert!(wait_until(BACKGROUND_WORK_DEADLINE, || !desk.pending().is_empty()).await);
        desk.pending().pop().unwrap()
    }
    fn decision(
        &self,
        snapshot: &ApprovalSnapshot,
        decision: ApprovalDecision,
    ) -> ApprovalDecisionInput {
        ApprovalDecisionInput {
            approval_id: snapshot.approval_id.clone(),
            session: self.session.clone(),
            chat: self.chat.clone(),
            fingerprint: snapshot.fingerprint.clone(),
            decision,
        }
    }
}

#[cfg(not(coverage))]
fn mock_rows(source: &str, key: &str) -> MockQueryStep {
    let fixture = data(source);
    let rows = fixture[key]["rows"].as_array().unwrap();
    let columns = rows[0]
        .as_array()
        .unwrap()
        .iter()
        .map(|value| match value.is_number() {
            true => integer_column(key.to_owned().leak()),
            false => text_column(key.to_owned().leak()),
        })
        .collect();
    let cells = rows
        .iter()
        .map(|row| row.as_array().unwrap().iter().map(mock_cell).collect())
        .collect();
    MockQueryStep::with_rows(
        fixture[key]["sql"].as_str().unwrap().to_owned().leak(),
        columns,
        cells,
    )
}
#[cfg(not(coverage))]
fn mock_cell(value: &Value) -> MockCell {
    match value {
        Value::Null => MockCell::Null,
        Value::Number(number) => MockCell::I64(number.as_i64().unwrap()),
        _ => MockCell::Bytes(value.as_str().unwrap().to_owned().leak().as_bytes()),
    }
}
#[cfg(not(coverage))]
pub(super) fn script() -> MockScript {
    MockScript {
        steps: vec![
            mock_rows(SCHEMA, "metadata"),
            mock_rows(EXECUTION, "session"),
        ],
        ..Default::default()
    }
}
#[cfg(not(coverage))]
fn output(result: ToolOutcome) -> Value {
    assert_eq!(result.status, ToolStatus::Completed, "{result:?}");
    let ToolPayload::Text(text) = result.payload else {
        panic!("expected text")
    };
    serde_json::from_str(&text.text).unwrap()
}
