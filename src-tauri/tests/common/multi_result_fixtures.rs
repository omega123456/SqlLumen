use sqllumen_lib::mysql::query_executor::{SharedRow, StoredResult};

pub const FIRST_QUERY_ID: &str = "q-first";
pub const SECOND_QUERY_ID: &str = "q-second";

pub fn first_result_rows() -> Vec<Vec<serde_json::Value>> {
    vec![
        vec![serde_json::json!(10)],
        vec![serde_json::json!(20)],
        vec![serde_json::json!(30)],
    ]
}

pub fn alice_row() -> Vec<serde_json::Value> {
    vec![serde_json::json!("Alice"), serde_json::json!(30)]
}

pub fn bob_row() -> Vec<serde_json::Value> {
    vec![serde_json::json!("Bob"), serde_json::json!(25)]
}

pub fn second_result_rows() -> Vec<Vec<serde_json::Value>> {
    vec![alice_row(), bob_row()]
}

pub fn shared_row_list(rows: Vec<Vec<serde_json::Value>>) -> Vec<SharedRow> {
    rows.into_iter().map(SharedRow::from).collect()
}

pub fn two_results() -> Vec<StoredResult> {
    vec![
        crate::common::stored_result(
            FIRST_QUERY_ID,
            vec![crate::common::column_meta("id", "INT")],
            first_result_rows(),
        ),
        crate::common::stored_result(
            SECOND_QUERY_ID,
            vec![
                crate::common::column_meta("name", "VARCHAR"),
                crate::common::column_meta("age", "INT"),
            ],
            second_result_rows(),
        ),
    ]
}

pub fn query_ids(results: &[StoredResult]) -> Vec<&str> {
    results
        .iter()
        .map(|result| result.query_id.as_str())
        .collect()
}

pub fn sorted<'a>(values: &[&'a str]) -> Vec<&'a str> {
    let mut sorted_values = values.to_vec();
    sorted_values.sort_unstable();
    sorted_values
}

pub fn sorted_distinct<'a>(values: &[&'a str]) -> Vec<&'a str> {
    let mut distinct_values = sorted(values);
    distinct_values.dedup();
    distinct_values
}
