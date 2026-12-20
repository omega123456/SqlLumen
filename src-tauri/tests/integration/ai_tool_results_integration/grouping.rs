use serde_json::{Value, json};
use sqllumen_lib::ai::tool_results::INSPECTION_LIMIT_BYTES;
use sqllumen_lib::ai::tool_results::inspect::{
    ConditionOp, MAX_GROUP_KEY_BYTES, MAX_GROUPS, QueryPage, RecordQuery,
};

use super::query::{Queried, condition, counting, page, reference};
use super::{inspection_fixture, store, store_fixture};

const FAILURE_CODES: [(&str, usize); 5] = [
    ("E_TIMEOUT", 60),
    ("E_AUTH", 40),
    ("E_DISK", 40),
    ("E_NET", 20),
    ("E_QUOTA", 10),
];
const PASSED_RECORDS: usize = 50;
const UNCODED_FAILURES: usize = 20;
const FAILURE_MESSAGE: &str = "request ended without a reply";
const TOP_CODES: usize = 10;
const PAGE_SIZE: usize = 2;
const DETAIL_RECORDS: usize = 12;
const LONG_DETAIL_CHARS: usize = 900;
const DETAIL_FILLER: char = 'x';
const TIGHT_BUDGET_BYTES: usize = 700;

fn failure(code: &str) -> Value {
    json!({ "status": "failed", "code": code, "message": FAILURE_MESSAGE })
}

fn failure_records() -> Vec<Value> {
    let coded = FAILURE_CODES
        .iter()
        .flat_map(|(code, weight)| std::iter::repeat_n(failure(code), *weight));
    let passed = json!({ "status": "ok", "code": "E_TIMEOUT", "message": FAILURE_MESSAGE });
    let uncoded = json!({ "status": "failed", "message": FAILURE_MESSAGE });
    coded
        .chain(std::iter::repeat_n(passed, PASSED_RECORDS))
        .chain(std::iter::repeat_n(uncoded, UNCODED_FAILURES))
        .collect()
}

fn lines_of(records: &[Value]) -> String {
    records.iter().map(|record| format!("{record}\n")).collect()
}

fn detail_lines(filler_chars: usize) -> String {
    let filler: String = std::iter::repeat_n(DETAIL_FILLER, filler_chars).collect();
    let records: Vec<Value> = (0..DETAIL_RECORDS)
        .map(|index| json!({ "detail": format!("detail {index}: {filler}") }))
        .collect();
    lines_of(&records)
}

fn distinct_lines(count: usize) -> String {
    let records: Vec<Value> = (0..count).map(|id| json!({ "id": id })).collect();
    lines_of(&records)
}

fn grouped<'a>(path: &'a str, group_by: &'a str, page: QueryPage) -> RecordQuery<'a> {
    RecordQuery {
        path,
        conditions: &[],
        fields: &[],
        group_by: Some(group_by),
        page,
    }
}

#[test]
fn failure_codes_are_counted_most_common_first_in_json_lines_and_under_a_document_path() {
    let fixture_store = store_fixture();
    let records = failure_records();
    let lines = store(&fixture_store.results, &lines_of(&records));
    let document = store(
        &fixture_store.results,
        &json!({ "items": records }).to_string(),
    );
    let queried = |stored| Queried {
        store: &fixture_store.store,
        reference: reference(stored),
        max_bytes: INSPECTION_LIMIT_BYTES,
    };
    let failed = [condition("/status", ConditionOp::Eq, json!("failed"))];
    let failed_by_code = |page| RecordQuery {
        path: "",
        conditions: &failed,
        fields: &[],
        group_by: Some("/code"),
        page,
    };

    let outcomes = [
        queried(&lines).run(&failed_by_code(page(0, TOP_CODES))),
        queried(&lines).run(&failed_by_code(page(1, PAGE_SIZE))),
        queried(&lines).run(&failed_by_code(counting())),
        queried(&document).run(&grouped("/items", "/status", page(0, TOP_CODES))),
    ];

    assert_eq!(json!(outcomes), inspection_fixture("groupedFailureCodes"));
}

#[test]
fn grouping_shortens_a_long_value_and_fails_past_the_key_and_group_limits() {
    let fixture_store = store_fixture();
    let results = &fixture_store.results;
    let long_details = store(results, &detail_lines(LONG_DETAIL_CHARS));
    let oversized_details = store(results, &detail_lines(MAX_GROUP_KEY_BYTES));
    let distinct_ids = store(results, &distinct_lines(MAX_GROUPS + 1));
    let queried = |stored, max_bytes| Queried {
        store: &fixture_store.store,
        reference: reference(stored),
        max_bytes,
    };

    let outcomes = [
        queried(&long_details, TIGHT_BUDGET_BYTES).run(&grouped("", "/detail", page(0, PAGE_SIZE))),
        queried(&oversized_details, INSPECTION_LIMIT_BYTES).run(&grouped(
            "",
            "/detail",
            page(0, PAGE_SIZE),
        )),
        queried(&distinct_ids, INSPECTION_LIMIT_BYTES).run(&grouped("", "/id", page(0, PAGE_SIZE))),
    ];

    assert_eq!(json!(outcomes), inspection_fixture("groupingLimits"));
}
