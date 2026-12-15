use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::{
    AccessOverrides, AccessSetting, ApprovalDecision, ApprovalDecisionInput, ApprovalDesk,
    ApprovalError, ApprovalOutcome, ApprovalWait, GrantCheck,
};
use sqllumen_lib::ai::harness::events::{EventPublisher, TurnOutcome};
use sqllumen_lib::ai::harness::session::{
    CallId, CallIdentity, ChatId, ChatKey, ConnectedSessionId, ExecutionPoolGeneration, TurnId,
};
use sqllumen_lib::ai::tools::ToolKind;
use std::sync::Arc;
use tokio_util::sync::CancellationToken;

use super::{
    READ_TOOL, ToolHarness, fixture, result_statuses, start, tool_harness, transcript, wait_for,
};
use crate::common::ai_fixtures::{
    APPROVED_TEXT, FakeBehaviour, FakeTool, RecordingEventSink, approval_request, event_kinds,
    native_call, probe_round, text_round, tool_round,
};

const QUESTION: &str = "How many deliveries failed?";
const ANSWER: &str = "150 deliveries failed.";
const WRONG_FINGERPRINT: &str = "not-the-reviewed-request";
const REPLACED_GENERATION: u64 = 9;
const ORIGINAL_GENERATION: u64 = 1;
const ONE_APPROVAL: usize = 1;

fn approval_harness() -> ToolHarness {
    tool_harness(vec![FakeTool::new(
        READ_TOOL,
        ToolKind::DatabaseRead,
        FakeBehaviour::RequestApproval,
    )])
}

fn reads_with_approval() -> AccessOverrides {
    AccessOverrides {
        allow_select: AccessSetting::On,
        require_approval: AccessSetting::On,
    }
}

fn read_call(id: &str) -> sqllumen_lib::ai::provider::NativeToolCall {
    native_call(
        id,
        READ_TOOL,
        json!({ "operation": "read", "table": "deliveries" }),
    )
}

fn decision(
    key: &ChatKey,
    harness: &ToolHarness,
    choice: ApprovalDecision,
) -> ApprovalDecisionInput {
    let pending = harness.harness.runtime.approvals().pending()[0].clone();
    ApprovalDecisionInput {
        approval_id: pending.approval_id,
        session: key.session.clone(),
        chat: key.chat.clone(),
        fingerprint: pending.fingerprint,
        decision: choice,
    }
}

fn assert_recorded_operation(committed: &Value) {
    let operation = &committed["exchanges"][0]["turns"][0]["results"][0]["operation"];
    assert_eq!(operation["details"]["target"], json!("shop.deliveries"));
    assert_eq!(
        operation["details"]["statement"],
        json!("SELECT `status` FROM `shop`.`deliveries` LIMIT 100")
    );
    assert_eq!(operation["terminal"], json!({ "terminal": "completed" }));
}

#[tokio::test]
async fn approval_is_bound_to_the_exact_request_and_used_once() {
    let tools = approval_harness();
    let key = tools.harness.open_chat();
    let other_chat = tools.harness.new_chat(&key.session);
    tools
        .harness
        .runtime
        .set_chat_access(&key, reads_with_approval())
        .expect("access");
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![read_call("call_read")]),
        text_round(ANSWER),
    ]);

    let started = start(&tools.harness, &key, QUESTION);
    wait_for(|| !tools.harness.runtime.approvals().pending().is_empty()).await;
    let pending_snapshot = tools
        .harness
        .runtime
        .snapshot(&key.session)
        .expect("snapshot");
    let approve = decision(&key, &tools, ApprovalDecision::Approve);
    let changed = ApprovalDecisionInput {
        fingerprint: WRONG_FINGERPRINT.to_string(),
        ..approve.clone()
    };
    let foreign = ApprovalDecisionInput {
        chat: other_chat.chat.clone(),
        ..approve.clone()
    };
    let changed_result = tools.harness.runtime.decide_approval(&changed);
    let foreign_result = tools.harness.runtime.decide_approval(&foreign);
    let approved = tools.harness.runtime.decide_approval(&approve);
    let replayed = tools.harness.runtime.decide_approval(&approve);
    let summary = started.completion.await.expect("turn completes");

    let observed = json!({
        "approvalChats": pending_snapshot.pending_approvals.iter().filter(|approval| approval.request.identity.chat == key.chat).count(),
        "operationStates": pending_snapshot.operations.iter().map(|operation| json!(operation.state)).collect::<Vec<_>>(),
        "activeTurn": pending_snapshot.chats.iter().any(|chat| chat.chat == key.chat && chat.active_turn.is_some()),
    });
    assert_eq!(observed, fixture("pendingSnapshot"));
    assert_eq!(changed_result, Err(ApprovalError::ChangedRequest));
    assert_eq!(foreign_result, Err(ApprovalError::WrongChat));
    assert_eq!(approved, Ok(()));
    assert_eq!(replayed, Err(ApprovalError::UnknownApproval));
    assert_eq!(summary.outcome, TurnOutcome::Answered);
    let committed = transcript(&tools.harness, &key);
    assert!(format!("{committed}").contains(APPROVED_TEXT));
    assert_recorded_operation(&committed);
    assert_eq!(
        json!(event_kinds(&tools.harness.events.events())),
        fixture("approvedReadEventKinds")
    );
}

#[tokio::test]
async fn rejected_reads_end_without_retry() {
    let tools = approval_harness();
    let key = tools.harness.open_chat();
    tools
        .harness
        .runtime
        .set_chat_access(&key, reads_with_approval())
        .expect("access");
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![read_call("call_first")]),
        tool_round(vec![read_call("call_again")]),
        text_round(ANSWER),
    ]);

    let started = start(&tools.harness, &key, QUESTION);
    wait_for(|| !tools.harness.runtime.approvals().pending().is_empty()).await;
    tools
        .harness
        .runtime
        .decide_approval(&decision(&key, &tools, ApprovalDecision::Reject))
        .expect("rejected");
    started.completion.await.expect("turn completes");

    let committed = transcript(&tools.harness, &key);
    assert_eq!(
        result_statuses(&committed),
        vec![json!("rejected"), json!("denied")]
    );
    let rejected_result = &committed["exchanges"][0]["turns"][0]["results"][0];
    assert_eq!(
        rejected_result["message"],
        json!("The user rejected the read")
    );
    assert_eq!(
        rejected_result["operation"]["terminal"],
        json!({ "terminal": "rejected" })
    );
    let denied_result = &committed["exchanges"][0]["turns"][1]["results"][0];
    assert!(
        denied_result["message"]
            .as_str()
            .is_some_and(|text| !text.is_empty())
    );
    assert_eq!(tools.provider.invoked_tools(), vec![READ_TOOL.to_string()]);
}

#[tokio::test]
async fn turning_reads_off_invalidates_the_pending_approval() {
    let tools = approval_harness();
    let key = tools.harness.open_chat();
    tools
        .harness
        .runtime
        .set_chat_access(&key, reads_with_approval())
        .expect("access");
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![read_call("call_read")]),
        text_round(ANSWER),
    ]);

    let started = start(&tools.harness, &key, QUESTION);
    wait_for(|| !tools.harness.runtime.approvals().pending().is_empty()).await;
    tools
        .harness
        .runtime
        .set_chat_access(&key, AccessOverrides::default())
        .expect("access");
    started.completion.await.expect("turn completes");

    assert_eq!(
        result_statuses(&transcript(&tools.harness, &key)),
        vec![json!("invalidated")]
    );
    assert_eq!(tools.harness.runtime.approvals().pending(), Vec::new());
}

#[tokio::test]
async fn deleting_the_chat_ends_its_work_and_approvals() {
    let tools = approval_harness();
    let key = tools.harness.open_chat();
    tools
        .harness
        .runtime
        .set_chat_access(&key, reads_with_approval())
        .expect("access");
    tools.harness.model.push_all(vec![
        probe_round(),
        tool_round(vec![read_call("call_read")]),
    ]);

    let started = start(&tools.harness, &key, QUESTION);
    wait_for(|| !tools.harness.runtime.approvals().pending().is_empty()).await;
    tools
        .harness
        .runtime
        .delete_chat(&key)
        .expect("chat deleted");
    let summary = started.completion.await.expect("turn completes");

    assert_eq!(summary.outcome, TurnOutcome::Stopped);
    assert_eq!(tools.harness.runtime.approvals().pending(), Vec::new());
    assert_eq!(tools.harness.runtime.list_operations(), Vec::new());
}

fn identity(generation: u64) -> CallIdentity {
    CallIdentity {
        session: ConnectedSessionId::from_text("session-grant"),
        connection_id: "conn-grant".to_string(),
        chat: ChatId::from_text("chat-grant"),
        turn: TurnId::from_text("turn-grant"),
        call: CallId::from_text("call-grant"),
        pool_generation: Some(ExecutionPoolGeneration(generation)),
    }
}

#[tokio::test]
async fn grants_are_single_use_and_bound_to_the_pool_generation() {
    let desk = ApprovalDesk::new(EventPublisher::new(Arc::new(RecordingEventSink::default())));
    let request = approval_request(&identity(ORIGINAL_GENERATION));
    let fingerprint = request.fingerprint();
    let cancellation = CancellationToken::new();
    let waiting = desk.request(ApprovalWait {
        request,
        cancellation: &cancellation,
    });
    let approve = async {
        tokio::task::yield_now().await;
        let pending = desk.pending()[0].clone();
        desk.decide(&ApprovalDecisionInput {
            approval_id: pending.approval_id,
            session: ConnectedSessionId::from_text("session-grant"),
            chat: ChatId::from_text("chat-grant"),
            fingerprint: pending.fingerprint,
            decision: ApprovalDecision::Approve,
        })
    };
    let (outcome, decided) = tokio::join!(waiting, approve);
    let ApprovalOutcome::Approved(grant) = outcome else {
        panic!("approval expected");
    };
    let original = identity(ORIGINAL_GENERATION);
    let replaced = identity(REPLACED_GENERATION);

    let stale = grant.consume(&GrantCheck {
        fingerprint: &fingerprint,
        identity: &replaced,
        pool_generation: replaced.pool_generation,
    });
    let first = grant.consume(&GrantCheck {
        fingerprint: &fingerprint,
        identity: &original,
        pool_generation: original.pool_generation,
    });
    let second = grant.consume(&GrantCheck {
        fingerprint: &fingerprint,
        identity: &original,
        pool_generation: original.pool_generation,
    });

    assert_eq!(decided, Ok(()));
    assert_eq!(
        (stale, first, second),
        (
            Err(ApprovalError::MismatchedGrant),
            Ok(()),
            Err(ApprovalError::AlreadyUsed)
        )
    );
}

#[tokio::test]
async fn cancelled_waits_and_closed_sessions_resolve_pending_approvals() {
    let desk = ApprovalDesk::new(EventPublisher::new(Arc::new(RecordingEventSink::default())));
    let cancellation = CancellationToken::new();
    cancellation.cancel();
    let cancelled = desk
        .request(ApprovalWait {
            request: approval_request(&identity(ORIGINAL_GENERATION)),
            cancellation: &cancellation,
        })
        .await;
    let live = CancellationToken::new();
    let waiting = desk.request(ApprovalWait {
        request: approval_request(&identity(ORIGINAL_GENERATION)),
        cancellation: &live,
    });
    let close = async {
        tokio::task::yield_now().await;
        desk.invalidate_session(&ConnectedSessionId::from_text("session-grant"), "closed")
    };
    let (invalidated, closed_count) = tokio::join!(waiting, close);

    assert!(matches!(cancelled, ApprovalOutcome::Cancelled));
    assert!(matches!(invalidated, ApprovalOutcome::Invalidated { reason } if reason == "closed"));
    assert_eq!(closed_count, ONE_APPROVAL);
}
