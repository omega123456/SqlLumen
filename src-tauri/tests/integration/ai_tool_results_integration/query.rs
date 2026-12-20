use serde_json::{Value, json};
use sqllumen_lib::ai::tool_results::inspect::{
    Condition, ConditionOp, QueryPage, RecordQuery, query_records,
};
use sqllumen_lib::ai::tool_results::{
    ChatStore, INSPECTION_LIMIT_BYTES, RecordedResult, ResultReference,
};

use super::{
    document, inspection_fixture, json_document, json_lines, store, store_fixture, target,
};

const PAGE_SIZE: usize = 3;
const ALL_OUTPUTS: usize = 100;
const TINY_BUDGET_BYTES: usize = 100;
const SMALL_PAGE_BYTES: usize = 1_000;

pub fn condition(field: &str, op: ConditionOp, value: Value) -> Condition {
    Condition {
        field: field.to_string(),
        op,
        value: Some(value),
    }
}

fn presence(field: &str, op: ConditionOp) -> Condition {
    Condition {
        field: field.to_string(),
        op,
        value: None,
    }
}

pub fn page(skip: usize, max_outputs: usize) -> QueryPage {
    QueryPage {
        skip,
        max_outputs,
        count_only: false,
    }
}

pub fn counting() -> QueryPage {
    QueryPage {
        skip: 0,
        max_outputs: 1,
        count_only: true,
    }
}

pub struct Queried<'a> {
    pub store: &'a ChatStore,
    pub reference: &'a ResultReference,
    pub max_bytes: usize,
}

impl Queried<'_> {
    pub fn run(&self, request: &RecordQuery<'_>) -> Value {
        let bounded = target(self.store, self.reference, self.max_bytes);
        match query_records(&bounded, request) {
            Ok(inspection) => json!({
                "text": inspection.text,
                "count": inspection.result_count,
                "evidence": inspection.evidence.len(),
                "completeness": inspection.completeness,
            }),
            Err(error) => json!({ "error": format!("{error:?}") }),
        }
    }
}

pub fn reference(recorded: &RecordedResult) -> &ResultReference {
    recorded.reference.as_ref().expect("stored reference")
}

#[test]
fn json_lines_filter_project_and_page_through_matches() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &json_lines());
    let queried = Queried {
        store: &fixture_store.store,
        reference: reference(&stored),
        max_bytes: INSPECTION_LIMIT_BYTES,
    };
    let failed = [condition("/status", ConditionOp::Eq, json!("failed"))];
    let fields = ["/id".to_string(), "/owner/name".to_string()];
    let request = |skip| RecordQuery {
        path: "",
        conditions: &failed,
        fields: &fields,
        group_by: None,
        page: page(skip, PAGE_SIZE),
    };
    let everything = RecordQuery {
        path: "",
        conditions: &[],
        fields: &[],
        group_by: None,
        page: page(0, ALL_OUTPUTS),
    };

    let first = queried.run(&request(0));
    let second = queried.run(&request(PAGE_SIZE));
    let budget_page = Queried {
        max_bytes: SMALL_PAGE_BYTES,
        ..queried
    }
    .run(&everything);

    assert_eq!(json!([first, second]), inspection_fixture("failedPages"));
    let budget_text = budget_page["text"].as_str().unwrap_or_default();
    assert!(budget_text.len() <= SMALL_PAGE_BYTES);
    assert_eq!(
        json!([budget_text.lines().next(), budget_page["completeness"]]),
        inspection_fixture("budgetPageHeader")
    );
}

#[test]
fn every_operator_counts_the_records_it_matches() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &json_lines());
    let queried = Queried {
        store: &fixture_store.store,
        reference: reference(&stored),
        max_bytes: INSPECTION_LIMIT_BYTES,
    };
    let conditions = [
        condition("/amount", ConditionOp::Gt, json!(600)),
        condition("/amount", ConditionOp::Gte, json!(600)),
        condition("/code", ConditionOp::Lt, json!("D2")),
        condition("/code", ConditionOp::Lte, json!("D2")),
        condition("/code", ConditionOp::Contains, json!("d29")),
        condition("/amount", ConditionOp::Contains, json!(45)),
        condition("/status", ConditionOp::Ne, json!("failed")),
        condition("/amount", ConditionOp::Eq, json!(3.0)),
        condition("/status", ConditionOp::Eq, json!(5)),
        condition("/status", ConditionOp::Gt, json!(5)),
        presence("/owner/name", ConditionOp::Exists),
        presence("/owner", ConditionOp::Missing),
    ];

    let counts: Vec<Value> = conditions
        .iter()
        .map(|single| {
            let request = RecordQuery {
                path: "",
                conditions: std::slice::from_ref(single),
                fields: &[],
                group_by: None,
                page: counting(),
            };
            queried.run(&request)["text"].clone()
        })
        .collect();

    assert_eq!(json!(counts), inspection_fixture("operatorCounts"));
}

#[test]
fn a_json_path_reads_the_record_array_a_single_value_or_a_shortened_root() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &json_document());
    let queried = Queried {
        store: &fixture_store.store,
        reference: reference(&stored),
        max_bytes: INSPECTION_LIMIT_BYTES,
    };
    let owned = [condition(
        "/owner/name",
        ConditionOp::Contains,
        json!("OWNER 1"),
    )];
    let identifiers = ["/id".to_string()];
    let requests = [
        RecordQuery {
            path: "/items",
            conditions: &owned,
            fields: &identifiers,
            group_by: None,
            page: page(0, PAGE_SIZE),
        },
        RecordQuery {
            path: "/meta",
            conditions: &[],
            fields: &[],
            group_by: None,
            page: page(0, PAGE_SIZE),
        },
        RecordQuery {
            path: "",
            conditions: &[],
            fields: &[],
            group_by: None,
            page: page(0, PAGE_SIZE),
        },
    ];

    let outcomes: Vec<Value> = requests
        .iter()
        .map(|request| queried.run(request))
        .collect();

    assert_eq!(json!(outcomes), inspection_fixture("pathOutcomes"));
}

#[test]
fn queries_reject_text_missing_paths_json_lines_paths_and_tiny_budgets() {
    let fixture_store = store_fixture();
    let results = &fixture_store.results;
    let text = store(results, &document());
    let json = store(results, &json_document());
    let lines = store(results, &json_lines());
    let queried = |stored, max_bytes| Queried {
        store: &fixture_store.store,
        reference: reference(stored),
        max_bytes,
    };
    let at = |path| RecordQuery {
        path,
        conditions: &[],
        fields: &[],
        group_by: None,
        page: page(0, PAGE_SIZE),
    };

    let outcomes = [
        queried(&text, INSPECTION_LIMIT_BYTES).run(&at("")),
        queried(&json, INSPECTION_LIMIT_BYTES).run(&at("/missing")),
        queried(&lines, INSPECTION_LIMIT_BYTES).run(&at("/items")),
        queried(&lines, TINY_BUDGET_BYTES).run(&at("")),
    ];

    assert_eq!(json!(outcomes), inspection_fixture("queryErrors"));
}
