use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::{AccessDefaults, EffectivePermissions};
use sqllumen_lib::ai::harness::session::{ChatId, ConnectedSessionId};
use sqllumen_lib::ai::tool_results::inspect::{
    ByteRange, InspectError, InspectTarget, LineRange, ResultInspectionProvider, SearchQuery,
    inspection_tool_specs, metadata, read_bytes, read_chunk, read_lines, search, search_from,
};
use sqllumen_lib::ai::tool_results::{Completeness, INSPECTION_LIMIT_BYTES, ResultReference};
use sqllumen_lib::ai::tools::{AvailabilityScope, CapabilityProvider, ValidationRequest};

use super::{document, fixture, fixture_text, store, store_fixture, with_reference};

const SEARCH_TEXT: &str = "GRÖßE 2";
const SEARCH_MATCHES: usize = 2;
const SEARCH_CONTEXT: usize = 1;
const SMALL_BUDGET_BYTES: usize = 120;
const CHUNK_BUDGET_BYTES: usize = 4_096;
const SECOND_CHUNK: u64 = 1;
const MISSING_CHUNK: u64 = 99;

fn target<'a>(
    store: &'a sqllumen_lib::ai::tool_results::ChatStore,
    reference: &'a ResultReference,
    max_bytes: usize,
) -> InspectTarget<'a> {
    InspectTarget {
        store,
        reference,
        max_bytes,
    }
}

#[test]
fn metadata_describes_the_stored_text_without_paths() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.clone().expect("reference");

    let described = metadata(&fixture_store.store, &reference).expect("metadata");

    let rendered = serde_json::to_string(&described).expect("metadata serializes");
    assert_eq!(
        rendered,
        with_reference(&fixture_text("documentMetadata"), &stored)
    );
    assert!(!rendered.contains(&fixture_store.base.path().to_string_lossy().to_string()));
}

#[test]
fn search_returns_bounded_matches_with_context() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.clone().expect("reference");
    let query = SearchQuery {
        query: SEARCH_TEXT,
        max_matches: SEARCH_MATCHES,
        context_lines: SEARCH_CONTEXT,
    };

    let found = search(
        &target(&fixture_store.store, &reference, INSPECTION_LIMIT_BYTES),
        &query,
    )
    .expect("search");
    let clipped = search(
        &target(&fixture_store.store, &reference, SMALL_BUDGET_BYTES),
        &query,
    )
    .expect("search");

    assert_eq!(
        found.text,
        with_reference(&fixture_text("searchText"), &stored)
    );
    assert_eq!(
        (found.result_count, found.evidence.len()),
        (
            fixture("searchMatchCount")
                .as_u64()
                .map(|count| usize::try_from(count).unwrap_or_default())
                .unwrap_or_default(),
            SEARCH_MATCHES
        )
    );
    assert_eq!(
        clipped.text,
        with_reference(&fixture_text("clippedSearchText"), &stored)
    );
}

#[test]
fn line_and_byte_ranges_respect_character_boundaries() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.clone().expect("reference");
    let bounded = target(&fixture_store.store, &reference, INSPECTION_LIMIT_BYTES);
    let lines = fixture("lineRange");
    let bytes = fixture("byteRange");
    let line_range = LineRange {
        start_line: lines["start"].as_u64().unwrap_or_default(),
        end_line: lines["end"].as_u64().unwrap_or_default(),
    };
    let byte_range = ByteRange {
        start_byte: bytes["start"].as_u64().unwrap_or_default(),
        end_byte: bytes["end"].as_u64().unwrap_or_default(),
    };

    let line_text = read_lines(&bounded, line_range).expect("lines").text;
    let byte_text = read_bytes(&bounded, byte_range).expect("bytes").text;
    let beyond_end = read_lines(
        &bounded,
        LineRange {
            start_line: lines["beyond"].as_u64().unwrap_or_default(),
            end_line: lines["beyond"].as_u64().unwrap_or_default(),
        },
    );
    let reversed = read_bytes(
        &bounded,
        ByteRange {
            start_byte: byte_range.end_byte,
            end_byte: byte_range.start_byte,
        },
    );

    assert_eq!(
        line_text,
        with_reference(lines["text"].as_str().unwrap_or_default(), &stored)
    );
    assert_eq!(
        byte_text,
        with_reference(bytes["text"].as_str().unwrap_or_default(), &stored)
    );
    assert_eq!(
        json!([
            format!("{:?}", beyond_end.err()),
            format!("{:?}", reversed.err())
        ]),
        fixture("rangeErrors")
    );
}

#[test]
fn chunks_name_their_neighbours() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.clone().expect("reference");
    let bounded = target(&fixture_store.store, &reference, CHUNK_BUDGET_BYTES);

    let second = read_chunk(&bounded, SECOND_CHUNK).expect("chunk");
    let missing = read_chunk(&bounded, MISSING_CHUNK).err();

    let header = second.text.lines().next().unwrap_or_default().to_string();
    assert_eq!(
        header,
        with_reference(&fixture_text("chunkHeader"), &stored)
    );
    let chunk_size =
        serde_json::from_value::<usize>(fixture("chunkBodyBytes")).expect("chunk size");
    assert_eq!(
        page_body(&second.text),
        document()[chunk_size..chunk_size + chunk_size]
    );
    assert!(second.text.len() <= CHUNK_BUDGET_BYTES);
    assert_eq!(
        missing,
        Some(InspectError::InvalidRange(fixture_text(
            "missingChunkError"
        )))
    );
}

fn page_body(text: &str) -> String {
    let (_, body) = text.split_once('\n').expect("page body");
    serde_json::from_str(body).expect("escaped source text")
}

const DEEP_PREFIX_COPIES: usize = 46_000;
const BETWEEN_HITS: usize = 500;
const REPEATED_PATTERN: usize = 2_500;
const IMPOSSIBLE_BUDGET: usize = 8;

#[test]
fn deep_same_line_hits_have_original_byte_offsets_and_reference_independent_evidence() {
    let fixture_store = store_fixture();
    let hit = fixture_text("deepHit");
    let prefix = fixture_text("deepPrefix").repeat(DEEP_PREFIX_COPIES);
    let middle = fixture_text("deepPrefix").repeat(BETWEEN_HITS);
    let source = format!("{prefix}{hit}{middle}{hit}");
    let stored = store(&fixture_store.results, &source);
    let copy = store(&fixture_store.results, &source);
    let reference = stored.reference.as_ref().expect("reference");
    let duplicate = copy.reference.as_ref().expect("second reference");
    let bounded = target(&fixture_store.store, reference, INSPECTION_LIMIT_BYTES);
    let copied = target(&fixture_store.store, duplicate, INSPECTION_LIMIT_BYTES);
    let tiny = target(&fixture_store.store, reference, IMPOSSIBLE_BUDGET);
    let literal = hit.to_lowercase();
    let query = SearchQuery {
        query: &literal,
        max_matches: 1,
        context_lines: 0,
    };
    let next = prefix.len() + hit.len() + middle.len();
    let first = search(&bounded, &query).expect("first hit");
    let second = search_from(&bounded, &query, next).expect("second hit");
    let exhausted = search_from(&bounded, &query, source.len()).expect("exhausted");
    let first_header = fixture_text("deepFirstHeader").replace("{next}", &next.to_string());
    assert_hit(&first.text, &first_header, prefix.len());
    assert_hit(&second.text, &fixture_text("deepSecondHeader"), next);
    assert_eq!(first.completeness, Completeness::Incomplete);
    assert_eq!(second.completeness, Completeness::Complete);
    assert_eq!(exhausted.text, fixture_text("exhaustedHeader"));
    assert_eq!(exhausted.evidence, Vec::<String>::new());
    assert_ne!(first.evidence, second.evidence);
    assert_eq!(
        first.evidence,
        search(&copied, &query).expect("copy").evidence
    );
    assert_eq!(search(&tiny, &query), Err(InspectError::BudgetTooSmall));
}

fn assert_hit(text: &str, expected_header: &str, start: usize) {
    let hit = fixture_text("deepHit");
    let end = start + hit.len();
    let position = fixture_text("deepLine")
        .replace("{start}", &start.to_string())
        .replace("{end}", &end.to_string());
    let (header, line) = text.split_once('\n').expect("visible hit");
    let body = line
        .strip_prefix(&position)
        .expect("original byte positions");
    let excerpt: String = serde_json::from_str(body).expect("escaped excerpt");
    assert_eq!(header, expected_header);
    assert!(excerpt.contains(&hit));
    assert!(text.len() <= INSPECTION_LIMIT_BYTES);
}

#[test]
fn partial_lines_continue_by_byte_until_the_original_utf8_text_is_restored() {
    let fixture_store = store_fixture();
    let source = fixture_text("deepPrefix").repeat(DEEP_PREFIX_COPIES);
    let stored = store(&fixture_store.results, &source);
    let reference = stored.reference.as_ref().expect("reference");
    let bounded = target(&fixture_store.store, reference, INSPECTION_LIMIT_BYTES);
    let tiny = target(&fixture_store.store, reference, IMPOSSIBLE_BUDGET);
    let lines = LineRange {
        start_line: 1,
        end_line: 1,
    };
    let mut page = read_lines(&bounded, lines).expect("partial line");
    let mut restored = String::new();
    let end_byte = u64::try_from(source.len()).expect("retained length");
    loop {
        assert!(page.text.len() <= INSPECTION_LIMIT_BYTES);
        let body = page_body(&page.text);
        assert!(!body.is_empty());
        restored.push_str(&body);
        if page.completeness == Completeness::Complete {
            break;
        }
        let start_byte = u64::try_from(restored.len()).expect("offset");
        assert!(
            page.text
                .contains(&format!("start_byte={start_byte} end_byte={end_byte}"))
        );
        page = read_bytes(
            &bounded,
            ByteRange {
                start_byte,
                end_byte,
            },
        )
        .expect("next byte window");
    }
    assert_eq!(restored, source);
    assert_eq!(read_lines(&tiny, lines), Err(InspectError::BudgetTooSmall));
    assert_eq!(read_chunk(&tiny, 0), Err(InspectError::BudgetTooSmall));
    assert_eq!(
        read_bytes(
            &tiny,
            ByteRange {
                start_byte: 0,
                end_byte
            }
        ),
        Err(InspectError::BudgetTooSmall)
    );
}

#[test]
fn metadata_chunks_reconstruct_escaped_text_across_split_utf8_boundaries() {
    let fixture_store = store_fixture();
    let source =
        fixture_text("chunkPrefix") + &fixture_text("chunkPattern").repeat(REPEATED_PATTERN);
    let stored = store(&fixture_store.results, &source);
    let reference = stored.reference.as_ref().expect("reference");
    let bounded = target(&fixture_store.store, reference, INSPECTION_LIMIT_BYTES);
    let described = metadata(&fixture_store.store, reference).expect("metadata");
    assert!(!source.is_char_boundary(described.chunk_bytes));
    let mut restored = String::new();
    for index in 0..described.chunk_count {
        let chunk = read_chunk(&bounded, index).expect("chunk");
        assert!(chunk.text.len() <= INSPECTION_LIMIT_BYTES);
        assert_eq!(chunk.completeness, Completeness::Complete);
        restored.push_str(&page_body(&chunk.text));
    }
    assert_eq!(restored, source);
}

#[test]
fn inspection_tools_validate_references_and_arguments() {
    let provider = ResultInspectionProvider;
    let session = ConnectedSessionId::from_text("session-inspect");
    let chat = ChatId::from_text("chat-inspect");
    let permissions = EffectivePermissions {
        schema_inspection: true,
        allow_select: AccessDefaults::default().allow_select,
        require_approval: true,
    };
    let scope = AvailabilityScope {
        session: &session,
        chat: &chat,
        permissions: &permissions,
    };
    let validate = |case: &Value| {
        let request = ValidationRequest {
            tool: case["tool"].as_str().unwrap_or_default(),
            arguments: &case["arguments"],
            scope: &scope,
        };
        match provider.validate(&request) {
            Ok(input) => {
                json!({ "canonical": input.canonical, "target": input.target, "search": input.search })
            }
            Err(message) => json!({ "error": message }),
        }
    };

    let outcomes: Vec<Value> = fixture("validationCases")
        .as_array()
        .expect("cases")
        .iter()
        .map(validate)
        .collect();
    let names: Vec<String> = provider
        .tools(&scope)
        .into_iter()
        .map(|spec| spec.definition.name)
        .collect();

    assert_eq!(json!(outcomes), fixture("validationOutcomes"));
    assert_eq!(json!(names), fixture("inspectionToolNames"));
    assert_eq!(inspection_tool_specs().len(), names.len());
}
