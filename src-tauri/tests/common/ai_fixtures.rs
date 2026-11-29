//! AI chat requests shared by the AI client and AI command suites.

use sqllumen_lib::ai::types::{AiChatRequest, IpcMessage};

pub const TEST_MODEL: &str = "test-model";
const TEST_TEMPERATURE: f64 = 0.7;
const TEST_MAX_TOKENS: u32 = 100;

pub fn sample_request(stream_id: &str, endpoint: &str) -> AiChatRequest {
    AiChatRequest {
        messages: vec![IpcMessage {
            role: "user".to_string(),
            content: "Hello".to_string(),
        }],
        endpoint: endpoint.to_string(),
        model: TEST_MODEL.to_string(),
        temperature: TEST_TEMPERATURE,
        max_tokens: TEST_MAX_TOKENS,
        stream_id: stream_id.to_string(),
        previous_response_id: None,
        prefer_responses_api: true,
        enable_reasoning: true,
    }
}
