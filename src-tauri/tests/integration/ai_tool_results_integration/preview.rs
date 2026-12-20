use serde_json::{Map, Value, json};
use sqllumen_lib::ai::tool_results::storage::EntryAccess;
use sqllumen_lib::ai::tool_results::{
    CHAT_LIMIT_BYTES, ChatStore, Completeness, RecordedResult, ResultFormat, ResultSource,
    SHAPE_PARSE_LIMIT_BYTES,
};

use super::{
    SOURCE_TOOL, document, inspection_fixture, json_document, json_lines, record, records, store,
    store_fixture,
};

const ROOT_ARRAY_RECORDS: usize = 200;
const MANY_KEYS: usize = 80;
const VALUE_REPEATS: usize = 12;
const LARGE_JSON_RECORDS: usize = 70_000;
const CUT_BYTES: usize = 40;
const SMALL_DISCOVERY_TEXT: &str = "{\"table\":\"shop.orders\"}\n";

fn stored_format(store: &ChatStore, recorded: &RecordedResult) -> ResultFormat {
    let reference = recorded.reference.as_ref().expect("stored reference");
    let EntryAccess::Ready { entry, .. } = store.access(reference) else {
        panic!("stored entry is readable");
    };
    entry.format
}

fn many_keys_document() -> String {
    let mut members = Map::new();
    members.insert("empty".to_string(), json!([]));
    for index in 0..MANY_KEYS {
        let value = format!("value {index} ").repeat(VALUE_REPEATS);
        members.insert(format!("path/{index}~x"), json!(value));
    }
    Value::Object(members).to_string()
}

#[test]
fn each_format_gets_a_preview_of_its_shape() {
    let fixture_store = store_fixture();
    let results = &fixture_store.results;
    let root_array = Value::from(records()[..ROOT_ARRAY_RECORDS].to_vec()).to_string();
    let stored = [
        store(results, &json_document()),
        store(results, &root_array),
        store(results, &many_keys_document()),
        store(results, &json_lines()),
        store(results, &document()),
    ];

    let previews: Vec<Value> = stored
        .iter()
        .map(|recorded| {
            json!([
                stored_format(&fixture_store.store, recorded),
                recorded.preview
            ])
        })
        .collect();

    assert_eq!(json!(previews), inspection_fixture("formatPreviews"));
}

#[test]
fn json_lines_cut_by_the_storage_limit_keep_their_format() {
    let fixture_store = store_fixture();
    let lines = json_lines();
    let kept_bytes = u64::try_from(lines.len() - CUT_BYTES).expect("length fits");
    let reserved = CHAT_LIMIT_BYTES - kept_bytes;
    let _reservation = fixture_store.store.reserve(reserved);

    let cut = store(&fixture_store.results, &lines);
    fixture_store.store.release(reserved);

    assert_eq!(
        (cut.truncated, stored_format(&fixture_store.store, &cut)),
        (true, ResultFormat::JsonLines)
    );
}

#[test]
fn json_too_large_to_parse_keeps_its_format_and_gets_a_text_preview() {
    let fixture_store = store_fixture();
    let large =
        Value::from((1..=LARGE_JSON_RECORDS).map(record).collect::<Vec<Value>>()).to_string();
    let large_bytes = u64::try_from(large.len()).expect("length fits");
    assert!(large_bytes > SHAPE_PARSE_LIMIT_BYTES);

    let stored = store(&fixture_store.results, &large);

    assert_eq!(
        json!([stored_format(&fixture_store.store, &stored), stored.preview]),
        inspection_fixture("largeJsonPreview")
    );
}

#[test]
fn a_small_stored_result_previews_its_whole_text() {
    let fixture_store = store_fixture();
    let mut writer = fixture_store.results.begin(ResultSource::tool(SOURCE_TOOL));
    writer.append(SMALL_DISCOVERY_TEXT);

    let stored = writer.finish(Completeness::Complete);

    assert_eq!(stored.preview, SMALL_DISCOVERY_TEXT);
}
