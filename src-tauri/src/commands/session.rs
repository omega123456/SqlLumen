use crate::mysql::pool::{self, BackgroundPool};
use crate::mysql::registry::PoolLease;
use crate::mysql::schema_queries::safe_identifier;
use crate::state::AppState;
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectDatabaseRequest {
    pub connection_id: String,
    pub database_name: String,
}

#[cfg(any(test, feature = "test-utils"))]
type SelectDatabaseHook = fn(&str, &str) -> Result<(), String>;

#[cfg(any(test, feature = "test-utils"))]
static TEST_SELECT_DATABASE_HOOK: std::sync::Mutex<Option<SelectDatabaseHook>> =
    std::sync::Mutex::new(None);

#[cfg(any(test, feature = "test-utils"))]
pub fn set_test_select_database_hook(hook: Option<SelectDatabaseHook>) {
    let mut guard = TEST_SELECT_DATABASE_HOOK
        .lock()
        .expect("select database hook lock poisoned");
    *guard = hook;
}

#[cfg(any(test, feature = "test-utils"))]
fn select_database_hook() -> Option<SelectDatabaseHook> {
    *TEST_SELECT_DATABASE_HOOK
        .lock()
        .expect("select database hook lock poisoned")
}

pub async fn select_database_impl(
    state: &AppState,
    request: &SelectDatabaseRequest,
) -> Result<(), String> {
    let connection_id = request.connection_id.as_str();
    let database_name = request.database_name.as_str();
    let not_found = || format!("Connection '{connection_id}' not found");
    let switch_lock = state
        .registry
        .database_switch_lock(connection_id)
        .ok_or_else(not_found)?;
    let _switch_in_progress = switch_lock.lock().await;
    let previous = state.registry.lease(connection_id).ok_or_else(not_found)?;

    safe_identifier(database_name)?;
    let mut target = previous.clone();
    target.params.default_database = Some(database_name.to_string());
    let new_pool = open_target_pool(&target, database_name).await?;
    state.registry.install_pool(&target, new_pool)?;

    let switched = crate::mysql::session::use_database(state, connection_id, database_name).await;
    if switched.is_err() {
        reinstall_previous_database(state, previous);
    }
    switched
}

async fn open_target_pool(
    target: &PoolLease,
    database_name: &str,
) -> Result<BackgroundPool, String> {
    let password = target.params.resolve_password()?;

    #[cfg(any(test, feature = "test-utils"))]
    if let Some(hook) = select_database_hook() {
        hook(&target.connection_id, database_name)?;
        return Ok(target.pool.clone());
    }

    pool::create_pool(&target.params.to_connection_params(password))
        .await
        .map_err(|error| format!("Failed to select database '{database_name}': {error}"))
}

fn reinstall_previous_database(state: &AppState, previous: PoolLease) {
    let connection_id = previous.connection_id.as_str();
    let Some(current) = state.registry.lease(connection_id) else {
        return;
    };
    let rollback = PoolLease {
        params: previous.params,
        ..current
    };
    if let Err(error) = state.registry.install_pool(&rollback, previous.pool) {
        tracing::warn!(
            connection_id,
            %error,
            "previous database was not restored after a failed switch"
        );
    }
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn select_database(
    payload: SelectDatabaseRequest,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    select_database_impl(&state, &payload).await
}
