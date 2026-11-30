#[cfg(not(coverage))]
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::json;
use sqllumen_lib::commands::connections::{SaveConnectionInput, save_connection_impl};
#[cfg(not(coverage))]
use sqllumen_lib::commands::mysql::{OpenConnectionResult, open_connection_impl};
use sqllumen_lib::db::ssl_mode::SslMode;
use sqllumen_lib::state::AppState;
use tauri::ipc::{CallbackFn, Invoke, InvokeBody};
use tauri::test::{
    INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets,
};
use tauri::webview::InvokeRequest;

use crate::common::mock_session::{MOCK_HOST, MOCK_USERNAME};

pub type MockApp = tauri::App<MockRuntime>;
pub type MockWebview = tauri::WebviewWindow<MockRuntime>;

const MAIN_WINDOW_LABEL: &str = "main";
const MOCK_PROFILE_NAME: &str = "Mock IPC DB";
const MOCK_PROFILE_CONNECT_TIMEOUT_SECS: i64 = 2;
const MOCK_PROFILE_KEEPALIVE_INTERVAL_SECS: i64 = 0;
const SUCCESS_CALLBACK: CallbackFn = CallbackFn(0);
const ERROR_CALLBACK: CallbackFn = CallbackFn(1);

/// The app must outlive every IPC call made through its webview.
pub struct TestApp {
    pub app: MockApp,
    pub webview: MockWebview,
}

pub fn build_app<H>(state: AppState, invoke_handler: H) -> TestApp
where
    H: Fn(Invoke<MockRuntime>) -> bool + Send + Sync + 'static,
{
    let app = mock_builder()
        .manage(state)
        .invoke_handler(invoke_handler)
        .build(mock_context(noop_assets()))
        .expect("should build test app");
    let webview = tauri::WebviewWindowBuilder::new(&app, MAIN_WINDOW_LABEL, Default::default())
        .build()
        .expect("should build test webview");
    TestApp { app, webview }
}

fn ipc_origin() -> &'static str {
    if cfg!(any(windows, target_os = "android")) {
        return "http://tauri.localhost";
    }
    "tauri://localhost"
}

pub fn invoke_tauri_command<T: DeserializeOwned>(
    webview: &MockWebview,
    command: &str,
    body: serde_json::Value,
) -> Result<T, serde_json::Value> {
    get_ipc_response(
        webview,
        InvokeRequest {
            cmd: command.into(),
            callback: SUCCESS_CALLBACK,
            error: ERROR_CALLBACK,
            url: ipc_origin().parse().expect("test URL should parse"),
            body: InvokeBody::Json(body),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_string(),
        },
    )
    .map(|response| {
        response
            .deserialize::<T>()
            .expect("IPC response should deserialize")
    })
}

#[cfg(not(coverage))]
pub fn invoke_payload_command<T: DeserializeOwned>(
    webview: &MockWebview,
    command: &str,
    payload: serde_json::Value,
) -> Result<T, serde_json::Value> {
    invoke_tauri_command(webview, command, json!({ "payload": payload }))
}

pub fn save_input(port: u16) -> SaveConnectionInput {
    SaveConnectionInput {
        name: MOCK_PROFILE_NAME.to_string(),
        host: MOCK_HOST.to_string(),
        port: i64::from(port),
        username: MOCK_USERNAME.to_string(),
        password: None,
        default_database: None,
        ssl_mode: SslMode::Disabled,
        ssl_ca_path: None,
        ssl_cert_path: None,
        ssl_key_path: None,
        color: None,
        group_id: None,
        read_only: false,
        sort_order: 0,
        connect_timeout_secs: Some(MOCK_PROFILE_CONNECT_TIMEOUT_SECS),
        keepalive_interval_secs: Some(MOCK_PROFILE_KEEPALIVE_INTERVAL_SECS),
    }
}

pub fn save_input_json(input: &SaveConnectionInput) -> serde_json::Value {
    json!({
        "name": input.name,
        "host": input.host,
        "port": input.port,
        "username": input.username,
        "password": input.password,
        "defaultDatabase": input.default_database,
        "sslMode": input.ssl_mode,
        "sslCaPath": input.ssl_ca_path,
        "sslCertPath": input.ssl_cert_path,
        "sslKeyPath": input.ssl_key_path,
        "color": input.color,
        "groupId": input.group_id,
        "readOnly": input.read_only,
        "sortOrder": input.sort_order,
        "connectTimeoutSecs": input.connect_timeout_secs,
        "keepaliveIntervalSecs": input.keepalive_interval_secs,
    })
}

#[cfg(not(coverage))]
pub async fn open_profile_session(state: &AppState, input: SaveConnectionInput) -> String {
    let profile_id = save_connection_impl(state, input).expect("save connection");
    open_connection_impl(state, crate::common::open_payload(&profile_id))
        .await
        .expect("open connection")
        .session_id
}

#[tauri::command]
pub fn save_connection(
    data: SaveConnectionInput,
    state: tauri::State<'_, AppState>,
) -> Result<String, String> {
    save_connection_impl(&state, data)
}

#[cfg(not(coverage))]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenConnectionPayloadDto {
    profile_id: String,
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn open_connection(
    payload: OpenConnectionPayloadDto,
    state: tauri::State<'_, AppState>,
) -> Result<OpenConnectionResult, String> {
    open_connection_impl(&state, crate::common::open_payload(&payload.profile_id))
        .await
        .map_err(|error| error.message)
}

#[cfg(not(coverage))]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenConnectionResultDto {
    session_id: String,
}

#[cfg(not(coverage))]
pub fn open_mock_session(webview: &MockWebview, port: u16) -> String {
    let profile_id: String = invoke_tauri_command(
        webview,
        "save_connection",
        json!({ "data": save_input_json(&save_input(port)) }),
    )
    .expect("save_connection IPC should succeed");

    let open_result: OpenConnectionResultDto = invoke_tauri_command(
        webview,
        "open_connection",
        json!({ "payload": { "profileId": profile_id } }),
    )
    .expect("open_connection IPC should succeed");
    open_result.session_id
}
