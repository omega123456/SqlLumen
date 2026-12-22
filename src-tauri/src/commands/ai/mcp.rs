use std::process::Command;

use serde::Deserialize;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::ai::mcp::{
    BrowserLogin, Destination, Mcp, McpError, McpResult, ServerSnapshot, ToolSelection,
};
use crate::state::AppState;
#[cfg(not(coverage))]
use tauri::State;

const MCP_UNAVAILABLE_MESSAGE: &str =
    "Remote tools are unavailable because their settings could not be loaded.";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigureServerRequest {
    pub server_id: Option<Uuid>,
    pub destination: Destination,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnableServerRequest {
    pub server_id: Uuid,
    pub enabled: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthenticateServerRequest {
    pub server_id: Uuid,
    pub secret: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectToolsRequest {
    pub server_id: Uuid,
    pub names: Vec<String>,
    pub enabled: bool,
}

fn remote_tools(state: &AppState) -> Result<&Mcp, String> {
    state
        .mcp
        .as_ref()
        .ok_or_else(|| MCP_UNAVAILABLE_MESSAGE.to_string())
}

fn explain(error: McpError) -> String {
    error.message().to_string()
}

fn servers_after(mcp: &Mcp, result: McpResult<()>) -> Result<Vec<ServerSnapshot>, String> {
    result.map_err(explain)?;
    Ok(mcp.servers())
}

async fn servers_after_refresh(
    mcp: &Mcp,
    server_id: Uuid,
    result: McpResult<()>,
) -> Result<Vec<ServerSnapshot>, String> {
    result.map_err(explain)?;
    if !mcp.is_enabled(server_id) {
        return Ok(mcp.servers());
    }
    if let Err(error) = mcp.refresh(server_id).await {
        tracing::warn!(reason = ?error, "enabled MCP server could not list its tools yet");
    }
    Ok(mcp.servers())
}

#[cfg(target_os = "macos")]
fn browser_command(url: &str) -> Command {
    let mut command = Command::new("open");
    command.arg(url);
    command
}

#[cfg(target_os = "windows")]
fn browser_command(url: &str) -> Command {
    let mut command = Command::new("rundll32");
    command.args(["url.dll,FileProtocolHandler", url]);
    command
}

#[cfg(all(unix, not(target_os = "macos")))]
fn browser_command(url: &str) -> Command {
    let mut command = Command::new("xdg-open");
    command.arg(url);
    command
}

fn open_in_browser(url: String) -> McpResult<()> {
    browser_command(&url).spawn().map_err(|error| {
        tracing::warn!(error = %error, "failed to open the MCP sign-in page");
        McpError::Unavailable
    })?;
    Ok(())
}

pub fn assistant_mcp_servers_impl(state: &AppState) -> Result<Vec<ServerSnapshot>, String> {
    Ok(remote_tools(state)?.servers())
}

pub fn assistant_configure_mcp_server_impl(
    state: &AppState,
    request: ConfigureServerRequest,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    let configured = mcp.configure(request.server_id, request.destination);
    servers_after(mcp, configured.map(|_| ()))
}

pub fn assistant_remove_mcp_server_impl(
    state: &AppState,
    server_id: Uuid,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    servers_after(mcp, mcp.remove(server_id))
}

pub async fn assistant_enable_mcp_server_impl(
    state: &AppState,
    request: EnableServerRequest,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    let saved = mcp.enable(request.server_id, request.enabled);
    servers_after_refresh(mcp, request.server_id, saved).await
}

pub async fn assistant_authenticate_mcp_server_impl(
    state: &AppState,
    request: AuthenticateServerRequest,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    let authenticated = mcp.authenticate(request.server_id, request.secret);
    servers_after_refresh(mcp, request.server_id, authenticated).await
}

pub async fn assistant_sign_in_mcp_server_impl(
    state: &AppState,
    server_id: Uuid,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    let login = BrowserLogin {
        browser: Box::new(open_in_browser),
        cancellation: CancellationToken::new(),
    };
    let authorized = mcp.authorize(server_id, login).await;
    servers_after_refresh(mcp, server_id, authorized).await
}

pub fn assistant_sign_out_mcp_server_impl(
    state: &AppState,
    server_id: Uuid,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    servers_after(mcp, mcp.sign_out(server_id))
}

pub async fn assistant_refresh_mcp_server_impl(
    state: &AppState,
    server_id: Uuid,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    let refreshed = mcp.refresh(server_id).await;
    servers_after(mcp, refreshed)
}

pub fn assistant_select_mcp_tools_impl(
    state: &AppState,
    request: SelectToolsRequest,
) -> Result<Vec<ServerSnapshot>, String> {
    let mcp = remote_tools(state)?;
    let selection = ToolSelection {
        names: request.names,
        enabled: request.enabled,
    };
    servers_after(mcp, mcp.select_tools(request.server_id, selection))
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_mcp_servers(state: State<'_, AppState>) -> Result<Vec<ServerSnapshot>, String> {
    assistant_mcp_servers_impl(&state)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_configure_mcp_server(
    payload: ConfigureServerRequest,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_configure_mcp_server_impl(&state, payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_remove_mcp_server(
    server_id: Uuid,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_remove_mcp_server_impl(&state, server_id)
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn assistant_enable_mcp_server(
    payload: EnableServerRequest,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_enable_mcp_server_impl(&state, payload).await
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn assistant_authenticate_mcp_server(
    payload: AuthenticateServerRequest,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_authenticate_mcp_server_impl(&state, payload).await
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn assistant_sign_in_mcp_server(
    server_id: Uuid,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_sign_in_mcp_server_impl(&state, server_id).await
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_sign_out_mcp_server(
    server_id: Uuid,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_sign_out_mcp_server_impl(&state, server_id)
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn assistant_refresh_mcp_server(
    server_id: Uuid,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_refresh_mcp_server_impl(&state, server_id).await
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_select_mcp_tools(
    payload: SelectToolsRequest,
    state: State<'_, AppState>,
) -> Result<Vec<ServerSnapshot>, String> {
    assistant_select_mcp_tools_impl(&state, payload)
}
