use serde_json::{Value, json};
use sqllumen_lib::ai::tool_results::inspect::{
    ByteRange, InspectError, LineRange, MAX_RANGES, read_bytes, read_lines,
};
use sqllumen_lib::ai::tool_results::{Completeness, INSPECTION_LIMIT_BYTES, inspect::Inspection};

use super::{document, inspection_fixture, inspection_text, store, store_fixture, target};

const SMALL_BUDGET_BYTES: usize = 300;

fn lines(start_line: u64, end_line: u64) -> LineRange {
    LineRange {
        start_line,
        end_line,
    }
}

fn bytes(start_byte: u64, end_byte: u64) -> ByteRange {
    ByteRange {
        start_byte,
        end_byte,
    }
}

fn summary(inspection: &Inspection) -> Value {
    json!({
        "text": inspection.text,
        "count": inspection.result_count,
        "evidence": inspection.evidence.len(),
        "completeness": inspection.completeness,
    })
}

#[test]
fn several_line_and_byte_ranges_share_one_call() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.as_ref().expect("stored reference");
    let bounded = target(&fixture_store.store, reference, INSPECTION_LIMIT_BYTES);

    let line_pages = read_lines(&bounded, &[lines(2, 3), lines(10, 10), lines(1199, 1200)])
        .expect("line ranges");
    let byte_pages = read_bytes(&bounded, &[bytes(0, 10), bytes(100, 120)]).expect("byte ranges");

    assert_eq!(
        json!([summary(&line_pages), summary(&byte_pages)]),
        inspection_fixture("rangePages")
    );
}

#[test]
fn ranges_that_do_not_fit_are_listed_for_another_call() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.as_ref().expect("stored reference");
    let small = target(&fixture_store.store, reference, SMALL_BUDGET_BYTES);
    let bounded = target(&fixture_store.store, reference, INSPECTION_LIMIT_BYTES);
    let too_many = vec![lines(1, 1); MAX_RANGES + 1];

    let crowded =
        read_lines(&small, &[lines(1, 2), lines(3, 4), lines(5, 6)]).expect("first range");

    assert_eq!(summary(&crowded), inspection_fixture("crowdedRanges"));
    assert_eq!(crowded.completeness, Completeness::Incomplete);
    let count_error = Some(InspectError::InvalidRange(inspection_text(
        "rangeCountError",
    )));
    assert_eq!(
        [read_lines(&bounded, &[]), read_lines(&bounded, &too_many)].map(Result::err),
        [count_error.clone(), count_error]
    );
}
