mod cleanup;
mod grouping;
mod inspect;
mod preview;
mod query;
mod quotas;
mod ranges;
mod search;
mod storage;

use std::sync::{Arc, LazyLock};

use serde_json::{Value, json};
use sqllumen_lib::ai::tool_results::inspect::{InspectTarget, SearchMode, SearchQuery};
use sqllumen_lib::ai::tool_results::{
    ChatResults, ChatStore, Completeness, RecordedResult, ResultReference, ResultRoot,
    ResultSource, Retention, StoreText,
};
use tempfile::TempDir;

pub static RESULTS_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/results.json"))
        .expect("results fixture is valid JSON")
});

pub static INSPECTION_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/result_inspection.json"))
        .expect("result inspection fixture is valid JSON")
});

pub const DOCUMENT_LINES: usize = 1_200;
pub const RECORD_COUNT: usize = 300;
const FAILED_EVERY: usize = 7;
const OWNED_EVERY: usize = 2;
const AMOUNT_PER_ID: usize = 3;
pub const SOURCE_TOOL: &str = "fetch_document";

pub fn fixture(key: &str) -> Value {
    RESULTS_FIXTURE[key].clone()
}

pub fn fixture_text(key: &str) -> String {
    RESULTS_FIXTURE[key]
        .as_str()
        .unwrap_or_default()
        .to_string()
}

pub fn document() -> String {
    (1..=DOCUMENT_LINES)
        .map(|line| format!("line {line}: code D{line} — Größe {line}\n"))
        .collect()
}

pub struct StoreFixture {
    pub base: TempDir,
    pub root: ResultRoot,
    pub store: Arc<ChatStore>,
    pub results: ChatResults,
}

pub fn store_fixture() -> StoreFixture {
    store_fixture_in(tempfile::tempdir().expect("temporary base"))
}

fn store_fixture_in(base: TempDir) -> StoreFixture {
    let root = ResultRoot::open(base.path()).expect("private root opens");
    let store = root.create_chat_store().expect("chat store");
    let results = ChatResults::new(Arc::clone(&store));
    StoreFixture {
        base,
        root,
        store,
        results,
    }
}

pub fn store(results: &ChatResults, text: &str) -> RecordedResult {
    results.store_text(StoreText {
        source: ResultSource::tool(SOURCE_TOOL),
        text,
        completeness: Completeness::Complete,
        retention: Retention::StoreWhenLarge,
    })
}

pub fn with_reference(template: &str, recorded: &RecordedResult) -> String {
    let reference = recorded.reference.as_ref().expect("stored reference");
    template.replace("{reference}", reference.as_str())
}

pub fn inspection_text(key: &str) -> String {
    INSPECTION_FIXTURE[key]
        .as_str()
        .unwrap_or_default()
        .to_string()
}

pub fn inspection_fixture(key: &str) -> Value {
    INSPECTION_FIXTURE[key].clone()
}

fn status(id: usize) -> &'static str {
    if id.is_multiple_of(FAILED_EVERY) {
        return "failed";
    }
    "ok"
}

pub fn record(id: usize) -> Value {
    let mut record = json!({
        "id": id,
        "status": status(id),
        "amount": id * AMOUNT_PER_ID,
        "code": format!("D{id}"),
    });
    if id.is_multiple_of(OWNED_EVERY) {
        record["owner"] = json!({ "name": format!("Owner {id}") });
    }
    record
}

pub fn records() -> Vec<Value> {
    (1..=RECORD_COUNT).map(record).collect()
}

pub fn json_document() -> String {
    json!({
        "meta": { "page": 1, "next": "cursor-2" },
        "items": records(),
        "total": RECORD_COUNT,
    })
    .to_string()
}

pub fn json_lines() -> String {
    records()
        .iter()
        .map(|record| format!("{record}\n"))
        .collect()
}

pub fn literal_query(query: &str, max_matches: usize, context_lines: usize) -> SearchQuery<'_> {
    SearchQuery {
        query,
        mode: SearchMode::Literal,
        max_matches,
        context_lines,
        all_terms: &[],
        count_only: false,
    }
}

pub fn target<'a>(
    store: &'a ChatStore,
    reference: &'a ResultReference,
    max_bytes: usize,
) -> InspectTarget<'a> {
    InspectTarget {
        store,
        reference,
        max_bytes,
    }
}
