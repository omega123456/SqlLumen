#[cfg(not(coverage))]
use crate::mysql::logged_query::{LoggedStatement, execute_pooled};
#[cfg(any(not(coverage), test, feature = "test-utils"))]
use crate::mysql::pool;
#[cfg(any(not(coverage), test, feature = "test-utils"))]
use crate::mysql::registry::ConnectionStatus;
#[cfg(any(not(coverage), test, feature = "test-utils"))]
use crate::state::AppState;
use std::time::Duration;
use tauri::{AppHandle, Runtime};
#[cfg(not(coverage))]
use tauri::{Emitter, Manager};
use tokio_util::sync::CancellationToken;

#[derive(serde::Serialize, Clone)]
pub struct ConnectionStatusChangedPayload {
    #[serde(rename = "connectionId")]
    pub connection_id: String,
    pub status: String,
    pub message: Option<String>,
}

pub fn backoff_duration(attempt: u32) -> Duration {
    match attempt {
        0 => Duration::from_secs(5),
        1 => Duration::from_secs(15),
        _ => Duration::from_secs(30),
    }
}

#[cfg(not(coverage))]
pub fn spawn_health_monitor<R: Runtime>(
    connection_id: String,
    keepalive_secs: u64,
    app_handle: AppHandle<R>,
) -> CancellationToken {
    let token = CancellationToken::new();
    let task_token = token.clone();

    tokio::spawn(async move {
        let monitor = HealthMonitor {
            connection_id: &connection_id,
            app_handle: &app_handle,
        };
        health_loop(&monitor, keepalive_secs, &task_token).await;
    });

    token
}

#[cfg(coverage)]
pub fn spawn_health_monitor<R: Runtime>(
    connection_id: String,
    keepalive_secs: u64,
    app_handle: AppHandle<R>,
) -> CancellationToken {
    let _ = (connection_id, keepalive_secs, app_handle);
    CancellationToken::new()
}

#[cfg(not(coverage))]
struct HealthMonitor<'a, R: Runtime> {
    connection_id: &'a str,
    app_handle: &'a AppHandle<R>,
}

#[cfg(not(coverage))]
impl<R: Runtime> HealthMonitor<'_, R> {
    fn emit_status(&self, status: &str, message: Option<&str>) {
        let payload = ConnectionStatusChangedPayload {
            connection_id: self.connection_id.to_string(),
            status: status.to_string(),
            message: message.map(|text| text.to_string()),
        };

        let _ = self.app_handle.emit("connection-status-changed", payload);
    }
}

#[cfg(not(coverage))]
struct Reconnect<'a, R: Runtime> {
    monitor: &'a HealthMonitor<'a, R>,
    lease: crate::mysql::registry::PoolLease,
}

#[cfg(not(coverage))]
impl<R: Runtime> Reconnect<'_, R> {
    fn update_and_emit(&self, status: ConnectionStatus, message: Option<&str>) -> bool {
        let status_str = match &status {
            ConnectionStatus::Connected => "connected",
            ConnectionStatus::Disconnected => "disconnected",
            ConnectionStatus::Reconnecting => "reconnecting",
        };
        let state = self.monitor.app_handle.state::<AppState>();
        let current = state.registry.update_lease_status(&self.lease, status);
        if current {
            self.monitor.emit_status(status_str, message);
        }
        current
    }
}

#[cfg(not(coverage))]
async fn health_loop<R: Runtime>(
    monitor: &HealthMonitor<'_, R>,
    keepalive_secs: u64,
    token: &CancellationToken,
) {
    let connection_id = monitor.connection_id;
    let app_handle = monitor.app_handle;
    let interval = Duration::from_secs(keepalive_secs);

    loop {
        tokio::select! {
            _ = tokio::time::sleep(interval) => {}
            _ = token.cancelled() => { return; }
        }

        if token.is_cancelled() {
            return;
        }

        let state = app_handle.state::<AppState>();
        let Some(lease) = state.registry.lease(connection_id) else {
            return;
        };
        let Err(ping_error) = execute_pooled(&lease.pool, LoggedStatement::text("SELECT 1")).await
        else {
            continue;
        };
        let reconnect = Reconnect { monitor, lease };
        let current = reconnect.update_and_emit(
            ConnectionStatus::Disconnected,
            Some(&ping_error.to_string()),
        );
        if !current {
            continue;
        }
        let reconnected = reconnect_loop(&reconnect, token).await;

        if !reconnected {
            return;
        }
    }
}

#[cfg(not(coverage))]
enum ReconnectAttempt {
    Connected,
    Retry,
    Stop,
}

#[cfg(not(coverage))]
async fn reconnect_loop<R: Runtime>(monitor: &Reconnect<'_, R>, token: &CancellationToken) -> bool {
    let mut attempt: u32 = 0;
    loop {
        match reconnect_attempt(monitor, token, attempt).await {
            ReconnectAttempt::Connected => return true,
            ReconnectAttempt::Stop => return false,
            ReconnectAttempt::Retry => attempt = attempt.saturating_add(1),
        }
    }
}

#[cfg(not(coverage))]
async fn wait_for_backoff(delay: std::time::Duration, token: &CancellationToken) -> bool {
    tokio::select! {
        _ = tokio::time::sleep(delay) => !token.is_cancelled(),
        _ = token.cancelled() => false,
    }
}

#[cfg(not(coverage))]
async fn reconnect_attempt<R: Runtime>(
    reconnect: &Reconnect<'_, R>,
    token: &CancellationToken,
    attempt: u32,
) -> ReconnectAttempt {
    if token.is_cancelled() {
        return ReconnectAttempt::Stop;
    }
    let delay = backoff_duration(attempt);
    let status_message = format!(
        "Reconnecting in {}s (attempt {})...",
        delay.as_secs(),
        attempt + 1
    );
    let current = reconnect.update_and_emit(ConnectionStatus::Reconnecting, Some(&status_message));
    if !current {
        return ReconnectAttempt::Connected;
    }
    if !wait_for_backoff(delay, token).await {
        return ReconnectAttempt::Stop;
    }

    let monitor = reconnect.monitor;
    let connection_id = monitor.connection_id;
    let state = monitor.app_handle.state::<AppState>();
    let stored_params = &reconnect.lease.params;

    let password = match stored_params.resolve_password() {
        Ok(password) => password,
        Err(error) => {
            reconnect.update_and_emit(ConnectionStatus::Disconnected, Some(&error));
            return ReconnectAttempt::Stop;
        }
    };

    let conn_params = stored_params.to_connection_params(password);
    match pool::create_pool(&conn_params).await {
        Ok(new_pool) => {
            let installed = state.registry.install_pool(&reconnect.lease, new_pool);
            if installed.is_err() {
                tracing::info!(connection_id, "ignored obsolete reconnect");
                return ReconnectAttempt::Connected;
            }
            monitor.emit_status("connected", None);
            ReconnectAttempt::Connected
        }
        Err(error) => {
            let failure = format!("Reconnection failed: {error}");
            reconnect.update_and_emit(ConnectionStatus::Reconnecting, Some(&failure));
            ReconnectAttempt::Retry
        }
    }
}

#[cfg(any(test, feature = "test-utils"))]
pub async fn attempt_reconnect_once_for_test(
    state: &AppState,
    connection_id: &str,
) -> Result<(), String> {
    let lease = state
        .registry
        .lease(connection_id)
        .ok_or_else(|| format!("Connection '{connection_id}' is not open"))?;

    let stored_params = &lease.params;
    let password = stored_params.resolve_password()?;

    let conn_params = stored_params.to_connection_params(password);
    let new_pool = pool::create_pool(&conn_params)
        .await
        .map_err(|error| format!("Failed to reconnect: {error}"))?;

    state.registry.install_pool(&lease, new_pool)
}
