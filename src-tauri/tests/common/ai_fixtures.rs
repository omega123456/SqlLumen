mod capabilities;
mod model;
mod runtime;

use std::sync::Arc;

use sqllumen_lib::ai::harness::AssistantRuntime;

pub use capabilities::{
    APPROVED_TEXT, FakeBehaviour, FakeCapabilityProvider, FakeTool, RecordedInvocation,
    approval_request, fake_definition,
};
pub use model::{
    ScriptedModel, ScriptedRound, cut_off_round, native_call, probe_round, reported_text_round,
    text_round, tool_round,
};
pub use runtime::{
    AssistantHarness, FakeClockSource, RecordingEventSink, TEST_CONNECTION_ID,
    TEST_CONNECTION_LABEL, TEST_CONTEXT_WINDOW, event_kinds, settings_with_window,
};

pub const TEST_MODEL: &str = "test-model";

pub fn app_assistant_runtime() -> Arc<AssistantRuntime> {
    runtime::silent_runtime()
}
