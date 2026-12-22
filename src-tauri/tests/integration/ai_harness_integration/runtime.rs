use std::sync::Arc;

use serde_json::json;
use sqllumen_lib::ai::harness::access::{AccessDefaults, AccessOverrides, AccessSetting};
use sqllumen_lib::ai::harness::budget::HarnessLimits;
use sqllumen_lib::ai::harness::events::{OperationState, SilentEventSink};
use sqllumen_lib::ai::harness::prompt::render_tool_message;
use sqllumen_lib::ai::harness::session::{
    Clock, NoPoolGenerations, PoolGenerationSource, SystemClock,
};
use sqllumen_lib::ai::harness::{AssistantRuntime, AssistantRuntimeParts};
use sqllumen_lib::ai::provider::HttpModelProviderFactory;
use sqllumen_lib::ai::tool_results::{
    CleanupReport, Completeness, ResultSource, RetainedForm, Retention, StoreText,
};
use sqllumen_lib::ai::tools::{ToolKind, ToolStatus};

use super::{READ_TOOL, start, tool_harness, wait_for};
use crate::common::ai_fixtures::{
    AssistantHarness, FakeBehaviour, FakeTool, TEST_CONNECTION_ID, native_call, probe_round,
    text_round, tool_round,
};

const QUESTION: &str = "How many deliveries failed?";
const ANSWER: &str = "None.";
const LARGE_TEXT_BYTES: usize = 9_000;

#[test]
fn storage_initialisation_reports_cleanup_and_unsafe_roots_disable_large_results() {
    let harness = AssistantHarness::new();
    let blocked_base = tempfile::tempdir().expect("base");
    std::fs::write(blocked_base.path().join("sqllumen"), "not a directory").expect("blocker");
    let blocked = AssistantRuntime::new(AssistantRuntimeParts {
        events: Arc::new(SilentEventSink),
        models: Arc::new(HttpModelProviderFactory::new().expect("factory")),
        clock: Arc::new(SystemClock),
        pool_generations: Arc::new(NoPoolGenerations),
        results_base: blocked_base.path().to_path_buf(),
        limits: HarnessLimits::default(),
    });

    let ready = harness.runtime.initialize_storage();
    let refused = blocked.initialize_storage();
    let session = blocked.open_session(sqllumen_lib::ai::harness::session::ConnectedSessionInfo {
        connection_id: TEST_CONNECTION_ID.to_string(),
        profile_id: "profile".to_string(),
        label: "Blocked".to_string(),
    });
    blocked
        .create_chat(&session, None)
        .expect("chat without storage");

    assert_eq!(ready, Ok(CleanupReport::default()));
    assert!(refused.is_err());
    assert_eq!(
        NoPoolGenerations.current_generation(TEST_CONNECTION_ID),
        None
    );
    assert!(SystemClock.now() > jiff::Timestamp::UNIX_EPOCH);
    let unavailable =
        sqllumen_lib::ai::tool_results::ChatResults::unavailable().store_text(StoreText {
            source: ResultSource::tool(READ_TOOL),
            text: &"x".repeat(LARGE_TEXT_BYTES),
            completeness: Completeness::Complete,
            retention: Retention::StoreWhenLarge,
        });
    assert_eq!(unavailable.form, RetainedForm::Unavailable);
    let message = render_tool_message(ToolStatus::Completed, None, Some(&unavailable));
    assert_eq!(message, super::fixture("unavailableResultMessage"));
}

#[tokio::test]
async fn turning_reads_off_invalidates_pending_reads_and_operations_can_be_stopped() {
    let tools = tool_harness(vec![FakeTool::new(
        READ_TOOL,
        ToolKind::DatabaseRead,
        FakeBehaviour::RequestApproval,
    )]);
    tools.harness.runtime.set_access_defaults(AccessDefaults {
        allow_select: true,
        require_approval: true,
    });
    let key = tools.harness.open_chat();
    let request = json!({ "operation": "read", "table": "deliveries" });
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![native_call("call_read", READ_TOOL, request)]),
        text_round(ANSWER),
    ]);

    let started = start(&tools.harness, &key, QUESTION);
    wait_for(|| !tools.harness.runtime.list_operations().is_empty()).await;
    let operation = tools.harness.runtime.list_operations()[0]
        .operation_id
        .clone();
    let stopped = tools.harness.runtime.stop_operation(&operation);
    let stopping = tools.harness.runtime.list_operations()[0].state.clone();
    let reads_off = AccessOverrides {
        allow_select: AccessSetting::Off,
        require_approval: AccessSetting::Inherit,
    };
    tools
        .harness
        .runtime
        .set_chat_access(&key, reads_off)
        .expect("reads turned off");
    started.completion.await.expect("turn completes");

    assert!(stopped);
    assert_eq!(stopping, OperationState::Stopping);
    assert!(!tools.harness.runtime.stop_operation(&operation));
    assert_eq!(
        super::result_statuses(&super::transcript(&tools.harness, &key)),
        vec![json!("invalidated")]
    );
    let reads_on = AccessOverrides {
        allow_select: AccessSetting::On,
        require_approval: AccessSetting::Inherit,
    };
    assert_eq!(
        tools
            .harness
            .runtime
            .set_chat_access(&key, reads_on)
            .map(|access| access.effective.allow_select),
        Ok(true)
    );
}
