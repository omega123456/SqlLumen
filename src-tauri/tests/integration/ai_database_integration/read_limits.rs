use super::*;
use serde_json::json;
use sqllumen_lib::ai::tool_results::{Completeness, KIB};

const FIXTURE: &str = include_str!("../../fixtures/assistant/read-limits.json");
const EXACT_BYTES: usize = 64 * KIB;

async fn execute_read(step: MockQueryStep, arguments: Value) -> ToolOutcome {
    let mut script = script();
    script.steps.push(step);
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    harness.permissions(true, false);
    harness
        .provider
        .execute(harness.call(READ, arguments))
        .await
}

fn read_text(outcome: &ToolOutcome) -> &ToolText {
    assert_eq!(outcome.status, ToolStatus::Completed, "{outcome:?}");
    let ToolPayload::Text(text) = &outcome.payload else {
        panic!("{outcome:?}");
    };
    text
}

#[tokio::test]
async fn one_thousand_rows_fit_and_the_next_row_is_only_a_probe() {
    let fixture = data(FIXTURE);
    let first_id = fixture["firstId"].as_i64().unwrap();
    let limit = fixture["limit"].as_i64().unwrap();
    let probe_id = first_id + limit;
    let label = fixture_text(FIXTURE, "idColumn");
    let mut arguments = request();
    arguments["limit"] = fixture["limit"].clone();

    for more_rows in [false, true] {
        let returned = first_id..probe_id + i64::from(more_rows);
        let step = MockQueryStep::with_rows(
            fixture_text(FIXTURE, "plainSql"),
            vec![integer_column(label)],
            returned.map(|id| vec![MockCell::I64(id)]).collect(),
        );
        let outcome = execute_read(step, arguments.clone()).await;
        let text = read_text(&outcome);
        let mut expected = fixture["plainOutput"].clone();
        expected["rows"] = (first_id..probe_id).map(|id| json!({label: id})).collect();
        expected["moreRows"] = more_rows.into();
        let completeness = match more_rows {
            true => Completeness::Incomplete,
            false => Completeness::Complete,
        };
        assert_eq!(text.completeness, completeness);
        assert_eq!(serde_json::from_str::<Value>(&text.text).unwrap(), expected);
        assert_eq!(
            outcome.row_count,
            Some(RowCount {
                returned: expected["rows"].as_array().unwrap().len(),
                more: more_rows,
            })
        );
    }
}

fn escaped_tail(boundary: &Value, overflow: bool) -> String {
    let tail_width = serde_json::from_value(boundary["tailWidth"].clone()).unwrap();
    let mut tail = boundary["tailUnit"].as_str().unwrap().repeat(tail_width);
    let padding = boundary["padding"].as_str().unwrap();
    tail.push_str(padding);
    if overflow {
        tail.push_str(padding);
    }
    tail
}

fn escaped_rows(boundary: &Value, overflow: bool) -> Vec<String> {
    let full_width = serde_json::from_value(boundary["fullWidth"].clone()).unwrap();
    let full_rows = serde_json::from_value(boundary["fullRows"].clone()).unwrap();
    let full = fixture_text(EXECUTION, "escaped")
        .chars()
        .cycle()
        .take(full_width)
        .collect::<String>();
    let mut rows = vec![full; full_rows];
    rows.push(escaped_tail(boundary, overflow));
    rows
}

fn escaped_step(rows: &[String]) -> MockQueryStep {
    let cells = rows
        .iter()
        .map(|value| {
            vec![
                MockCell::Bytes(value.clone().leak().as_bytes()),
                MockCell::I64(1),
            ]
        })
        .collect();
    MockQueryStep::with_rows(
        fixture_text(EXECUTION, "textSql"),
        vec![text_column("value"), integer_column("flag")],
        cells,
    )
}

#[tokio::test]
async fn exact_byte_ceiling_counts_escaped_values_and_shortened_entries() {
    for overflow in [false, true] {
        assert_escaped_boundary(overflow).await;
    }
}

async fn assert_escaped_boundary(overflow: bool) {
    let fixture = data(FIXTURE);
    let boundary = &fixture["escapedBoundary"];
    let label = fixture_text(FIXTURE, "labelColumn");
    let mut arguments = request();
    arguments["projections"][0]["column"]["name"] = label.into();

    let mut rows = escaped_rows(boundary, overflow);
    let outcome = execute_read(escaped_step(&rows), arguments).await;
    let text = read_text(&outcome);
    if overflow {
        rows.pop();
    }
    let mut expected = boundary["retainedOutput"].clone();
    expected["rows"] = rows.iter().map(|value| json!({label: value})).collect();
    expected["omittedRows"] = overflow.into();
    expected["shortenedFields"] = (0..rows.len())
        .map(|row| json!({"row": row, "columns": [label]}))
        .collect();
    assert_eq!(text.completeness, Completeness::Incomplete);
    assert_eq!(serde_json::from_str::<Value>(&text.text).unwrap(), expected);
    if !overflow {
        assert_eq!(text.text.len(), EXACT_BYTES);
    }
}
