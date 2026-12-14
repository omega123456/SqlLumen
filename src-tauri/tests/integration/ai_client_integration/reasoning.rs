use serde_json::{Map, Value, json};
use sqllumen_lib::ai::provider::reasoning::{
    append_no_think_directive, apply_reasoning_off_compatibility, reasoning_effort_level,
    responses_reasoning_config, should_fallback_from_responses_status,
    should_retry_chat_without_reasoning,
};

use super::fixture;

const DIRECTED_PROMPT: &str = "Explain the join\n\n/no_think";

fn status_of(case: &Value) -> reqwest::StatusCode {
    let code = u16::try_from(case["status"].as_u64().expect("status")).expect("u16 status");
    reqwest::StatusCode::from_u16(code).expect("valid status")
}

#[test]
fn responses_fallback_statuses_match_the_table() {
    for case in fixture("fallbackStatuses").as_array().expect("cases") {
        let body = case["body"].as_str().unwrap_or_default();

        let fallback = should_fallback_from_responses_status(status_of(case), body);

        assert_eq!(json!(fallback), case["fallback"], "{case}");
    }
}

#[test]
fn chat_reasoning_retry_statuses_match_the_table() {
    for case in fixture("reasoningRetryStatuses").as_array().expect("cases") {
        let body = case["body"].as_str().unwrap_or_default();

        let retry = should_retry_chat_without_reasoning(status_of(case), body);

        assert_eq!(json!(retry), case["retry"], "{case}");
    }
}

#[test]
fn no_think_directive_is_appended_once() {
    assert_eq!(
        append_no_think_directive("Explain the join"),
        DIRECTED_PROMPT
    );
    assert_eq!(append_no_think_directive(DIRECTED_PROMPT), DIRECTED_PROMPT);
}

#[test]
fn reasoning_off_compatibility_marks_the_last_user_message() {
    let mut body: Map<String, Value> = serde_json::from_value(json!({
        "messages": [
            { "role": "user", "content": "first" },
            { "role": "assistant", "content": "answer" },
            { "role": "user", "content": "Explain the join" }
        ]
    }))
    .expect("body object");

    apply_reasoning_off_compatibility(&mut body);
    apply_reasoning_off_compatibility(&mut body);

    assert_eq!(
        Value::Object(body),
        json!({
            "messages": [
                { "role": "user", "content": "first" },
                { "role": "assistant", "content": "answer" },
                { "role": "user", "content": DIRECTED_PROMPT }
            ],
            "reasoning_effort": "none",
            "enable_thinking": false,
            "chat_template_kwargs": { "enable_thinking": false }
        })
    );
}

#[test]
fn reasoning_levels_and_responses_config_follow_the_switch() {
    assert_eq!(reasoning_effort_level(true), "medium");
    assert_eq!(reasoning_effort_level(false), "none");
    assert_eq!(
        responses_reasoning_config(true),
        json!({ "effort": "medium", "summary": "auto" })
    );
    assert_eq!(
        responses_reasoning_config(false),
        json!({ "effort": "none" })
    );
}
