use super::*;
use sqllumen_lib::ai::tool_results::{
    CHAT_LIMIT_BYTES, Completeness, RESPONSE_LIMIT_BYTES, ResultRoot, RetainedForm,
    inspect::{InspectTarget, SearchMode, SearchQuery, search},
};

const PREVIEW_HEAD_BYTES: usize = 640;
const PREVIEW_TAIL_BYTES: usize = 320;

fn expected_preview(key: &str, head: &str, tail: &str) -> String {
    text(&RESULTS[key])
        .replace("{head}", head)
        .replace("{tail}", tail)
}

pub(super) fn response(request: &Value, mode: &str) -> Reply {
    let mut reply = Reply::rpc(request, &TRANSPORT["call"]);
    let unit = text(&RESULTS["unit"]);
    let size = INLINE_LIMIT_BYTES + 1;
    let content = match mode {
        "oversized_text" => {
            let prefix = usize::try_from(RESPONSE_LIMIT_BYTES - 1).unwrap();
            let body = unit.repeat(prefix) + &text(&RESULTS["wide"]);
            reply.content = reply.content.replace(&text(&TRANSPORT["found"]), &body);
            return reply;
        }
        "stored" => unit.repeat(size) + &text(&RESULTS["suffix"]),
        "partial" => unit.repeat(size) + &text(&RESULTS["wide"]),
        "mixed" => {
            return Reply::rpc(
                request,
                &json!({"content":[TRANSPORT["call"]["content"][0],RESULTS["nonText"]]}),
            );
        }
        _ => {
            let extra = usize::from(mode == "large_json");
            let padding = FRAME + extra - reply.content.len();
            reply.content.push_str(&" ".repeat(padding));
            return reply;
        }
    };
    Reply::rpc(
        request,
        &json!({"content":[{"type":"text","text":content}]}),
    )
}

#[tokio::test]
async fn disable_invalidates_waiters_but_active_calls_complete() {
    let fixture = Fixture::connected().await;
    let chat = &fixture.chat;
    let owner = &fixture.owner;
    fixture.remote.mode("blocked");
    let invocation = chat.call(owner).await;
    let envelope = call_envelope(
        &text(&TRANSPORT["name"]),
        &text(&CATALOGUE["tool"]["name"]),
        &CATALOGUE["other"],
    );
    let waiting = chat.invocation(owner, (CALL, &envelope));
    let active = tokio::spawn(owner.execute(invocation));
    tokio::time::timeout(WAIT, fixture.remote.accepted.notified())
        .await
        .unwrap();
    let mut queued = owner.execute(waiting);
    assert!(futures::poll!(&mut queued).is_pending());
    fixture.disable_lookup();
    assert_eq!(
        queued.await,
        ToolOutcome::ended(ToolStatus::Invalidated, text(&TRANSPORT["invalid"]))
    );
    owner.enable(fixture.id, false).unwrap();
    fixture.remote.release.notify_one();
    let ToolPayload::Recorded(record) = active.await.unwrap().payload else {
        panic!("missing active result")
    };
    assert_eq!(record.inline_text, Some(text(&TRANSPORT["found"])));
    assert_eq!(chat.names(owner), Vec::<String>::new());
}

#[tokio::test]
async fn earlier_evidence_is_searchable_after_disable() {
    let mut fixture = Fixture::connected().await;
    let directory = tempfile::tempdir().unwrap();
    let root = ResultRoot::open(directory.path()).unwrap();
    let store = root.create_chat_store().unwrap();
    fixture.chat.results = ChatResults::new(store.clone());
    fixture.remote.mode("stored");
    let outcome = fixture
        .owner
        .execute(fixture.chat.call(&fixture.owner).await)
        .await;
    let ToolPayload::Recorded(record) = outcome.payload else {
        panic!("missing stored result")
    };
    fixture.owner.enable(fixture.id, false).unwrap();
    assert_eq!(record.form, RetainedForm::Stored);
    assert_eq!(record.inline_text, None);
    let unit = text(&RESULTS["unit"]);
    assert_eq!(
        record.preview,
        expected_preview("storedPreview", &unit.repeat(PREVIEW_HEAD_BYTES), "")
    );
    let reference = record.reference.unwrap();
    let target = InspectTarget {
        store: &store,
        reference: &reference,
        max_bytes: INLINE_LIMIT_BYTES,
    };
    let needle = text(&RESULTS["needle"]);
    let query = SearchQuery {
        query: &needle,
        mode: SearchMode::Literal,
        max_matches: 1,
        context_lines: 0,
        all_terms: &[],
        count_only: false,
    };
    let found = search(&target, &query).unwrap();
    assert_eq!(found.text, text(&RESULTS["search"]));
    assert_eq!(found.evidence, vec![text(&RESULTS["match"])]);
}

#[tokio::test]
async fn concurrent_reservation_leaves_only_a_complete_utf8_prefix() {
    let mut fixture = Fixture::connected().await;
    let directory = tempfile::tempdir().unwrap();
    let root = ResultRoot::open(directory.path()).unwrap();
    let store = root.create_chat_store().unwrap();
    fixture.chat.results = ChatResults::new(store.clone());
    let prefix = u64::try_from(INLINE_LIMIT_BYTES + 1).unwrap();
    let remaining = prefix + 1;
    let reserved = CHAT_LIMIT_BYTES - remaining;
    let _reservation = store.reserve(reserved);
    fixture.remote.mode("partial");
    let outcome = fixture
        .owner
        .execute(fixture.chat.call(&fixture.owner).await)
        .await;
    let ToolPayload::Recorded(record) = outcome.payload else {
        panic!("missing prefix")
    };
    assert_eq!(record.completeness, Completeness::Incomplete);
    assert!(record.truncated);
    assert_eq!(record.retained_bytes, prefix);
    assert_eq!(
        record.observed_bytes,
        Some(prefix + u64::try_from(text(&RESULTS["wide"]).len()).unwrap())
    );
    store.release(reserved);
}

#[tokio::test]
async fn valid_oversized_text_retains_a_marked_unicode_prefix() {
    let mut fixture = Fixture::connected().await;
    let directory = tempfile::tempdir().unwrap();
    let root = ResultRoot::open(directory.path()).unwrap();
    fixture.chat.results = ChatResults::new(root.create_chat_store().unwrap());
    fixture.remote.mode("oversized_text");
    let invocation = fixture.chat.call(&fixture.owner).await;
    let result = fixture.owner.execute(invocation).await;
    let ToolPayload::Recorded(record) = result.payload else {
        panic!("expected retained prefix")
    };
    let prefix = RESPONSE_LIMIT_BYTES - 1;
    let observed = prefix + u64::try_from(text(&RESULTS["wide"]).len()).unwrap();
    assert_eq!(record.observed_bytes, Some(observed));
    assert_eq!(record.retained_bytes, prefix);
    assert_eq!(record.completeness, Completeness::Incomplete);
    let unit = text(&RESULTS["unit"]);
    assert_eq!(
        record.preview,
        expected_preview(
            "oversizedPreview",
            &unit.repeat(PREVIEW_HEAD_BYTES),
            &unit.repeat(PREVIEW_TAIL_BYTES)
        )
    );
    assert!(record.truncated);
}

#[tokio::test]
async fn exact_wire_limit_and_non_text_omissions() {
    let mut fixture = Fixture::connected().await;
    for mode in ["boundary", "mixed"] {
        fixture.chat.turn = TurnId::generate();
        fixture.remote.mode(mode);
        let outcome = fixture
            .owner
            .execute(fixture.chat.call(&fixture.owner).await)
            .await;
        assert_inline(outcome, mode);
    }
}

pub(super) fn assert_inline(outcome: ToolOutcome, mode: &str) {
    let ToolPayload::Recorded(record) = outcome.payload else {
        panic!("missing inline result")
    };
    assert_eq!(record.inline_text, Some(text(&TRANSPORT["found"])));
    if mode == "mixed" {
        assert_eq!(outcome.message, Some(text(&RESULTS["omission"])));
        assert_eq!(record.completeness, Completeness::Incomplete);
        return;
    }
    assert_eq!(record.completeness, Completeness::Complete);
    assert_eq!(outcome.message, None);
}

#[test]
fn remote_tool_argument_validator_enforces_schema_constraints() {
    use sqllumen_lib::ai::mcp::validate_arguments;

    let schema = json!({
        "type": "object",
        "title": "Lookup",
        "additionalProperties": false,
        "required": ["tags", "count", "ratio", "active", "note", "kind", "version", "empty"],
        "properties": {
            "tags": {"type": "array", "minItems": 1, "maxItems": 2, "items": {"type": "string", "minLength": 2, "maxLength": 5}},
            "count": {"type": "integer", "minimum": 1, "maximum": 10},
            "ratio": {"type": "number", "minimum": 0.5, "maximum": 1.5},
            "active": {"type": "boolean"},
            "note": {"type": "string"},
            "kind": {"enum": ["a", "b"]},
            "version": {"const": 2},
            "empty": {"type": "null"}
        }
    });
    let valid = json!({
        "tags": ["ab", "cde"],
        "count": 5,
        "ratio": 1.0,
        "active": true,
        "note": "ok",
        "kind": "a",
        "version": 2,
        "empty": null
    });
    assert!(validate_arguments(&schema, &valid).is_ok());

    let invalid_values = [
        (
            schema.clone(),
            json!({"tags": [], "count": 5, "ratio": 1.0, "active": true, "note": "ok", "kind": "a", "version": 2, "empty": null}),
        ),
        (
            schema.clone(),
            json!({"tags": ["a"], "count": 5, "ratio": 1.0, "active": true, "note": "ok", "kind": "a", "version": 2, "empty": null}),
        ),
        (
            schema.clone(),
            json!({"tags": ["ab"], "count": 0, "ratio": 1.0, "active": true, "note": "ok", "kind": "a", "version": 2, "empty": null}),
        ),
        (
            schema,
            json!({"tags": ["ab"], "count": 5, "ratio": 2.0, "active": true, "note": "ok", "kind": "a", "version": 2, "empty": null, "extra": 1}),
        ),
    ];
    for (strict_schema, candidate) in invalid_values {
        assert_eq!(
            validate_arguments(&strict_schema, &candidate),
            Err(McpError::InvalidArguments)
        );
    }
}

#[test]
fn remote_tool_argument_validator_refuses_broken_schemas_and_mismatched_values() {
    use sqllumen_lib::ai::mcp::validate_arguments;

    let refused = [
        (json!("not-object"), json!({})),
        (json!({"type": "unknown"}), json!(1)),
        (json!({"properties": "bad"}), json!({})),
        (json!({"additionalProperties": "bad"}), json!({"extra": 1})),
        (json!({"minLength": "bad"}), json!("ab")),
        (json!({"minimum": "bad"}), json!(1)),
        (json!({"type": ["string", "null"]}), json!(1)),
        (json!({"type": "integer"}), json!(1.5)),
        (
            json!({"additionalProperties": {"type": "string"}}),
            json!({"extra": 1}),
        ),
        (
            json!({"properties": {"legacy": false}}),
            json!({"legacy": 1}),
        ),
        (json!({"items": {"type": "string"}}), json!([1])),
    ];
    for (schema, candidate) in refused {
        assert_eq!(
            validate_arguments(&schema, &candidate),
            Err(McpError::InvalidArguments),
            "{schema} accepts {candidate}"
        );
    }
}

#[test]
fn remote_tool_argument_validator_accepts_everything_the_schema_allows() {
    use sqllumen_lib::ai::mcp::validate_arguments;

    let accepted = [
        (
            json!({"anyOf": [{"required": ["id"]}], "pattern": "^a", "format": "uuid"}),
            json!({}),
        ),
        (json!({"type": ["string", "null"]}), json!(null)),
        (json!({"type": "integer", "enum": [1, 2]}), json!(1.0)),
        (json!({"const": 2}), json!(2.0)),
        (
            json!({"additionalProperties": {"type": "string"}}),
            json!({"extra": "text"}),
        ),
        (
            json!({"properties": {"any": true}, "additionalProperties": false}),
            json!({"any": [1, "two"]}),
        ),
        (
            json!({"patternProperties": {"^x-": {}}, "additionalProperties": false}),
            json!({"x-trace": 1}),
        ),
        (
            json!({
                "minLength": 5, "maxLength": 1, "minItems": 5, "maxItems": 0, "minimum": 9,
                "maximum": 0, "required": ["id"], "properties": {"id": false},
                "additionalProperties": false, "items": false
            }),
            json!(true),
        ),
        (
            json!({"prefixItems": [{"type": "string"}], "items": {"type": "integer"}}),
            json!(["first", 2]),
        ),
        (
            json!({"items": [{"type": "string"}, {"type": "integer"}]}),
            json!(["first", 2]),
        ),
        (json!({"minItems": 1.0}), json!(["one"])),
    ];
    for (schema, candidate) in accepted {
        assert_eq!(
            validate_arguments(&schema, &candidate),
            Ok(()),
            "{schema} refuses {candidate}"
        );
    }
}
