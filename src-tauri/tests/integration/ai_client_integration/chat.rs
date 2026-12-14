use serde_json::{Value, json};
use sqllumen_lib::ai::provider::{ConversationItem, ProviderErrorKind, RoundRequest};
use sqllumen_lib::ai::types::AiTransport;
use tokio_util::sync::CancellationToken;
use wiremock::{MockServer, ResponseTemplate};

use super::{
    CHAT_TRANSPORT, RoundCall, Transport, chat_sse, chat_sse_without_done, error_kind, fixture,
    http_settings, output_json, question_request, request_bodies, request_paths, run_question,
    run_round, search_tool,
};
use crate::common::ai_fixtures::native_call;
use crate::common::mock_http::{
    API_BASE_PATH, CHAT_COMPLETIONS_PATH, event_stream_response, mount_sse, post_route,
    unreachable_endpoint,
};

const REASONING_CHAT_TRANSPORT: Transport = Transport {
    prefer_responses_api: false,
    enable_reasoning: true,
};
const NO_THINK_SUFFIX: &str = "/no_think";
const REASONING_REJECTION: &str = "unknown parameter: reasoning_effort";
const BAD_REQUEST_STATUS: u16 = 400;

#[tokio::test]
async fn chat_stream_assembles_native_tool_call_deltas() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("chatToolCallChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

    let output = run.result.expect("tool round succeeds");
    assert_eq!(output_json(&output), fixture("expectedChatToolOutput"));
    assert_eq!(output.transport, AiTransport::ChatCompletions);
    let bodies = request_bodies(&server).await;
    assert_eq!(bodies[0]["tools"], json!([search_tool().chat_json()]));
    assert_eq!(bodies[0]["tool_choice"], json!("auto"));
}

#[tokio::test]
async fn chat_stream_streams_text_and_reasoning_without_tool_calls() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("chatTextChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, REASONING_CHAT_TRANSPORT)).await;

    let output = run.result.expect("text round succeeds");
    assert_eq!(output.tool_calls, Vec::new());
    assert_eq!(json!(run.text_deltas), fixture("expectedChatTextDeltas"));
    assert_eq!(
        json!(run.thinking_deltas),
        fixture("expectedReasoningDeltas")
    );
    assert_eq!(json!(output.text), fixture("expectedChatText"));
}

#[tokio::test]
async fn text_that_looks_like_a_tool_call_stays_text() {
    let server = MockServer::start().await;
    let lookalike = fixture("toolCallLookalikeText");
    let chunks =
        json!([{ "choices": [{ "delta": { "content": lookalike }, "finish_reason": "stop" }] }]);
    mount_sse(&server, CHAT_COMPLETIONS_PATH, &chat_sse(&chunks)).await;

    let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

    let output = run.result.expect("text round succeeds");
    assert_eq!(output.tool_calls, Vec::new());
    assert_eq!(json!(output.text), lookalike);
}

#[tokio::test]
async fn malformed_native_tool_calls_are_rejected() {
    for case in fixture("malformedChatStreams").as_array().expect("cases") {
        let server = MockServer::start().await;
        mount_sse(&server, CHAT_COMPLETIONS_PATH, &chat_sse(&case["chunks"])).await;

        let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

        let error = run.result.expect_err("malformed calls fail");
        assert_eq!(
            error.kind,
            ProviderErrorKind::MalformedToolCall,
            "{}",
            case["name"]
        );
    }
}

#[tokio::test]
async fn chat_stream_that_ends_before_finishing_is_invalid() {
    let server = MockServer::start().await;
    let first_fragment = json!([fixture("chatToolCallChunks")[0]]);
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse_without_done(&first_fragment),
    )
    .await;

    let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

    assert_eq!(
        run.result.expect_err("interrupted").kind,
        ProviderErrorKind::InvalidResponse
    );
}

#[tokio::test]
async fn chat_finish_reason_without_done_marker_completes() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse_without_done(&fixture("chatToolCallChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

    assert_eq!(
        output_json(&run.result.expect("completes")),
        fixture("expectedChatToolOutput")
    );
}

#[tokio::test]
async fn http_failures_are_classified() {
    for failure in fixture("httpFailures").as_array().expect("failures") {
        let server = MockServer::start().await;
        let status =
            u16::try_from(failure["status"].as_u64().expect("status")).expect("u16 status");
        post_route(CHAT_COMPLETIONS_PATH)
            .respond_with(
                ResponseTemplate::new(status)
                    .set_body_string(failure["body"].as_str().unwrap_or_default()),
            )
            .mount(&server)
            .await;

        let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

        assert_eq!(error_kind(&run.result.expect_err("fails")), failure["kind"]);
    }
}

#[tokio::test]
async fn chat_body_carries_tool_calls_and_tool_results() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("chatTextChunks")),
    )
    .await;
    let request = conversation_with_tool_round();

    let run = run_round(RoundCall {
        settings: http_settings(&server, CHAT_TRANSPORT),
        request: &request,
        cancellation: CancellationToken::new(),
    })
    .await;

    run.result.expect("round succeeds");
    let mut messages = request_bodies(&server).await[0]["messages"].clone();
    strip_no_think(&mut messages);
    assert_eq!(messages, fixture("expectedChatMessages"));
}

pub fn conversation_with_tool_round() -> RoundRequest {
    let mut request = question_request();
    request.conversation.push(ConversationItem::Assistant {
        text: Some("Searching.".to_string()),
        tool_calls: vec![native_call(
            "call_a",
            "schema_search",
            json!({ "query": "shipment" }),
        )],
    });
    request.conversation.push(ConversationItem::ToolResult {
        call_id: "call_a".to_string(),
        content: "shop.deliveries.status".to_string(),
    });
    request
}

fn strip_no_think(messages: &mut Value) {
    let Some(items) = messages.as_array_mut() else {
        return;
    };
    for message in items.iter_mut().filter(|message| message["role"] == "user") {
        let content = message["content"].as_str().unwrap_or_default();
        let stripped = content
            .trim_end_matches(NO_THINK_SUFFIX)
            .trim_end()
            .to_string();
        message["content"] = json!(stripped);
    }
}

#[tokio::test]
async fn disabled_reasoning_sends_off_switches_and_no_think() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("chatTextChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

    assert_eq!(run.thinking_deltas, Vec::<String>::new());
    let body = &request_bodies(&server).await[0];
    assert_eq!(body["reasoning_effort"], json!("none"));
    assert_eq!(body["enable_thinking"], json!(false));
    assert_eq!(
        body["chat_template_kwargs"],
        json!({ "enable_thinking": false })
    );
    let last_user = body["messages"][1]["content"].as_str().unwrap_or_default();
    assert!(last_user.ends_with(NO_THINK_SUFFIX));
}

#[tokio::test]
async fn enabled_reasoning_retries_once_without_reasoning_effort() {
    let server = MockServer::start().await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(BAD_REQUEST_STATUS).set_body_string(REASONING_REJECTION),
        )
        .up_to_n_times(1)
        .mount(&server)
        .await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(event_stream_response(&chat_sse(&fixture("chatTextChunks"))))
        .mount(&server)
        .await;

    let run = run_question(http_settings(&server, REASONING_CHAT_TRANSPORT)).await;

    run.result.expect("retry succeeds");
    let bodies = request_bodies(&server).await;
    assert_eq!(
        request_paths(&server).await,
        vec![CHAT_COMPLETIONS_PATH, CHAT_COMPLETIONS_PATH]
    );
    assert_eq!(bodies[0]["reasoning_effort"], json!("medium"));
    assert_eq!(bodies[1].get("reasoning_effort"), None);
}

#[tokio::test]
async fn disabled_reasoning_rejection_is_not_retried() {
    let server = MockServer::start().await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(BAD_REQUEST_STATUS).set_body_string(REASONING_REJECTION),
        )
        .mount(&server)
        .await;

    let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

    assert_eq!(
        run.result.expect_err("fails").kind,
        ProviderErrorKind::InvalidResponse
    );
    assert_eq!(request_paths(&server).await, vec![CHAT_COMPLETIONS_PATH]);
}

#[tokio::test]
async fn cancelled_round_sends_nothing() {
    let server = MockServer::start().await;
    let request = question_request();
    let cancellation = CancellationToken::new();
    cancellation.cancel();

    let run = run_round(RoundCall {
        settings: http_settings(&server, CHAT_TRANSPORT),
        request: &request,
        cancellation,
    })
    .await;

    assert_eq!(
        run.result.expect_err("cancelled").kind,
        ProviderErrorKind::Cancelled
    );
    assert_eq!(request_bodies(&server).await, Vec::<Value>::new());
}

#[tokio::test]
async fn unindexed_fragments_are_assembled_by_call_identity() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("unindexedChatToolChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, CHAT_TRANSPORT)).await;

    let output = run.result.expect("tool round succeeds");
    assert_eq!(output_json(&output), fixture("expectedUnindexedToolOutput"));
}

#[tokio::test]
async fn invalid_stream_json_and_unreachable_endpoints_fail() {
    let server = MockServer::start().await;
    mount_sse(&server, CHAT_COMPLETIONS_PATH, "data: {not json}\n\n").await;
    let mut unreachable = http_settings(&server, CHAT_TRANSPORT);
    unreachable.endpoint = unreachable_endpoint(API_BASE_PATH);

    let invalid = run_question(http_settings(&server, CHAT_TRANSPORT)).await;
    let refused = run_question(unreachable).await;

    assert_eq!(
        invalid.result.expect_err("invalid JSON").kind,
        ProviderErrorKind::InvalidResponse
    );
    assert_eq!(
        refused.result.expect_err("refused").kind,
        ProviderErrorKind::Unreachable
    );
}
