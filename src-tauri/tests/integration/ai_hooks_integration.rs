mod post_round;
mod pre_call;
mod safety;

use std::sync::LazyLock;

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::hooks::{BatchResult, Observation};
use sqllumen_lib::ai::harness::transcript::{
    ToolCallRecord, ToolResultRecord, Transcript, TranscriptTurn,
};
use sqllumen_lib::ai::tool_results::Completeness;
use sqllumen_lib::ai::tools::{SearchMatching, SearchRequest, ToolStatus, ValidatedInput};

pub static HOOKS_FIXTURE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/hooks.json"))
        .expect("hooks fixture is valid JSON")
});

pub const SEARCH_TOOL: &str = "schema_search";

pub fn fixture(key: &str) -> Value {
    HOOKS_FIXTURE[key].clone()
}

pub fn fixture_text(key: &str) -> String {
    HOOKS_FIXTURE[key].as_str().unwrap_or_default().to_string()
}

pub fn search_input(query: &str) -> ValidatedInput {
    search_input_matching(query, SearchMatching::AllTerms)
}

pub fn search_input_matching(query: &str, matching: SearchMatching) -> ValidatedInput {
    ValidatedInput::new(json!({ "query": query })).with_search(SearchRequest {
        scope: SEARCH_TOOL.to_string(),
        query: query.to_string(),
        matching,
    })
}

pub fn result_record(input: &ValidatedInput, status: ToolStatus) -> ToolResultRecord {
    ToolResultRecord {
        call_id: format!("call-{}", input.canonical_key),
        tool: SEARCH_TOOL.to_string(),
        canonical_key: Some(input.canonical_key.clone()),
        status,
        content: String::new(),
        message: None,
        operation: None,
        reference: None,
        completeness: Completeness::Complete,
        intact: status == ToolStatus::Completed,
    }
}

pub fn transcript_with(record: ToolResultRecord) -> Transcript {
    let mut transcript = Transcript::default();
    transcript.push_exchange("question".to_string());
    transcript.push_turn(TranscriptTurn::ToolRound {
        thinking: None,
        interim_text: None,
        calls: vec![ToolCallRecord {
            call_id: record.call_id.clone(),
            tool: record.tool.clone(),
            label: None,
            target: None,
            arguments: json!({}),
            canonical_key: record.canonical_key.clone(),
        }],
        results: vec![record],
    });
    transcript
}

pub fn search_result(query: &str, result_count: usize) -> BatchResult {
    search_result_matching(query, result_count, SearchMatching::AllTerms)
}

pub fn search_result_matching(
    query: &str,
    result_count: usize,
    matching: SearchMatching,
) -> BatchResult {
    let input = search_input_matching(query, matching);
    BatchResult {
        record: result_record(&input, ToolStatus::Completed),
        observation: Observation::Search {
            request: input.search.clone().expect("search request"),
            result_count,
            evidence: Vec::new(),
        },
    }
}

pub fn observed(observation: Observation) -> BatchResult {
    BatchResult {
        record: result_record(&search_input("anything"), ToolStatus::Completed),
        observation,
    }
}
