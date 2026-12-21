use crate::ai_database_integration::script;
use crate::common::{
    ai_fixtures::{
        AssistantHarness, TEST_CONNECTION_ID, TEST_CONNECTION_LABEL, native_call, probe_round,
        text_round, tool_round,
    },
    mock_mysql_server::{MockCell, MockMySqlServer, MockQueryStep},
    mock_session::{integer_column, mock_pool, register_mock_pool},
    test_app_state,
};
use serde_json::Value;
use sqllumen_lib::ai::{
    harness::{
        access::AccessDefaults,
        events::{AssistantEventPayload, TurnOutcome},
        session::ConnectedSessionInfo,
    },
    provider::{ConversationItem, RoundRequest},
    tool_results::{ResultReference, RetainedForm},
    tools::database::DatabaseProvider,
};
use sqllumen_lib::state::AppState;
use std::sync::Arc;

const READ: &str = "read_data";
const FIXTURE: &str = include_str!("../../fixtures/assistant/grouped-reads.json");
const REFERENCE_PLACEHOLDER: &str = "{reference}";

#[tokio::test]
async fn model_sees_group_repairs_and_missing_key_warnings_for_inline_and_stored_reads() {
    let fixture: Value = serde_json::from_str(FIXTURE).unwrap();
    let cases = fixture["cases"].as_array().unwrap();
    let mut script = script();
    script
        .steps
        .extend(cases.iter().filter_map(|case| mock_step(case, &fixture)));
    let server = MockMySqlServer::start_with(script).await;
    let state = test_app_state();
    let harness = AssistantHarness::with_registry(&state.registry);
    let _database_state = wire_database(&harness, state, server.port);
    let session = harness.runtime.open_session(ConnectedSessionInfo {
        connection_id: TEST_CONNECTION_ID.into(),
        profile_id: TEST_CONNECTION_ID.into(),
        label: TEST_CONNECTION_LABEL.into(),
    });
    let chat = harness.new_chat(&session);
    script_model(&harness, cases, fixture["answer"].as_str().unwrap());

    let summary = harness
        .ask(&chat, fixture["question"].as_str().unwrap())
        .await;

    assert_eq!(summary.outcome, TurnOutcome::Answered);
    let reference = stored_reference(&harness);
    let requests = harness.model.requests();
    let answer_request = requests.last().unwrap();
    assert_read_definition(answer_request, &fixture);
    let actual: Vec<_> = answer_request
        .conversation
        .iter()
        .filter(|item| matches!(item, ConversationItem::ToolResult { .. }))
        .cloned()
        .collect();
    let expected: Vec<_> = cases
        .iter()
        .map(|case| ConversationItem::ToolResult {
            call_id: case["id"].as_str().unwrap().into(),
            content: case["message"]
                .as_str()
                .unwrap()
                .replace(REFERENCE_PLACEHOLDER, reference.as_str()),
        })
        .collect();
    assert_eq!(actual, expected);
}

fn wire_database(harness: &AssistantHarness, state: AppState, port: u16) -> Arc<AppState> {
    let state = Arc::new(AppState {
        assistant: Arc::clone(&harness.runtime),
        ..state
    });
    register_mock_pool(&state, TEST_CONNECTION_ID, mock_pool(port));
    harness
        .runtime
        .register_provider(Arc::new(DatabaseProvider::shared(&state)));
    harness.runtime.set_access_defaults(AccessDefaults {
        allow_select: true,
        require_approval: false,
    });
    state
}

fn script_model(harness: &AssistantHarness, cases: &[Value], answer: &str) {
    harness.model.push(probe_round());
    for case in cases {
        let call = native_call(
            case["id"].as_str().unwrap(),
            READ,
            case["arguments"].clone(),
        );
        harness.model.push(tool_round(vec![call]));
    }
    harness.model.push(text_round(answer));
}

fn stored_reference(harness: &AssistantHarness) -> ResultReference {
    harness
        .events
        .events()
        .into_iter()
        .find_map(|event| {
            let AssistantEventPayload::ToolCallFinished(finished) = event.payload else {
                return None;
            };
            let result = finished
                .result
                .filter(|result| result.form == RetainedForm::Stored)?;
            result.reference
        })
        .expect("large grouped result was stored")
}

fn assert_read_definition(request: &RoundRequest, fixture: &Value) {
    let definition = request.tools.iter().find(|tool| tool.name == READ).unwrap();
    assert_eq!(
        definition.description.lines().next(),
        fixture["description"].as_str()
    );
    assert_eq!(
        definition.parameters["properties"]["limit"]["maximum"],
        fixture["maximum"]
    );
}

fn mock_step(case: &Value, fixture: &Value) -> Option<MockQueryStep> {
    let sql = case["sql"].as_str()?.to_owned().leak();
    let rows = fixture_rows(case, fixture);
    let columns = rows
        .first()?
        .iter()
        .map(|_| integer_column("value"))
        .collect();
    Some(MockQueryStep::with_rows(sql, columns, rows))
}

fn fixture_rows(case: &Value, fixture: &Value) -> Vec<Vec<MockCell>> {
    if let Some(rows) = case["rows"].as_array() {
        return rows.iter().map(mock_group_row).collect();
    }
    let limit = serde_json::from_value(case["arguments"]["limit"].clone()).unwrap();
    let count = fixture["count"].as_i64().unwrap();
    vec![vec![MockCell::I64(count)]; limit]
}

fn mock_group_row(row: &Value) -> Vec<MockCell> {
    row.as_array()
        .unwrap()
        .iter()
        .map(|cell| MockCell::I64(cell.as_i64().unwrap()))
        .collect()
}
