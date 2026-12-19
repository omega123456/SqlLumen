use super::*;
use serde::Deserialize;
use sqllumen_lib::ai::tool_results::Completeness;
use sqllumen_lib::ai::tools::ToolOutcome;

const INVALID_INPUTS: &str = include_str!("../../fixtures/assistant/memory-errors.json");
const SESSION_ENDED: &str = "The assistant session has ended.";
const CANCELLED: &str = "Memory operation cancelled.";
const NO_SPACE: &str = "Not enough space for a memory entry.";
const SUMMARY: &str = "Booking currency";
const CURRENCY: &str = "€";
const CONTENT_CHARACTERS: usize = 600;
const INLINE_PREFIX_CHARACTERS: usize = 341;
const SMALL_BUDGET: usize = 180;

#[derive(Deserialize)]
struct InvalidInput {
    tool: String,
    arguments: Value,
    error: String,
}

#[test]
fn malformed_arguments_are_rejected_before_dispatch() {
    let fixture = ToolFixture::new();
    let permissions = fixture
        .state
        .assistant
        .access_board()
        .permissions(&fixture.chat)
        .unwrap();
    let scope = AvailabilityScope {
        session: &fixture.session,
        chat: &fixture.chat,
        permissions: &permissions.effective,
    };
    let cases: Vec<InvalidInput> = serde_json::from_str(INVALID_INPUTS).unwrap();
    for case in cases {
        let result = fixture.provider.validate(&ValidationRequest {
            tool: &case.tool,
            arguments: &case.arguments,
            scope: &scope,
        });
        assert_eq!(result, Err(case.error), "{}: {}", case.tool, case.arguments);
    }
}

#[tokio::test]
async fn pending_deletes_stop_on_cancellation_session_close_or_state_drop() {
    let fixture = ToolFixture::new();
    let provider = fixture.provider.clone();
    let memory = fixture.seed_scoped_memories();
    let pending = || fixture.invocation(DELETE_MEMORY_TOOL, json!({"id": memory.global_id}));
    let cancelled = pending();
    let closed = pending();
    let dropped = pending();
    let recall = || MemoryRecallRequest {
        session: fixture.session.clone(),
        question: SUMMARY.to_string(),
        exclude_ids: Vec::new(),
    };
    let after_drop = recall();
    cancelled.cancellation.cancel();
    assert_eq!(
        provider.execute(cancelled).await,
        ToolOutcome::ended(ToolStatus::Cancelled, CANCELLED)
    );
    fixture.state.assistant.close_session(&fixture.session);
    let invalidated = ToolOutcome::ended(ToolStatus::Invalidated, SESSION_ENDED);
    assert_eq!(provider.execute(closed).await, invalidated);
    assert!(provider.recall(recall()).await.is_empty());
    drop(fixture);
    assert_eq!(provider.execute(dropped).await, invalidated);
    assert!(provider.recall(after_drop).await.is_empty());
}

#[tokio::test]
async fn editing_only_the_type_preserves_the_body_and_stale_writes_fail() {
    let fixture = ToolFixture::new();
    let saved = fixture
        .run_json(
            SAVE_MEMORY_TOOL,
            json!({
                "type": "domain", "summary": SUMMARY, "content": CURRENCY
            }),
        )
        .await;
    let id = saved["id"].as_i64().unwrap();
    let edit = || fixture.invocation(EDIT_MEMORY_TOOL, json!({"id": id, "type": "schema"}));
    let delete = || fixture.invocation(DELETE_MEMORY_TOOL, json!({"id": id}));
    let edited = fixture.provider.execute(edit()).await;
    assert_eq!(edited.status, ToolStatus::Completed);
    let stored = storage::get_memory(&fixture.state.db.lock().unwrap(), id)
        .unwrap()
        .unwrap();
    assert_eq!(stored.memory_type, MemoryType::Schema);
    assert_eq!(stored.summary, SUMMARY);
    assert_eq!(stored.content, CURRENCY);
    assert_eq!(
        fixture.provider.execute(delete()).await.status,
        ToolStatus::Completed
    );
    let missing = ToolOutcome::ended(ToolStatus::Failed, format!("Memory #{id} not found."));
    assert_eq!(fixture.provider.execute(edit()).await, missing);
    assert_eq!(fixture.provider.execute(delete()).await, missing);
}

#[tokio::test]
async fn read_preserves_whole_characters_and_reports_insufficient_space() {
    let fixture = ToolFixture::new();
    let saved = fixture
        .run_json(
            SAVE_MEMORY_TOOL,
            json!({
                "type": "domain", "summary": SUMMARY, "content": CURRENCY.repeat(CONTENT_CHARACTERS)
            }),
        )
        .await;
    let id = saved["id"].as_i64().unwrap();
    let read = |budget| {
        let mut request = fixture.invocation(READ_MEMORY_TOOL, json!({"ids": [id, id]}));
        request.budget.max_result_bytes = budget;
        fixture.provider.execute(request)
    };
    let outcome = read(INLINE_LIMIT_BYTES).await;
    assert_eq!(outcome.evidence, vec![format!("memory:{id}")]);
    let ToolPayload::Text(result) = outcome.payload else {
        panic!("expected a text result")
    };
    assert_eq!(result.completeness, Completeness::Incomplete);
    let rows: Vec<Value> = serde_json::from_str(&result.text).unwrap();
    assert_eq!(
        rows[0]["content"],
        CURRENCY.repeat(INLINE_PREFIX_CHARACTERS)
    );
    assert_eq!(rows[0]["shortened"], true);
    let limited = read(SMALL_BUDGET).await;
    let ToolPayload::Text(result) = limited.payload else {
        panic!("expected a shorter result")
    };
    assert_eq!(result.completeness, Completeness::Incomplete);
    assert!(result.text.len() <= SMALL_BUDGET);
    let failed = ToolOutcome::ended(ToolStatus::Failed, NO_SPACE);
    assert_eq!(read(1).await, failed);
    assert_eq!(read(CURRENCY.len()).await, failed);
}
