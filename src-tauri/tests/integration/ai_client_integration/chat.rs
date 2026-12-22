use serde_json::{Value, json};
use sqllumen_lib::ai::provider::{
    ConversationItem, HttpModelProviderFactory, ModelProviderFactory, ProviderErrorKind,
    ReasoningLevel, RoundRequest, Thinking,
};
use tokio_util::sync::CancellationToken;
use wiremock::{MockServer, ResponseTemplate};

use super::{
    RoundCall, chat_sse, chat_sse_without_done, error_kind, fixture, http_settings, output_json,
    question_request, request_bodies, request_paths, run_question, run_round,
    run_round_on_provider, search_tool,
};
use crate::common::ai_fixtures::native_call;
use crate::common::mock_http::{
    API_BASE_PATH, CHAT_COMPLETIONS_PATH, event_stream_response, mount_sse, post_route,
    unreachable_endpoint,
};

const BAD_REQUEST_STATUS: u16 = 400;
const UNKNOWN_FIELD_ERROR: &str = "unknown field `enable_thinking`";
const CONTEXT_EXCEEDED_ERROR: &str = "maximum context length exceeded";

fn medium_thinking() -> Thinking {
    Thinking::from_level(ReasoningLevel::Medium, None)
}

#[tokio::test]
async fn chat_stream_assembles_native_tool_call_deltas() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("chatToolCallChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, Thinking::OFF)).await;

    let output = run.result.expect("tool round succeeds");
    assert_eq!(output_json(&output), fixture("expectedChatToolOutput"));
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

    let run = run_question(http_settings(&server, medium_thinking())).await;

    let output = run.result.expect("text round succeeds");
    assert_eq!(output.tool_calls, Vec::new());
    assert_eq!(json!(run.text_deltas), fixture("expectedChatTextDeltas"));
    assert_eq!(
        json!(run.thinking_deltas),
        fixture("expectedReasoningDeltas")
    );
    assert_eq!(output.thinking, run.thinking_deltas.concat());
    assert_eq!(json!(output.text), fixture("expectedChatText"));
    assert_eq!(
        json!(output.prompt_tokens),
        fixture("expectedChatTextPromptTokens")
    );
}

async fn finished_thinking(chunks_key: &str) -> String {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture(chunks_key)),
    )
    .await;
    let run = run_question(http_settings(&server, medium_thinking())).await;
    run.result.expect("text round succeeds").thinking
}

#[tokio::test]
async fn whitespace_only_reasoning_finishes_empty_and_paragraph_breaks_survive() {
    assert_eq!(finished_thinking("whitespaceReasoningChunks").await, "");
    assert_eq!(
        json!(finished_thinking("paragraphReasoningChunks").await),
        fixture("expectedParagraphReasoning")
    );
}

#[tokio::test]
async fn text_that_looks_like_a_tool_call_stays_text() {
    let server = MockServer::start().await;
    let lookalike = fixture("toolCallLookalikeText");
    let chunks =
        json!([{ "choices": [{ "delta": { "content": lookalike }, "finish_reason": "stop" }] }]);
    mount_sse(&server, CHAT_COMPLETIONS_PATH, &chat_sse(&chunks)).await;

    let run = run_question(http_settings(&server, Thinking::OFF)).await;

    let output = run.result.expect("text round succeeds");
    assert_eq!(output.tool_calls, Vec::new());
    assert_eq!(json!(output.text), lookalike);
}

#[tokio::test]
async fn malformed_native_tool_calls_are_rejected() {
    for case in fixture("malformedChatStreams").as_array().expect("cases") {
        let server = MockServer::start().await;
        mount_sse(&server, CHAT_COMPLETIONS_PATH, &chat_sse(&case["chunks"])).await;

        let run = run_question(http_settings(&server, Thinking::OFF)).await;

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

    let run = run_question(http_settings(&server, Thinking::OFF)).await;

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

    let run = run_question(http_settings(&server, Thinking::OFF)).await;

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

        let run = run_question(http_settings(&server, Thinking::OFF)).await;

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
        settings: http_settings(&server, Thinking::OFF),
        request: &request,
        cancellation: CancellationToken::new(),
    })
    .await;

    run.result.expect("round succeeds");
    assert_eq!(
        request_bodies(&server).await[0]["messages"],
        fixture("expectedChatMessages")
    );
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

#[tokio::test]
async fn disabled_reasoning_sends_off_fields_and_suppresses_thinking_deltas() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("chatTextChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, Thinking::OFF)).await;

    assert_eq!(run.thinking_deltas, Vec::<String>::new());
    assert_eq!(run.result.expect("text round succeeds").thinking, "");
    let body = &request_bodies(&server).await[0];
    assert_eq!(body["reasoning_effort"], json!("none"));
    assert_eq!(body["enable_thinking"], json!(false));
    assert_eq!(
        body["chat_template_kwargs"],
        json!({ "enable_thinking": false, "thinking": false, "reasoning": false })
    );
    assert_eq!(
        body["messages"][1]["content"],
        json!("Where is shipment status stored?")
    );
}

#[tokio::test]
async fn bad_requests_drop_stream_usage_then_step_down_reasoning_and_both_stick() {
    let server = MockServer::start().await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(BAD_REQUEST_STATUS).set_body_string(UNKNOWN_FIELD_ERROR),
        )
        .up_to_n_times(2)
        .mount(&server)
        .await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(event_stream_response(&chat_sse(&fixture("chatTextChunks"))))
        .mount(&server)
        .await;

    let provider = HttpModelProviderFactory::new()
        .expect("factory builds")
        .create(&http_settings(&server, medium_thinking()));
    let request = question_request();
    let cancellation = CancellationToken::new();

    let first = run_round_on_provider(provider.as_ref(), &request, &cancellation).await;
    let second = run_round_on_provider(provider.as_ref(), &request, &cancellation).await;

    first
        .result
        .expect("first round succeeds after both fallbacks");
    second
        .result
        .expect("second round reuses both fallbacks without 400");
    let bodies = request_bodies(&server).await;
    let sent_fields: Vec<Value> = bodies
        .iter()
        .map(|body| {
            json!({
                "streamOptions": body.get("stream_options"),
                "enableThinking": body.get("enable_thinking"),
                "reasoningEffort": body.get("reasoning_effort"),
            })
        })
        .collect();
    assert_eq!(json!(sent_fields), fixture("fallbackRequestFields"));
}

#[tokio::test]
async fn xhigh_steps_down_to_widely_supported_tier_first() {
    let server = MockServer::start().await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(BAD_REQUEST_STATUS).set_body_string("invalid reasoning_effort"),
        )
        .up_to_n_times(2)
        .mount(&server)
        .await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(event_stream_response(&chat_sse(&fixture("chatTextChunks"))))
        .mount(&server)
        .await;

    let xhigh = Thinking::from_level(ReasoningLevel::Xhigh, None);
    let run = run_question(http_settings(&server, xhigh)).await;

    run.result.expect("xhigh step-down succeeds");
    let bodies = request_bodies(&server).await;
    assert_eq!(bodies.len(), 3);
    assert_eq!(bodies[1]["reasoning_effort"], json!("xhigh"));
    assert_eq!(bodies[2]["reasoning_effort"], json!("high"));
    assert_eq!(bodies[2]["enable_thinking"], json!(true));
}

#[tokio::test]
async fn context_exceeded_bad_request_does_not_step_down() {
    let server = MockServer::start().await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(BAD_REQUEST_STATUS).set_body_string(CONTEXT_EXCEEDED_ERROR),
        )
        .mount(&server)
        .await;

    let run = run_question(http_settings(&server, medium_thinking())).await;

    assert_eq!(
        run.result.expect_err("fails immediately").kind,
        ProviderErrorKind::ContextExceeded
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
        settings: http_settings(&server, Thinking::OFF),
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

    let run = run_question(http_settings(&server, Thinking::OFF)).await;

    let output = run.result.expect("tool round succeeds");
    assert_eq!(output_json(&output), fixture("expectedUnindexedToolOutput"));
}

#[tokio::test]
async fn calls_that_share_an_index_are_separated_by_identity() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("sharedIndexToolChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, Thinking::OFF)).await;

    let output = run.result.expect("tool round succeeds");
    assert_eq!(
        output_json(&output),
        fixture("expectedSharedIndexToolOutput")
    );
    assert!(!output.reached_output_limit);
}

#[tokio::test]
async fn output_limit_is_reported_and_drops_cut_off_tool_calls() {
    for case in fixture("outputLimitStreams").as_array().expect("cases") {
        let server = MockServer::start().await;
        mount_sse(&server, CHAT_COMPLETIONS_PATH, &chat_sse(&case["chunks"])).await;

        let run = run_question(http_settings(&server, Thinking::OFF)).await;

        let output = run.result.expect("a cut-off round is not an error");
        assert!(output.reached_output_limit, "{}", case["name"]);
        assert_eq!(output_json(&output), case["output"], "{}", case["name"]);
    }
}

#[tokio::test]
async fn errors_inside_the_stream_are_classified_and_null_errors_are_ignored() {
    for case in fixture("streamErrors").as_array().expect("errors") {
        let server = MockServer::start().await;
        mount_sse(&server, CHAT_COMPLETIONS_PATH, &chat_sse(&json!([case]))).await;

        let run = run_question(http_settings(&server, Thinking::OFF)).await;

        let error = run.result.expect_err("stream error fails the round");
        assert_eq!(error_kind(&error), case["kind"]);
        assert_eq!(json!(error.detail), case["detail"]);
    }

    let server = MockServer::start().await;
    let healthy = json!([{
        "error": null,
        "choices": [{ "delta": { "content": "Hello" }, "finish_reason": "stop" }],
    }]);
    mount_sse(&server, CHAT_COMPLETIONS_PATH, &chat_sse(&healthy)).await;
    let run = run_question(http_settings(&server, Thinking::OFF)).await;
    assert_eq!(run.result.expect("null error is ignored").text, "Hello");
}

#[tokio::test]
async fn invalid_stream_json_and_unreachable_endpoints_fail() {
    let server = MockServer::start().await;
    mount_sse(&server, CHAT_COMPLETIONS_PATH, "data: {not json}\n\n").await;
    let mut unreachable = http_settings(&server, Thinking::OFF);
    unreachable.endpoint = unreachable_endpoint(API_BASE_PATH);

    let invalid = run_question(http_settings(&server, Thinking::OFF)).await;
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
