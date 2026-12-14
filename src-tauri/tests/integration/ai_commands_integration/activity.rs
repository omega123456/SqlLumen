use serde_json::json;
use sqllumen_lib::ai::harness::ActivitySnapshot;
use sqllumen_lib::ai::harness::access::{
    AccessOverrides, AccessSetting, ApprovalDecision, ApprovalDecisionInput,
};
use sqllumen_lib::ai::harness::session::ChatKey;
use sqllumen_lib::commands::ai::activity::{
    assistant_activity_impl, assistant_stop_operation_impl,
};
use sqllumen_lib::commands::ai::sessions::{
    ChatAccessRequest, assistant_decide_approval_impl, assistant_send_turn_impl,
    assistant_set_chat_access_impl,
};

use super::{CommandHarness, OTHER_CONNECTION_ID, READ_TOOL, fixture, fixture_text, send_request};
use crate::common::ai_fixtures::{native_call, probe_round, text_round, tool_round};
use crate::common::polling::{BACKGROUND_WORK_DEADLINE, wait_until};

const READ_CALL_ID: &str = "call-read";
const UNKNOWN_OPERATION: &str = "operation-missing";
const CHANGED_FINGERPRINT: &str = "changed";

fn to_json(value: impl serde::Serialize) -> serde_json::Value {
    serde_json::to_value(value).expect("value serializes")
}

fn allow_reads(commands: &CommandHarness, key: &ChatKey) {
    assistant_set_chat_access_impl(
        &commands.state,
        ChatAccessRequest {
            session: key.session.clone(),
            chat: key.chat.clone(),
            overrides: AccessOverrides {
                allow_select: AccessSetting::On,
                require_approval: AccessSetting::Inherit,
            },
        },
    )
    .expect("reads allowed");
}

async fn start_read(commands: &CommandHarness) -> (ChatKey, ActivitySnapshot) {
    commands.configure_model();
    commands.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![native_call(READ_CALL_ID, READ_TOOL, json!({}))]),
        text_round(&fixture_text("answer")),
    ]);
    let key = commands.open_chat();
    allow_reads(commands, &key);
    assistant_send_turn_impl(
        &commands.state,
        send_request(&key, &fixture_text("question")),
    )
    .expect("turn starts");
    let pending = wait_until(BACKGROUND_WORK_DEADLINE, || {
        !assistant_activity_impl(&commands.state)
            .pending_approvals
            .is_empty()
    })
    .await;
    assert!(pending, "the read waits for approval");
    (key, assistant_activity_impl(&commands.state))
}

fn decision(
    key: &ChatKey,
    activity: &ActivitySnapshot,
    choice: ApprovalDecision,
) -> ApprovalDecisionInput {
    let approval = &activity.pending_approvals[0];
    ApprovalDecisionInput {
        approval_id: approval.approval_id.clone(),
        session: key.session.clone(),
        chat: key.chat.clone(),
        fingerprint: approval.fingerprint.clone(),
        decision: choice,
    }
}

fn last_tool_status(commands: &CommandHarness) -> serde_json::Value {
    let transcript = to_json(&commands.snapshot().chats[0].transcript);
    transcript["exchanges"][0]["turns"][0]["results"][0]["status"].clone()
}

#[tokio::test]
async fn approving_once_runs_the_reviewed_read_and_clears_activity() {
    let commands = CommandHarness::new();
    let (key, activity) = start_read(&commands).await;
    assert_eq!(to_json(&activity.sessions[0].info), fixture("sessionInfo"));
    assert_eq!(
        activity.sessions[0].chats[0].title,
        fixture_text("expectedTitle")
    );
    assert_eq!(
        to_json(&activity.operations[0].state),
        fixture("awaitingApprovalState")
    );

    let mut changed = decision(&key, &activity, ApprovalDecision::Approve);
    changed.fingerprint = CHANGED_FINGERPRINT.to_string();
    assert_eq!(
        assistant_decide_approval_impl(&commands.state, &changed).err(),
        Some(fixture_text("changedRequestError"))
    );
    let approve = decision(&key, &activity, ApprovalDecision::Approve);
    assert_eq!(
        assistant_decide_approval_impl(&commands.state, &approve),
        Ok(())
    );
    assert_eq!(
        assistant_decide_approval_impl(&commands.state, &approve).err(),
        Some(fixture_text("noLongerPendingError"))
    );

    assert!(commands.wait_for_idle(&key).await);
    let settled = assistant_activity_impl(&commands.state);
    assert!(settled.pending_approvals.is_empty());
    assert!(settled.operations.is_empty());
    assert_eq!(
        commands.provider.invoked_tools(),
        vec![READ_TOOL.to_string()]
    );
    assert_eq!(last_tool_status(&commands), json!("completed"));
}

#[tokio::test]
async fn rejecting_an_approval_reports_a_rejected_read() {
    let commands = CommandHarness::new();
    let (key, activity) = start_read(&commands).await;

    let reject = decision(&key, &activity, ApprovalDecision::Reject);
    assert_eq!(
        assistant_decide_approval_impl(&commands.state, &reject),
        Ok(())
    );

    assert!(commands.wait_for_idle(&key).await);
    assert_eq!(last_tool_status(&commands), json!("rejected"));
}

#[tokio::test]
async fn stopping_an_operation_marks_it_stopping_until_its_owner_settles() {
    let commands = CommandHarness::new();
    let (key, activity) = start_read(&commands).await;
    let operation = activity.operations[0].operation_id.clone();

    assert!(!assistant_stop_operation_impl(
        &commands.state,
        UNKNOWN_OPERATION
    ));
    assert!(assistant_stop_operation_impl(
        &commands.state,
        operation.as_str()
    ));

    let stopping = assistant_activity_impl(&commands.state);
    assert_eq!(
        to_json(&stopping.operations[0].state),
        fixture("stoppingState")
    );
    let reject = decision(&key, &stopping, ApprovalDecision::Reject);
    assert_eq!(
        assistant_decide_approval_impl(&commands.state, &reject),
        Ok(())
    );
    assert!(commands.wait_for_idle(&key).await);
}

#[test]
fn activity_lists_every_connection_sorted_by_label() {
    let commands = CommandHarness::new();
    commands.open_session(OTHER_CONNECTION_ID);
    commands.open_chat();

    let labels: Vec<String> = assistant_activity_impl(&commands.state)
        .sessions
        .into_iter()
        .map(|session| session.info.label)
        .collect();

    assert_eq!(to_json(labels), fixture("sortedLabels"));
}
