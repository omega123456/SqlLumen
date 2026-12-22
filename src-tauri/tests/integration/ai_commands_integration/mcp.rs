use std::sync::Arc;

use sqllumen_lib::ai::mcp::{Authentication, Destination, Mcp, McpError, ServerSnapshot};
use sqllumen_lib::commands::ai::mcp::{
    AuthenticateServerRequest, ConfigureServerRequest, EnableServerRequest, SelectToolsRequest,
    assistant_authenticate_mcp_server_impl, assistant_configure_mcp_server_impl,
    assistant_enable_mcp_server_impl, assistant_mcp_servers_impl, assistant_remove_mcp_server_impl,
    assistant_select_mcp_tools_impl, assistant_sign_in_mcp_server_impl,
    assistant_sign_out_mcp_server_impl,
};
use sqllumen_lib::state::AppState;

use super::{CommandHarness, fixture, fixture_text};
use crate::common::ensure_fake_backend_once;

fn remote_state() -> AppState {
    ensure_fake_backend_once();
    let commands = CommandHarness::new();
    let database = Arc::clone(&commands.state.db);
    AppState {
        mcp: Some(Mcp::for_loopback_tests(Arc::clone(&database)).expect("MCP opens")),
        ..commands.state
    }
}

async fn closed_endpoint() -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("loopback port");
    let address = listener.local_addr().expect("loopback address");
    drop(listener);
    format!("http://{address}/mcp")
}

fn configure(state: &AppState, endpoint: String, authentication: Authentication) -> ServerSnapshot {
    assistant_configure_mcp_server_impl(
        state,
        ConfigureServerRequest {
            server_id: None,
            destination: Destination {
                name: fixture_text("serverName"),
                endpoint,
                authentication,
            },
        },
    )
    .expect("server configured")
    .remove(0)
}

fn visible_fields(server: &ServerSnapshot) -> serde_json::Value {
    let mut value = serde_json::to_value(server).expect("snapshot serializes");
    value["id"] = serde_json::Value::Null;
    value["destination"]["endpoint"] = serde_json::Value::Null;
    value
}

#[test]
fn mcp_commands_report_unavailable_settings() {
    let commands = CommandHarness::new();

    assert_eq!(
        assistant_mcp_servers_impl(&commands.state).err(),
        Some(fixture_text("mcpUnavailableError"))
    );
}

#[tokio::test]
async fn server_secrets_never_appear_in_snapshots() {
    let state = remote_state();
    let server = configure(&state, closed_endpoint().await, Authentication::Bearer);
    assert_eq!(visible_fields(&server), fixture("configuredServer"));

    let authenticated = assistant_authenticate_mcp_server_impl(
        &state,
        AuthenticateServerRequest {
            server_id: server.id,
            secret: fixture_text("serverSecret"),
        },
    )
    .await
    .expect("secret stored");
    let serialized = serde_json::to_string(&authenticated).expect("snapshot serializes");
    assert!(authenticated[0].has_credential);
    assert!(!serialized.contains(&fixture_text("serverSecret")));
    assert_eq!(authenticated[0].error, None);

    let signed_out = assistant_sign_out_mcp_server_impl(&state, server.id).expect("signed out");
    assert!(!signed_out[0].has_credential);
}

#[tokio::test]
async fn tool_changes_and_enablement_report_unreachable_servers() {
    let state = remote_state();
    let server = configure(&state, closed_endpoint().await, Authentication::Bearer);

    let mut payload = fixture("selectMcpTools");
    payload["serverId"] = serde_json::json!(server.id);
    let request: SelectToolsRequest = serde_json::from_value(payload).unwrap();
    let unknown_tools = assistant_select_mcp_tools_impl(&state, request);
    let enabled = assistant_enable_mcp_server_impl(
        &state,
        EnableServerRequest {
            server_id: server.id,
            enabled: true,
        },
    )
    .await
    .expect("enablement saved");
    let signed_in = assistant_authenticate_mcp_server_impl(
        &state,
        AuthenticateServerRequest {
            server_id: server.id,
            secret: fixture_text("serverSecret"),
        },
    )
    .await
    .expect("secret stored");
    let disabled = assistant_enable_mcp_server_impl(
        &state,
        EnableServerRequest {
            server_id: server.id,
            enabled: false,
        },
    )
    .await
    .expect("disablement saved");
    let removed = assistant_remove_mcp_server_impl(&state, server.id).expect("removed");

    assert_eq!(unknown_tools.err(), Some(fixture_text("invalidatedError")));
    assert!(enabled[0].enabled);
    assert_eq!(signed_in[0].error, Some(McpError::Unavailable));
    assert!(!disabled[0].enabled);
    assert!(!enabled[0].connected);
    assert!(enabled[0].tools.is_empty());
    assert!(removed.is_empty());
}

#[tokio::test]
async fn refreshing_an_unreachable_server_reports_unavailable() {
    use sqllumen_lib::commands::ai::mcp::assistant_refresh_mcp_server_impl;

    let state = remote_state();
    let server = configure(&state, closed_endpoint().await, Authentication::Bearer);

    let refreshed = assistant_refresh_mcp_server_impl(&state, server.id).await;
    assert!(refreshed.is_err());
}

#[tokio::test]
async fn a_failed_sign_in_leaves_the_server_disconnected() {
    let state = remote_state();
    let oauth = Authentication::OAuth {
        issuer: None,
        client_id: None,
    };
    let server = configure(&state, closed_endpoint().await, oauth);

    let signed_in = assistant_sign_in_mcp_server_impl(&state, server.id).await;

    assert!(signed_in.is_err());
    let servers = assistant_mcp_servers_impl(&state).expect("servers listed");
    assert!(!servers[0].has_credential);
    assert!(!servers[0].connected);
}
