use serde_json::{Value, json};
use sqllumen_lib::ai::tool_results::INSPECTION_LIMIT_BYTES;
use sqllumen_lib::ai::tool_results::inspect::{SearchMode, SearchQuery, search};

use super::{document, inspection_fixture, inspection_text, store, store_fixture, target};

const REGEX_QUERY: &str = "d1[0-9]{2} —";
const OVERSIZED_REGEX: &str = "(\\w{50}){50}";
const MATCHES_SHOWN: usize = 2;

fn regex_query<'a>(query: &'a str, all_terms: &'a [String], count_only: bool) -> SearchQuery<'a> {
    SearchQuery {
        query,
        mode: SearchMode::Regex,
        max_matches: MATCHES_SHOWN,
        context_lines: 0,
        all_terms,
        count_only,
    }
}

#[test]
fn regex_all_terms_and_count_only_narrow_the_matches() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.as_ref().expect("stored reference");
    let bounded = target(&fixture_store.store, reference, INSPECTION_LIMIT_BYTES);
    let terms = [inspection_text("allTerm")];

    let outcomes: Vec<Value> = [
        regex_query(REGEX_QUERY, &[], true),
        regex_query(REGEX_QUERY, &terms, true),
        regex_query(REGEX_QUERY, &terms, false),
        regex_query(OVERSIZED_REGEX, &[], false),
    ]
    .iter()
    .map(|query| match search(&bounded, query) {
        Ok(found) => json!([found.text, found.result_count, found.evidence.len()]),
        Err(error) => json!(format!("{error:?}")),
    })
    .collect();

    assert_eq!(json!(outcomes), inspection_fixture("regexOutcomes"));
}

#[test]
fn regex_anchors_match_at_every_line() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.as_ref().expect("stored reference");
    let bounded = target(&fixture_store.store, reference, INSPECTION_LIMIT_BYTES);

    let counts = ["^line 7[0-9]:", "Größe 7[0-9]$"]
        .map(|pattern| search(&bounded, &regex_query(pattern, &[], true)).unwrap())
        .map(|found| found.result_count);

    assert_eq!(counts, [10, 10]);
}
