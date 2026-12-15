mod cleanup;
mod inspect;
mod quotas;
mod storage;

use std::sync::{Arc, LazyLock};

use serde_json::Value;
use sqllumen_lib::ai::tool_results::{
    ChatResults, ChatStore, Completeness, RecordedResult, ResultRoot, ResultSource, Retention,
    StoreText,
};
use tempfile::TempDir;

pub static RESULTS_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/results.json"))
        .expect("results fixture is valid JSON")
});

pub const DOCUMENT_LINES: usize = 1_200;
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
