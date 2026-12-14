use serde_json::json;
use sqllumen_lib::ai::tool_results::storage::EntryAccess;
use sqllumen_lib::ai::tool_results::{
    CHAT_LIMIT_BYTES, ChatResults, Completeness, RecordedResult, ResultSource, RetainedForm,
};

use super::{SOURCE_TOOL, fixture, store, store_fixture};

const WRITER_COUNT: usize = 8;
const WRITER_BYTES: usize = 10 * 1024 * 1024;
const FILLING_RESULT_COUNT: u64 = 4;
const STAGED_CHUNK: &str = "0123456789";
const STAGED_CHUNK_BYTES: u64 = 10;
const NOTHING_USED: u64 = 0;

#[test]
fn a_full_chat_reports_storage_full_and_keeps_earlier_results() {
    let fixture_store = store_fixture();
    let quarter =
        "q".repeat(usize::try_from(CHAT_LIMIT_BYTES / FILLING_RESULT_COUNT).expect("fits"));
    let earlier: Vec<RecordedResult> = (0..FILLING_RESULT_COUNT)
        .map(|_| store(&fixture_store.results, &quarter))
        .collect();

    let overflow = store(&fixture_store.results, &quarter);

    assert_eq!(json!(overflow), fixture("storageFullResult"));
    let still_readable = earlier.iter().all(|result| {
        matches!(
            fixture_store
                .store
                .access(result.reference.as_ref().expect("reference")),
            EntryAccess::Ready { .. }
        )
    });
    assert!(still_readable);
    assert_eq!(fixture_store.store.used_bytes(), CHAT_LIMIT_BYTES);
}

#[test]
fn concurrent_writers_never_exceed_the_chat_quota() {
    let fixture_store = store_fixture();
    let payload = "w".repeat(WRITER_BYTES);

    let retained: Vec<u64> = std::thread::scope(|scope| {
        let writers: Vec<_> = (0..WRITER_COUNT)
            .map(|_| {
                let results = fixture_store.results.clone();
                let text = payload.as_str();
                scope.spawn(move || store(&results, text).retained_bytes)
            })
            .collect();
        writers
            .into_iter()
            .map(|writer| writer.join().expect("writer finishes"))
            .collect()
    });

    assert_eq!(retained.iter().sum::<u64>(), CHAT_LIMIT_BYTES);
    assert_eq!(fixture_store.store.used_bytes(), CHAT_LIMIT_BYTES);
}

#[test]
fn staged_bytes_count_until_the_write_finishes_or_is_abandoned() {
    let fixture_store = store_fixture();
    let results: ChatResults = fixture_store.results.clone();
    let mut staged = results.begin(ResultSource::tool(SOURCE_TOOL));
    staged.append(STAGED_CHUNK);
    let while_staged = fixture_store.store.used_bytes();

    drop(staged);
    let after_abandon = fixture_store.store.used_bytes();
    let leftovers: Vec<String> = std::fs::read_dir(fixture_store.store.directory())
        .expect("chat directory")
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().to_string())
        .collect();

    assert_eq!(
        (while_staged, after_abandon),
        (STAGED_CHUNK_BYTES, NOTHING_USED)
    );
    assert_eq!(leftovers, Vec::<String>::new());
    let finished = {
        let mut write = results.begin(ResultSource::tool(SOURCE_TOOL));
        write.append(STAGED_CHUNK);
        write.finish(Completeness::Unknown)
    };
    assert_eq!(
        (
            finished.form,
            finished.observed_bytes,
            finished.completeness
        ),
        (RetainedForm::Stored, None, Completeness::Unknown)
    );
}
