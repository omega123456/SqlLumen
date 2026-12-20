use std::fs;

use serde_json::json;
use sqllumen_lib::ai::tool_results::storage::EntryAccess;
use sqllumen_lib::ai::tool_results::{
    ChatResults, Completeness, RESPONSE_LIMIT_BYTES, ResultFormat, ResultReference, RetainedForm,
};

use super::{document, fixture, fixture_text, store, store_fixture};

const SMALL_TEXT: &str = "shop.deliveries.status (varchar 32)";
const EURO: &str = "€";
const LARGE_EURO_COUNT: usize = 4_000;
const PREVIEW_HEAD_CHARACTERS: usize = 213;
const PREVIEW_TAIL_CHARACTERS: usize = 106;
const TAIL: &str = "tail";
const SINGLE_LINE: u64 = 1;
const KEPT_BYTES: u64 = 4;
const PERMISSION_BITS: u32 = 0o777;
const SHARED_MODE: u32 = 0o777;

#[test]
fn small_text_is_inline_and_large_text_is_stored_with_a_preview() {
    let fixture_store = store_fixture();
    let large = EURO.repeat(LARGE_EURO_COUNT);

    let inline = store(&fixture_store.results, SMALL_TEXT);
    let stored = store(&fixture_store.results, &large);

    assert_eq!(json!(inline), fixture("inlineResult"));
    assert_eq!(stored.form, RetainedForm::Stored);
    assert_eq!(
        stored.preview,
        fixture_text("largeTextPreview")
            .replace("{head}", &EURO.repeat(PREVIEW_HEAD_CHARACTERS))
            .replace("{tail}", &EURO.repeat(PREVIEW_TAIL_CHARACTERS))
    );
    let EntryAccess::Ready { path, entry } = fixture_store
        .store
        .access(stored.reference.as_ref().expect("reference"))
    else {
        panic!("stored entry is readable");
    };
    assert_eq!(fs::read_to_string(path).expect("stored text"), large);
    assert_eq!(
        (entry.retained_bytes, entry.line_count, entry.format),
        (stored.retained_bytes, SINGLE_LINE, ResultFormat::Text)
    );
}

#[test]
fn a_response_over_its_limit_keeps_the_longest_utf8_prefix() {
    let fixture_store = store_fixture();
    let filler_bytes = usize::try_from(RESPONSE_LIMIT_BYTES).expect("limit fits") - 1;
    let oversized = format!("{}{EURO}{TAIL}", "a".repeat(filler_bytes));

    let stored = store(&fixture_store.results, &oversized);

    let sizes = json!({
        "form": stored.form,
        "retained": stored.retained_bytes,
        "observed": stored.observed_bytes,
        "truncated": stored.truncated,
        "completeness": stored.completeness,
        "message": stored.message,
    });
    assert_eq!(sizes, fixture("truncatedResponse"));
}

#[test]
fn unavailable_storage_never_falls_back_to_large_inline_text() {
    let unavailable = ChatResults::unavailable();

    let small = store(&unavailable, SMALL_TEXT);
    let large = store(&unavailable, &document());

    assert_eq!(small.form, RetainedForm::Inline);
    assert_eq!(json!(large), fixture("unavailableLargeResult"));
}

#[test]
fn closing_a_chat_wins_over_a_late_publication() {
    let fixture_store = store_fixture();
    let earlier = store(&fixture_store.results, &document());
    let mut late = fixture_store
        .results
        .begin(sqllumen_lib::ai::tool_results::ResultSource::tool(
            super::SOURCE_TOOL,
        ));
    late.append(&document());

    fixture_store.results.close();
    let published = late.finish(Completeness::Complete);

    assert_eq!(
        json!({ "form": published.form, "message": published.message, "reference": published.reference }),
        fixture("closedChatPublication")
    );
    assert_eq!(
        fixture_store
            .store
            .access(earlier.reference.as_ref().expect("reference")),
        EntryAccess::Unavailable
    );
    assert!(!fixture_store.store.directory().exists());
}

#[test]
fn files_removed_by_the_operating_system_are_unavailable_not_refetched() {
    let fixture_store = store_fixture();
    let stored = store(&fixture_store.results, &document());
    let reference = stored.reference.clone().expect("reference");
    let EntryAccess::Ready { path, .. } = fixture_store.store.access(&reference) else {
        panic!("stored entry is readable");
    };

    fs::remove_file(path).expect("simulated cleanup");

    assert_eq!(
        fixture_store.store.access(&reference),
        EntryAccess::Unavailable
    );
    assert_eq!(
        fixture_store.store.access(&ResultReference::generate()),
        EntryAccess::Unknown
    );
}

#[test]
fn references_are_opaque_tokens() {
    let generated = ResultReference::generate();

    let parsed = ResultReference::parse(generated.as_str());
    let path_like = ResultReference::parse("../../etc/passwd");
    let wrong_length = ResultReference::parse("res_1234");

    assert_eq!(parsed, Some(generated));
    assert_eq!((path_like, wrong_length), (None, None));
}

#[cfg(unix)]
#[test]
fn private_directories_and_files_are_owner_only() {
    assert_private_storage(store_fixture());
}

#[cfg(unix)]
#[test]
fn existing_0755_application_directory_becomes_private_before_large_results_are_stored() {
    use std::os::unix::fs::PermissionsExt;
    const LEGACY_MODE: u32 = 0o755;
    let base = tempfile::tempdir().expect("temporary base");
    let application = base.path().join("sqllumen");
    fs::create_dir(&application).expect("existing application directory");
    fs::set_permissions(&application, fs::Permissions::from_mode(LEGACY_MODE))
        .expect("permissions");

    assert_private_storage(super::store_fixture_in(base));
}

#[cfg(unix)]
fn assert_private_storage(fixture_store: super::StoreFixture) {
    use std::os::unix::fs::PermissionsExt;
    let text = document();
    let stored = store(&fixture_store.results, &text);
    let EntryAccess::Ready { path, .. } = fixture_store
        .store
        .access(stored.reference.as_ref().expect("reference"))
    else {
        panic!("stored entry is readable");
    };
    let application = fixture_store.base.path().join("sqllumen");
    let mode_of = |target: &std::path::Path| {
        fs::metadata(target).expect("metadata").permissions().mode() & PERMISSION_BITS
    };

    let modes = json!([
        mode_of(&application),
        mode_of(&application.join("assistant")),
        mode_of(fixture_store.root.instance_directory()),
        mode_of(fixture_store.store.directory()),
        mode_of(&path),
    ]);

    assert_eq!(modes, fixture("privateModes"));
    assert_eq!(fs::read_to_string(path).expect("stored document"), text);
}

#[cfg(unix)]
#[test]
fn shared_or_redirected_parents_are_refused() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let shared_base = tempfile::tempdir().expect("base");
    let shared = shared_base.path().join("sqllumen");
    fs::create_dir(&shared).expect("shared directory");
    fs::set_permissions(&shared, fs::Permissions::from_mode(SHARED_MODE)).expect("permissions");
    let redirected_base = tempfile::tempdir().expect("base");
    let elsewhere = tempfile::tempdir().expect("target");
    symlink(elsewhere.path(), redirected_base.path().join("sqllumen")).expect("symlink");

    let shared_error = sqllumen_lib::ai::tool_results::ResultRoot::open(shared_base.path()).err();
    let redirected_error =
        sqllumen_lib::ai::tool_results::ResultRoot::open(redirected_base.path()).err();

    let errors = json!([
        shared_error.map(|error| error.to_string()),
        redirected_error.map(|error| error.to_string())
    ]);
    assert_eq!(errors, fixture("unsafeDirectoryErrors"));
}

#[test]
fn writes_after_close_and_missing_directories_fail_cleanly() {
    let fixture_store = store_fixture();
    let mut staged =
        fixture_store
            .results
            .begin(sqllumen_lib::ai::tool_results::ResultSource::tool(
                super::SOURCE_TOOL,
            ));
    staged.append("kept");
    let staged_reference = staged.reference().clone();
    let staged_bytes = staged.written_bytes();
    drop(staged);
    fixture_store.results.close();

    let after_close = fixture_store
        .results
        .begin(sqllumen_lib::ai::tool_results::ResultSource::tool(
            super::SOURCE_TOOL,
        ))
        .finish(Completeness::Complete);
    std::fs::remove_dir_all(fixture_store.root.instance_directory()).expect("simulated cleanup");
    let missing_instance = fixture_store.root.create_chat_store().err();
    let missing_file = sqllumen_lib::ai::tool_results::inspect::read_byte_window(
        &fixture_store.base.path().join("missing.txt"),
        sqllumen_lib::ai::tool_results::inspect::ByteRange {
            start_byte: 0,
            end_byte: 1,
        },
        1,
    );

    assert!(ResultReference::parse(staged_reference.as_str()).is_some());
    assert_eq!(staged_bytes, KEPT_BYTES);
    assert_eq!(
        json!({ "form": after_close.form, "message": after_close.message }),
        fixture("writeAfterClose")
    );
    assert_eq!(
        missing_instance.map(|error| error.to_string()),
        Some(fixture_text("missingInstanceError"))
    );
    assert_eq!(
        missing_file,
        Err(sqllumen_lib::ai::tool_results::inspect::InspectError::Unavailable)
    );
}
