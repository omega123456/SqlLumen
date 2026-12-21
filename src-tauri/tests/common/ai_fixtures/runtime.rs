use sqllumen_lib::ai::harness::instructions::TurnPreparation;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use futures::future::BoxFuture;
use jiff::{SignedDuration, Timestamp};
use sqllumen_lib::ai::harness::budget::HarnessLimits;
use sqllumen_lib::ai::harness::environment::{ClockRequest, ClockSource, DatabaseClock};
use sqllumen_lib::ai::harness::events::{AssistantEvent, EventSink, SilentEventSink};
use sqllumen_lib::ai::harness::session::{
    ChatKey, Clock, ConnectedSessionId, ConnectedSessionInfo, ExecutionPoolGeneration,
    PoolGenerationSource,
};
use sqllumen_lib::ai::harness::{
    AssistantRuntime, AssistantRuntimeParts, StartTurnRequest, TurnSummary,
};
use sqllumen_lib::ai::provider::{ModelSettings, Thinking};
use tempfile::TempDir;

use super::TEST_MODEL;
use super::model::{ScriptedModel, ScriptedModelFactory};

pub const TEST_CONNECTION_ID: &str = "conn-assistant";
pub const TEST_PROFILE_ID: &str = "profile-assistant";
pub const TEST_CONNECTION_LABEL: &str = "Commerce";
pub const TEST_ENDPOINT: &str = "http://127.0.0.1:9/v1";
pub const TEST_CONTEXT_WINDOW: usize = 65_536;
const TEST_TEMPERATURE: f64 = 0.0;
const CLOCK_START_SECONDS: i64 = 1_765_000_000;
const FIRST_GENERATION: u64 = 1;

#[derive(Default)]
pub struct RecordingEventSink {
    events: Mutex<Vec<AssistantEvent>>,
}

impl RecordingEventSink {
    pub fn events(&self) -> Vec<AssistantEvent> {
        self.events.lock().expect("event lock").clone()
    }
}

impl EventSink for RecordingEventSink {
    fn deliver(&self, event: &AssistantEvent) {
        self.events.lock().expect("event lock").push(event.clone());
    }
}

pub fn event_kinds(events: &[AssistantEvent]) -> Vec<String> {
    events
        .iter()
        .map(|event| {
            let payload = serde_json::to_value(&event.payload).expect("payload serializes");
            payload["kind"].as_str().unwrap_or_default().to_string()
        })
        .collect()
}

pub struct ManualClock {
    now: Mutex<Timestamp>,
}

impl Default for ManualClock {
    fn default() -> Self {
        Self {
            now: Mutex::new(Timestamp::from_second(CLOCK_START_SECONDS).expect("valid start")),
        }
    }
}

impl ManualClock {
    pub fn advance(&self, duration: SignedDuration) {
        let mut now = self.now.lock().expect("clock lock");
        *now = now.checked_add(duration).expect("clock advances");
    }
}

impl Clock for ManualClock {
    fn now(&self) -> Timestamp {
        *self.now.lock().expect("clock lock")
    }
}

pub struct ManualPoolGenerations {
    generation: AtomicU64,
}

impl Default for ManualPoolGenerations {
    fn default() -> Self {
        Self {
            generation: AtomicU64::new(FIRST_GENERATION),
        }
    }
}

impl ManualPoolGenerations {
    pub fn replace_pool(&self) -> ExecutionPoolGeneration {
        ExecutionPoolGeneration(self.generation.fetch_add(1, Ordering::SeqCst) + 1)
    }
}

impl PoolGenerationSource for ManualPoolGenerations {
    fn current_generation(&self, _connection_id: &str) -> Option<ExecutionPoolGeneration> {
        Some(ExecutionPoolGeneration(
            self.generation.load(Ordering::SeqCst),
        ))
    }
}

pub fn silent_runtime() -> Arc<AssistantRuntime> {
    let model = Arc::new(ScriptedModel::default());
    AssistantRuntime::new(AssistantRuntimeParts {
        events: Arc::new(SilentEventSink),
        models: Arc::new(ScriptedModelFactory::new(model)),
        clock: Arc::new(ManualClock::default()),
        pool_generations: Arc::new(ManualPoolGenerations::default()),
        results_base: crate::common::unique_temp_dir("sqllumen-assistant-state"),
        limits: HarnessLimits::default(),
    })
}

#[derive(Default)]
pub struct FakeClockSource {
    replies: Mutex<std::collections::VecDeque<Option<DatabaseClock>>>,
    requests: Mutex<Vec<(String, Option<ExecutionPoolGeneration>)>>,
}

impl FakeClockSource {
    pub fn reply(&self, clock: Option<DatabaseClock>) {
        self.replies.lock().expect("clock replies").push_back(clock);
    }

    pub fn requests(&self) -> Vec<(String, Option<ExecutionPoolGeneration>)> {
        self.requests.lock().expect("clock requests").clone()
    }
}

impl ClockSource for FakeClockSource {
    fn capture(&self, request: ClockRequest) -> BoxFuture<'static, Option<DatabaseClock>> {
        self.requests
            .lock()
            .expect("clock requests")
            .push((request.connection_id, request.pool_generation));
        let reply = self
            .replies
            .lock()
            .expect("clock replies")
            .pop_front()
            .flatten();
        Box::pin(async move { reply })
    }
}

pub struct AssistantHarness {
    pub runtime: Arc<AssistantRuntime>,
    pub events: Arc<RecordingEventSink>,
    pub model: Arc<ScriptedModel>,
    pub factory: Arc<ScriptedModelFactory>,
    pub clock: Arc<ManualClock>,
    pub generations: Arc<ManualPoolGenerations>,
    pub results_base: TempDir,
}

impl AssistantHarness {
    pub fn new() -> Self {
        Self::with_limits(HarnessLimits::default())
    }

    pub fn with_limits(limits: HarnessLimits) -> Self {
        Self::with_generation_source(limits, None)
    }

    #[cfg(not(coverage))]
    pub fn with_registry(registry: &sqllumen_lib::mysql::registry::ConnectionRegistry) -> Self {
        Self::with_generation_source(HarnessLimits::default(), Some(Arc::new(registry.clone())))
    }

    fn with_generation_source(
        limits: HarnessLimits,
        pool_generations: Option<Arc<dyn PoolGenerationSource>>,
    ) -> Self {
        let events = Arc::new(RecordingEventSink::default());
        let model = Arc::new(ScriptedModel::default());
        let factory = Arc::new(ScriptedModelFactory::new(Arc::clone(&model)));
        let clock = Arc::new(ManualClock::default());
        let generations = Arc::new(ManualPoolGenerations::default());
        let results_base = tempfile::tempdir().expect("temporary result base");
        let runtime = AssistantRuntime::new(AssistantRuntimeParts {
            events: Arc::clone(&events) as Arc<dyn EventSink>,
            models: Arc::clone(&factory)
                as Arc<dyn sqllumen_lib::ai::provider::ModelProviderFactory>,
            clock: Arc::clone(&clock) as Arc<dyn Clock>,
            pool_generations: pool_generations.unwrap_or_else(|| generations.clone()),
            results_base: results_base.path().to_path_buf(),
            limits,
        });
        Self {
            runtime,
            events,
            model,
            factory,
            clock,
            generations,
            results_base,
        }
    }

    pub fn results_base(&self) -> &Path {
        self.results_base.path()
    }

    pub fn open_session(&self) -> ConnectedSessionId {
        self.runtime.open_session(ConnectedSessionInfo {
            connection_id: TEST_CONNECTION_ID.to_string(),
            profile_id: TEST_PROFILE_ID.to_string(),
            label: TEST_CONNECTION_LABEL.to_string(),
        })
    }

    pub fn new_chat(&self, session: &ConnectedSessionId) -> ChatKey {
        let chat = self
            .runtime
            .create_chat(session, None)
            .expect("chat is created");
        ChatKey {
            session: session.clone(),
            chat,
        }
    }

    pub fn open_chat(&self) -> ChatKey {
        let session = self.open_session();
        self.new_chat(&session)
    }

    pub fn settings(&self) -> ModelSettings {
        settings_with_window(TEST_CONTEXT_WINDOW)
    }

    pub async fn ask(&self, key: &ChatKey, question: &str) -> TurnSummary {
        self.ask_with(StartTurnRequest {
            key: key.clone(),
            question: question.to_string(),
            model: self.settings(),
            preparation: TurnPreparation::default(),
            round_limit: None,
        })
        .await
    }

    pub async fn ask_with(&self, request: StartTurnRequest) -> TurnSummary {
        let started = self.runtime.start_turn(request).expect("turn starts");
        started.completion.await.expect("turn task completes")
    }
}

pub fn settings_with_window(context_window_tokens: usize) -> ModelSettings {
    ModelSettings {
        endpoint: TEST_ENDPOINT.to_string(),
        model: TEST_MODEL.to_string(),
        thinking: Thinking::OFF,
        reasoning_budget_override: None,
        temperature: TEST_TEMPERATURE,
        context_window_tokens,
    }
}
