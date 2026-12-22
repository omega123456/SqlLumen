use serde_json::json;
use sqllumen_lib::ai::provider::capabilities::{NativeToolSupport, probe_native_tool_support};
use sqllumen_lib::ai::provider::{
    HttpModelProviderFactory, ModelProviderFactory, ProviderError, ProviderErrorKind,
    ReasoningLevel, Thinking,
};
use tokio_util::sync::CancellationToken;
use wiremock::{MockServer, ResponseTemplate};

use super::{chat_sse, fixture, http_settings, request_bodies};
use crate::common::ai_fixtures::{
    ScriptedModel, ScriptedRound, cut_off_round, native_call, probe_round, text_round, tool_round,
};
use crate::common::mock_http::{CHAT_COMPLETIONS_PATH, mount_sse, post_route};

const TOOLS_REJECTED_STATUS: u16 = 400;
const TOOLS_REJECTED_BODY: &str = "tools are not supported by this model";
const TEXT_ONLY_SETUP_ERROR: &str = "The selected model cannot be used by the assistant: The model answered in text instead of returning a native tool call. SqlLumen requires a model with native tool calling.";
const WRONG_CALL_SETUP_ERROR: &str = "The selected model cannot be used by the assistant: The model returned a native tool call that did not match the capability check.";
const UNREACHABLE_DETAIL: &str = "connection refused";
const CUT_OFF_SETUP_ERROR: &str = "SqlLumen could not confirm that the selected model supports native tool calling: The model reached its output limit before it finished the capability check.";
const PROBE_OUTPUT_TOKENS: u32 = 4_096;
const INCONCLUSIVE_SETUP_ERROR: &str = "SqlLumen could not confirm that the selected model supports native tool calling: connection refused";

async fn probe_script(round: ScriptedRound) -> NativeToolSupport {
    let model = ScriptedModel::default();
    model.push(round);
    probe_native_tool_support(&model, &CancellationToken::new()).await
}

#[tokio::test]
async fn native_probe_call_confirms_support() {
    assert_eq!(
        probe_script(probe_round()).await,
        NativeToolSupport::Supported
    );
}

#[tokio::test]
async fn text_only_reply_is_unsupported_with_a_setup_error() {
    let support = probe_script(text_round("I would call sqllumen_capability_probe")).await;

    assert_eq!(
        support.setup_error(),
        Some(TEXT_ONLY_SETUP_ERROR.to_string())
    );
}

#[tokio::test]
async fn wrong_native_call_is_unsupported() {
    let wrong = tool_round(vec![native_call("call_1", "something_else", json!({}))]);

    let ScriptedRound::Reply { tool_calls, .. } = probe_round() else {
        panic!("expected a native probe")
    };
    let duplicate = tool_round([tool_calls.clone(), tool_calls].concat());
    for invalid in [wrong, duplicate] {
        let support = probe_script(invalid).await;
        assert_eq!(
            support.setup_error(),
            Some(WRONG_CALL_SETUP_ERROR.to_string())
        );
    }
}

#[tokio::test]
async fn ambiguous_failures_are_inconclusive_and_cancellation_is_not_an_error() {
    let unreachable = ProviderError::new(ProviderErrorKind::Unreachable, UNREACHABLE_DETAIL);

    let inconclusive = probe_script(ScriptedRound::Fail(unreachable)).await;
    let cancelled = probe_script(ScriptedRound::Fail(ProviderError::cancelled())).await;

    assert_eq!(
        inconclusive.setup_error(),
        Some(INCONCLUSIVE_SETUP_ERROR.to_string())
    );
    let cut_off = probe_script(cut_off_round("Let me think")).await;
    assert_eq!(cut_off.setup_error(), Some(CUT_OFF_SETUP_ERROR.to_string()));
    assert_eq!(cancelled, NativeToolSupport::Cancelled);
    assert_eq!(cancelled.setup_error(), None);
}

#[tokio::test]
async fn http_probe_sends_only_the_inert_tool_and_turns_thinking_off() {
    let server = MockServer::start().await;
    mount_sse(
        &server,
        CHAT_COMPLETIONS_PATH,
        &chat_sse(&fixture("probeChunks")),
    )
    .await;
    let thinking = Thinking::from_level(ReasoningLevel::High, None);
    let provider = HttpModelProviderFactory::new()
        .expect("factory builds")
        .create(&http_settings(&server, thinking));

    let support = probe_native_tool_support(provider.as_ref(), &CancellationToken::new()).await;

    assert_eq!(support, NativeToolSupport::Supported);
    let body = &request_bodies(&server).await[0];
    let sent = json!({ "messages": body["messages"], "tools": body["tools"] });
    assert_eq!(sent, fixture("expectedProbeRequest"));
    assert_eq!(body["max_tokens"], json!(PROBE_OUTPUT_TOKENS));
    assert_eq!(body["reasoning_effort"], json!("none"));
}

#[tokio::test]
async fn http_tool_rejection_is_unsupported() {
    let server = MockServer::start().await;
    post_route(CHAT_COMPLETIONS_PATH)
        .respond_with(
            ResponseTemplate::new(TOOLS_REJECTED_STATUS).set_body_string(TOOLS_REJECTED_BODY),
        )
        .mount(&server)
        .await;
    let provider = HttpModelProviderFactory::new()
        .expect("factory builds")
        .create(&http_settings(&server, Thinking::OFF));

    let support = probe_native_tool_support(provider.as_ref(), &CancellationToken::new()).await;

    assert_eq!(
        support,
        NativeToolSupport::Unsupported {
            reason: format!("HTTP 400 Bad Request: {TOOLS_REJECTED_BODY}")
        }
    );
}
