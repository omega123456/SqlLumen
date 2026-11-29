//! Wiremock routes and responses for the OpenAI-compatible AI endpoints.

use wiremock::matchers::{method, path};
use wiremock::{Mock, MockBuilder, MockServer, ResponseTemplate};

use crate::common::mock_session::MOCK_HOST;
use crate::common::silent_listener::closed_port;

pub const API_BASE_PATH: &str = "/v1";
pub const CHAT_COMPLETIONS_PATH: &str = "/v1/chat/completions";
pub const RESPONSES_PATH: &str = "/v1/responses";
pub const EMBEDDINGS_PATH: &str = "/v1/embeddings";
pub const MODELS_PATH: &str = "/v1/models";

const OK_STATUS: u16 = 200;
const EVENT_STREAM_CONTENT_TYPE: &str = "text/event-stream";

pub fn unreachable_endpoint(route_path: &str) -> String {
    format!("http://{MOCK_HOST}:{}{route_path}", closed_port())
}

pub fn server_endpoint(server: &MockServer, route_path: &str) -> String {
    format!("{}{route_path}", server.uri())
}

pub fn post_route(route_path: &str) -> MockBuilder {
    Mock::given(method("POST")).and(path(route_path))
}

pub fn get_route(route_path: &str) -> MockBuilder {
    Mock::given(method("GET")).and(path(route_path))
}

pub fn event_stream_response(body: &str) -> ResponseTemplate {
    ResponseTemplate::new(OK_STATUS)
        .set_body_string(body)
        .insert_header("content-type", EVENT_STREAM_CONTENT_TYPE)
}

pub fn json_response(body: serde_json::Value) -> ResponseTemplate {
    ResponseTemplate::new(OK_STATUS).set_body_json(body)
}

pub async fn mount_sse(server: &MockServer, route_path: &str, body: &str) {
    post_route(route_path)
        .respond_with(event_stream_response(body))
        .mount(server)
        .await;
}

pub async fn mount_json(server: &MockServer, route_path: &str, body: serde_json::Value) {
    post_route(route_path)
        .respond_with(json_response(body))
        .mount(server)
        .await;
}
