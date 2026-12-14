use serde_json::{Value, json};
use sqllumen_lib::ai::provider::ProviderErrorKind;
use sqllumen_lib::ai::types::AiTransport;
use tokio_util::sync::CancellationToken;
use wiremock::{MockServer, ResponseTemplate};

use super::chat::conversation_with_tool_round;
use super::{
    RESPONSES_TRANSPORT, RoundCall, chat_sse, fixture, http_settings, output_json, request_bodies,
    request_paths, responses_sse, run_question, run_round,
};
use crate::common::mock_http::{
    CHAT_COMPLETIONS_PATH, RESPONSES_PATH, event_stream_response, mount_sse, post_route,
};

const NOT_FOUND_STATUS: u16 = 404;
const BAD_REQUEST_STATUS: u16 = 400;
const REASONING_FIELD_REJECTION: &str = "unknown field `reasoning`";
const FAILURE_MESSAGE: &str = "model overloaded";
const NO_CHAT_REQUESTS: u64 = 0;
const SERVER_ERROR_STATUS: u16 = 503;
const GENERIC_REJECTION: &str = "temperature must be positive";

#[tokio::test]
async fn responses_stream_assembles_function_calls_and_text() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        RESPONSES_PATH,
        &responses_sse(&fixture("responsesToolEvents")),
    )
    .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    let output = run.result.expect("responses round succeeds");
    assert_eq!(output_json(&output), fixture("expectedResponsesToolOutput"));
    assert_eq!(output.transport, AiTransport::Responses);
    assert_eq!(run.text_deltas, vec!["Checking".to_string()]);
    let body = &request_bodies(&server).await[0];
    assert_eq!(body["store"], json!(false));
    assert_eq!(body.get("previous_response_id"), None);
    assert_eq!(
        body["reasoning"],
        json!({ "effort": "medium", "summary": "auto" })
    );
}

#[tokio::test]
async fn responses_completion_output_supplies_calls_and_text() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        RESPONSES_PATH,
        &responses_sse(&fixture("responsesCompletedOnlyEvents")),
    )
    .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    let output = run.result.expect("completes");
    assert_eq!(
        output_json(&output),
        fixture("expectedResponsesCompletedOnlyOutput")
    );
}

#[tokio::test]
async fn responses_input_carries_function_calls_and_outputs() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        RESPONSES_PATH,
        &responses_sse(&fixture("responsesToolEvents")),
    )
    .await;
    let request = conversation_with_tool_round();

    let run = run_round(RoundCall {
        settings: http_settings(&server, RESPONSES_TRANSPORT),
        request: &request,
        cancellation: CancellationToken::new(),
    })
    .await;

    run.result.expect("round succeeds");
    assert_eq!(
        request_bodies(&server).await[0]["input"],
        fixture("expectedResponsesInput")
    );
}

#[tokio::test]
async fn missing_responses_endpoint_falls_back_to_chat_once() {
    let server = MockServer::start().await;
    post_route(RESPONSES_PATH)
        .respond_with(ResponseTemplate::new(NOT_FOUND_STATUS))
        .mount(&server)
        .await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("fallbackChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    let output = run.result.expect("fallback succeeds");
    assert_eq!(output.transport, AiTransport::ChatCompletions);
    assert_eq!(output.text, "From chat.");
    let paths = request_paths(&server).await;
    assert_eq!(
        paths,
        vec![RESPONSES_PATH, RESPONSES_PATH, CHAT_COMPLETIONS_PATH]
    );
}

#[tokio::test]
async fn chat_shaped_responses_stream_falls_back_before_output() {
    let server = MockServer::start().await;
    let payload = json!([fixture("chatStylePayload")]);
    mount_sse(
        &server,
        RESPONSES_PATH,
        &format!("data: {}\n\n", payload[0]),
    )
    .await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("fallbackChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    assert_eq!(
        run.result.expect("falls back").transport,
        AiTransport::ChatCompletions
    );
    assert_eq!(
        request_paths(&server).await,
        vec![RESPONSES_PATH, CHAT_COMPLETIONS_PATH]
    );
}

#[tokio::test]
async fn interrupted_responses_stream_after_output_does_not_fall_back() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        RESPONSES_PATH,
        &responses_sse(&fixture("responsesInterruptedEvents")),
    )
    .await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(event_stream_response(&chat_sse(&fixture("fallbackChunks"))))
        .expect(NO_CHAT_REQUESTS)
        .mount(&server)
        .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    assert_eq!(
        run.result.expect_err("interrupted").kind,
        ProviderErrorKind::InvalidResponse
    );
    assert_eq!(run.text_deltas, vec!["Partial".to_string()]);
    assert_eq!(request_paths(&server).await, vec![RESPONSES_PATH]);
}

#[tokio::test]
async fn responses_failure_event_reports_the_message() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        RESPONSES_PATH,
        &responses_sse(&fixture("responsesFailureEvents")),
    )
    .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    let error = run.result.expect_err("fails");
    assert_eq!(error.kind, ProviderErrorKind::InvalidResponse);
    assert_eq!(error.detail, FAILURE_MESSAGE);
    assert_eq!(request_paths(&server).await, vec![RESPONSES_PATH]);
}

#[tokio::test]
async fn rejected_reasoning_config_is_retried_without_it() {
    let server = MockServer::start().await;
    post_route(RESPONSES_PATH)
        .respond_with(
            ResponseTemplate::new(BAD_REQUEST_STATUS).set_body_string(REASONING_FIELD_REJECTION),
        )
        .up_to_n_times(1)
        .mount(&server)
        .await;
    mount_sse(
        &server,
        RESPONSES_PATH,
        &responses_sse(&fixture("responsesToolEvents")),
    )
    .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    run.result.expect("retry succeeds");
    let bodies: Vec<Option<Value>> = request_bodies(&server)
        .await
        .iter()
        .map(|body| body.get("reasoning").cloned())
        .collect();
    assert_eq!(
        bodies,
        vec![Some(json!({ "effort": "medium", "summary": "auto" })), None]
    );
}

#[tokio::test]
async fn generic_bad_requests_are_final_and_server_errors_fall_back() {
    let rejecting = MockServer::start().await;
    post_route(RESPONSES_PATH)
        .respond_with(ResponseTemplate::new(BAD_REQUEST_STATUS).set_body_string(GENERIC_REJECTION))
        .mount(&rejecting)
        .await;
    let failing = MockServer::start().await;
    post_route(RESPONSES_PATH)
        .respond_with(ResponseTemplate::new(SERVER_ERROR_STATUS))
        .mount(&failing)
        .await;
    mount_sse(
        &failing,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("fallbackChunks")),
    )
    .await;

    let rejected = run_question(http_settings(&rejecting, RESPONSES_TRANSPORT)).await;
    let recovered = run_question(http_settings(&failing, RESPONSES_TRANSPORT)).await;

    assert_eq!(
        rejected.result.expect_err("final").kind,
        ProviderErrorKind::InvalidResponse
    );
    assert_eq!(request_paths(&rejecting).await, vec![RESPONSES_PATH]);
    assert_eq!(
        recovered.result.expect("fallback").transport,
        AiTransport::ChatCompletions
    );
    assert_eq!(
        request_paths(&failing).await,
        vec![RESPONSES_PATH, CHAT_COMPLETIONS_PATH]
    );
}

#[tokio::test]
async fn failure_events_report_their_messages_and_bad_json_is_invalid() {
    for case in fixture("responsesFailureCases").as_array().expect("cases") {
        let server = MockServer::start().await;
        mount_sse(
            &server,
            RESPONSES_PATH,
            &format!("data: {}\n\n", case["data"]),
        )
        .await;

        let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

        assert_eq!(
            json!(run.result.expect_err("fails").detail),
            case["message"]
        );
    }
    let server = MockServer::start().await;
    mount_sse(
        &server,
        RESPONSES_PATH,
        "event: response.created\ndata: {broken\n\n",
    )
    .await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("fallbackChunks")),
    )
    .await;

    let run = run_question(http_settings(&server, RESPONSES_TRANSPORT)).await;

    assert_eq!(
        run.result.expect("bad JSON before output falls back").text,
        "From chat."
    );
}
