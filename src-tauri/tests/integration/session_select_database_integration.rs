use crate::common;
use crate::common::mock_session::{
    MOCK_HOST, MockSession, REGISTERED_SERVER_VERSION, UNREACHABLE_MYSQL_PORT,
    register_unreachable_session, unreachable_pool,
};
use crate::common::{DEFAULT_CONNECTION_ID, DEFAULT_PROFILE_ID};
use sqllumen_lib::mysql::pool::SslSettings;

use sqllumen_lib::commands::session::select_database_impl;
use sqllumen_lib::commands::session::set_test_select_database_hook;
use sqllumen_lib::credentials;
use sqllumen_lib::mysql::pool::{BackgroundPool, ConnectionParams, set_test_pool_factory};
use sqllumen_lib::mysql::registry::{ConnectionStatus, RegistryEntry, StoredConnectionParams};
use sqllumen_lib::state::AppState;
use std::sync::Mutex;
use tokio_util::sync::CancellationToken;

const INITIAL_DATABASE: &str = "ecommerce_db";
const TARGET_DATABASE: &str = "analytics_db";
const SUCCESS_PROFILE_ID: &str = "profile-select-success";
const FAILURE_PROFILE_ID: &str = "profile-select-failure";
const DUMMY_USERNAME: &str = "dummy";
const TEST_PASSWORD: &str = "secret";
const CONNECT_TIMEOUT_SECS: u64 = 10;

static SELECT_DATABASE_HOOK_LOCK: Mutex<()> = Mutex::new(());
static POOL_FACTORY_LOCK: Mutex<()> = Mutex::new(());

fn retrieve_password_prefix() -> String {
    format!(
        "Failed to retrieve password in {}:",
        credentials::secure_storage_display_name()
    )
}

fn register_connection(state: &AppState, connection_id: &str) {
    register_unreachable_session(
        state,
        MockSession {
            default_database: Some(INITIAL_DATABASE),
            profile_id: DEFAULT_PROFILE_ID,
            ..MockSession::new(connection_id)
        },
    );
}

fn register_connection_with_password(state: &AppState, connection_id: &str, profile_id: &str) {
    state.registry.insert(
        connection_id.to_string(),
        RegistryEntry {
            pool: unreachable_pool(),
            session_id: connection_id.to_string(),
            profile_id: profile_id.to_string(),
            status: ConnectionStatus::Connected,
            server_version: REGISTERED_SERVER_VERSION.to_string(),
            cancellation_token: CancellationToken::new(),
            connection_params: StoredConnectionParams {
                profile_id: profile_id.to_string(),
                host: MOCK_HOST.to_string(),
                port: UNREACHABLE_MYSQL_PORT,
                username: DUMMY_USERNAME.to_string(),
                has_password: true,
                keychain_ref: Some(profile_id.to_string()),
                default_database: Some(INITIAL_DATABASE.to_string()),
                ssl: SslSettings::default(),
                connect_timeout_secs: CONNECT_TIMEOUT_SECS,
                keepalive_interval_secs: 0,
                session_password: None,
            },
            read_only: false,
        },
    );
}

struct PoolFactoryGuard {
    _guard: std::sync::MutexGuard<'static, ()>,
}

impl Drop for PoolFactoryGuard {
    fn drop(&mut self) {
        set_test_pool_factory(None);
    }
}

fn install_test_pool_factory(
    factory: fn(&ConnectionParams) -> Result<BackgroundPool, String>,
) -> PoolFactoryGuard {
    let guard = POOL_FACTORY_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    set_test_pool_factory(Some(factory));
    PoolFactoryGuard { _guard: guard }
}

fn forced_pool_success(_: &ConnectionParams) -> Result<BackgroundPool, String> {
    Ok(unreachable_pool())
}

fn forced_pool_error(_: &ConnectionParams) -> Result<BackgroundPool, String> {
    Err("connecting to MySQL timed out after 1 s".to_string())
}

#[tokio::test]
async fn select_database_updates_registry_default_database() {
    let state = crate::common::test_app_state();
    register_connection(&state, DEFAULT_CONNECTION_ID);

    let _guard = install_test_hook();

    select_database_impl(
        &state,
        &sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            database_name: TARGET_DATABASE.to_string(),
        },
    )
    .await
    .expect("select database should succeed");

    let params = state
        .registry
        .get_connection_params(DEFAULT_CONNECTION_ID)
        .expect("connection params should exist");
    assert_eq!(params.default_database.as_deref(), Some(TARGET_DATABASE));
}

#[tokio::test]
async fn select_database_rejects_missing_connection() {
    let state = crate::common::test_app_state();

    let error = select_database_impl(
        &state,
        &sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: "missing".to_string(),
            database_name: TARGET_DATABASE.to_string(),
        },
    )
    .await
    .expect_err("missing connection should error");
    assert!(error.contains("not found"));
}

#[tokio::test]
async fn select_database_rejects_empty_database_name() {
    let state = crate::common::test_app_state();
    register_connection(&state, DEFAULT_CONNECTION_ID);

    let error = select_database_impl(
        &state,
        &sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            database_name: "".to_string(),
        },
    )
    .await
    .expect_err("empty database should error");
    assert!(error.contains("empty"));
}

#[tokio::test]
async fn select_database_hook_errors_do_not_update_registry_default_database() {
    let state = crate::common::test_app_state();
    register_connection(&state, DEFAULT_CONNECTION_ID);

    let _guard = install_failing_test_hook();

    let error = select_database_impl(
        &state,
        &sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            database_name: TARGET_DATABASE.to_string(),
        },
    )
    .await
    .expect_err("hook failure should be surfaced");
    assert!(error.contains("hook failed"));

    let params = state
        .registry
        .get_connection_params(DEFAULT_CONNECTION_ID)
        .expect("connection params should exist");
    assert_eq!(params.default_database.as_deref(), Some(INITIAL_DATABASE));
}

#[tokio::test]
async fn select_database_reconnects_with_password_and_updates_registry_without_hook() {
    let _guard = common::fake_credentials::isolate_fake_keychain();
    let _pool_guard = install_test_pool_factory(forced_pool_success);
    let state = crate::common::test_app_state();
    register_connection_with_password(&state, DEFAULT_CONNECTION_ID, SUCCESS_PROFILE_ID);
    sqllumen_lib::credentials::store_password(SUCCESS_PROFILE_ID, TEST_PASSWORD)
        .expect("password should be stored");

    select_database_impl(
        &state,
        &sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            database_name: TARGET_DATABASE.to_string(),
        },
    )
    .await
    .expect("select database should succeed");

    let params = state
        .registry
        .get_connection_params(DEFAULT_CONNECTION_ID)
        .expect("connection params should exist");
    assert_eq!(params.default_database.as_deref(), Some(TARGET_DATABASE));
}

#[tokio::test]
async fn select_database_surfaces_pool_errors_after_password_lookup() {
    let _guard = common::fake_credentials::isolate_fake_keychain();
    let _pool_guard = install_test_pool_factory(forced_pool_error);
    let state = crate::common::test_app_state();
    register_connection_with_password(&state, DEFAULT_CONNECTION_ID, FAILURE_PROFILE_ID);
    sqllumen_lib::credentials::store_password(FAILURE_PROFILE_ID, TEST_PASSWORD)
        .expect("password should be stored");

    let error = select_database_impl(
        &state,
        &sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            database_name: TARGET_DATABASE.to_string(),
        },
    )
    .await
    .expect_err("pool error should surface");
    assert!(error.contains(&format!("Failed to select database '{TARGET_DATABASE}'")));

    let params = state
        .registry
        .get_connection_params(DEFAULT_CONNECTION_ID)
        .expect("connection params should exist");
    assert_eq!(params.default_database.as_deref(), Some(INITIAL_DATABASE));
}

#[tokio::test]
async fn select_database_errors_when_password_lookup_fails() {
    let _guard = common::fake_credentials::isolate_fake_keychain();
    let state = crate::common::test_app_state();
    register_connection_with_password(&state, DEFAULT_CONNECTION_ID, FAILURE_PROFILE_ID);
    common::fake_credentials::queue_fake_credential_error("missing secret");

    let error = select_database_impl(
        &state,
        &sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: DEFAULT_CONNECTION_ID.to_string(),
            database_name: TARGET_DATABASE.to_string(),
        },
    )
    .await
    .expect_err("password lookup failure should be surfaced");
    assert!(error.contains(&retrieve_password_prefix()));

    let params = state
        .registry
        .get_connection_params(DEFAULT_CONNECTION_ID)
        .expect("connection params should exist");
    assert_eq!(params.default_database.as_deref(), Some(INITIAL_DATABASE));
}

type SelectDatabaseHook = fn(&str, &str) -> Result<(), String>;

fn install_test_hook() -> HookGuard {
    install_hook(|_, _| Ok(()))
}

fn install_failing_test_hook() -> HookGuard {
    install_hook(|_, _| Err("hook failed".to_string()))
}

fn install_hook(hook: SelectDatabaseHook) -> HookGuard {
    let guard = SELECT_DATABASE_HOOK_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    set_test_select_database_hook(Some(hook));
    HookGuard { _guard: guard }
}

struct HookGuard {
    _guard: std::sync::MutexGuard<'static, ()>,
}

impl Drop for HookGuard {
    fn drop(&mut self) {
        set_test_select_database_hook(None);
    }
}

#[cfg(not(coverage))]
mod pool_swap {
    use super::*;
    use crate::common::mock_mysql_server::{MockMySqlServer, MockQueryKind};
    use crate::common::mock_session::{
        mock_connection_params, mock_pool, register_mock_connection,
    };
    use sqllumen_lib::mysql::health::attempt_reconnect_once_for_test;
    use sqllumen_lib::mysql::logged_query::{LoggedStatement, fetch_first};
    use sqllumen_lib::mysql::registry::ConnectionRegistry;

    static COMPETING_REGISTRY: Mutex<Option<ConnectionRegistry>> = Mutex::new(None);

    const SWAP_CONNECTION_ID: &str = "conn-swap";

    async fn open_mock_connection() -> (MockMySqlServer, AppState) {
        let server = MockMySqlServer::start_script(vec![]).await;
        let state = crate::common::test_app_state();
        let params = mock_connection_params(SWAP_CONNECTION_ID, server.port);
        register_mock_connection(&state, mock_pool(server.port), params);
        (server, state)
    }

    async fn checkout_from_current_pool(state: &AppState) -> mysql_async::Conn {
        state
            .registry
            .get_pool(SWAP_CONNECTION_ID)
            .expect("pool registered")
            .checkout()
            .await
            .expect("checkout from the current pool")
    }

    async fn run_probe(conn: &mut mysql_async::Conn) {
        fetch_first(conn, LoggedStatement::text("SELECT 1"))
            .await
            .expect("the held checkout still runs queries");
    }

    fn has_init_db_query(server: &MockMySqlServer, database: &str) -> bool {
        let expected_sql = format!("USE {database}");
        server
            .recorded_queries()
            .iter()
            .any(|query| query.kind == MockQueryKind::InitDb && query.sql == expected_sql)
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn select_database_swaps_in_a_new_pool_while_an_old_checkout_keeps_working() {
        set_test_pool_factory(None);
        let (server, state) = open_mock_connection().await;
        let mut old_checkout = checkout_from_current_pool(&state).await;

        select_database_impl(
            &state,
            &sqllumen_lib::commands::session::SelectDatabaseRequest {
                connection_id: SWAP_CONNECTION_ID.to_string(),
                database_name: TARGET_DATABASE.to_string(),
            },
        )
        .await
        .expect("select database succeeds");

        run_probe(&mut old_checkout).await;
        assert!(
            has_init_db_query(&server, TARGET_DATABASE),
            "{:?}",
            server.recorded_queries()
        );
        let params = state
            .registry
            .get_connection_params(SWAP_CONNECTION_ID)
            .expect("connection params");
        assert_eq!(params.default_database.as_deref(), Some(TARGET_DATABASE));
    }

    fn select_request(database: &str) -> sqllumen_lib::commands::session::SelectDatabaseRequest {
        sqllumen_lib::commands::session::SelectDatabaseRequest {
            connection_id: SWAP_CONNECTION_ID.to_string(),
            database_name: database.to_string(),
        }
    }

    fn registry_default(state: &AppState) -> Option<String> {
        state
            .registry
            .get_connection_params(SWAP_CONNECTION_ID)
            .expect("connection params")
            .default_database
    }

    async fn open_editor_session(state: &AppState) -> u32 {
        let guard = sqllumen_lib::mysql::session::acquire(state, SWAP_CONNECTION_ID)
            .await
            .expect("editor session opens");
        let session = guard.as_ref().expect("acquire yields a session");
        u32::try_from(session.thread_id).expect("mock thread ids are small")
    }

    fn editor_switches(server: &MockMySqlServer, editor_thread: u32) -> Vec<String> {
        server
            .queries_on_connection(editor_thread)
            .into_iter()
            .filter(|query| query.kind == MockQueryKind::InitDb)
            .map(|query| query.sql)
            .collect()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn quick_switches_run_in_order_and_leave_the_editor_and_pool_on_the_last_database() {
        set_test_pool_factory(None);
        let (server, state) = open_mock_connection().await;
        let editor_thread = open_editor_session(&state).await;

        let first_request = select_request(INITIAL_DATABASE);
        let second_request = select_request(TARGET_DATABASE);
        let (first, second) = tokio::join!(
            select_database_impl(&state, &first_request),
            select_database_impl(&state, &second_request),
        );

        first.expect("the first switch succeeds");
        second.expect("the second switch succeeds");
        assert_eq!(registry_default(&state).as_deref(), Some(TARGET_DATABASE));
        assert_eq!(
            editor_switches(&server, editor_thread),
            ["USE ecommerce_db", "USE analytics_db"]
        );
    }

    fn change_database_elsewhere(connection_id: &str, _database: &str) -> Result<(), String> {
        let registry = COMPETING_REGISTRY
            .lock()
            .expect("competing registry")
            .take()
            .expect("registry is set");
        registry.set_default_database(connection_id, Some(INITIAL_DATABASE.to_string()));
        Ok(())
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_refused_pool_install_leaves_the_editor_session_untouched() {
        let (server, state) = open_mock_connection().await;
        let editor_thread = open_editor_session(&state).await;
        *COMPETING_REGISTRY.lock().expect("competing registry") = Some(state.registry.clone());
        let _hook = install_hook(change_database_elsewhere);

        let error = select_database_impl(&state, &select_request(TARGET_DATABASE))
            .await
            .expect_err("a changed connection refuses the new pool");

        assert!(error.contains("Connection changed"), "{error}");
        assert_eq!(
            editor_switches(&server, editor_thread),
            Vec::<String>::new()
        );
        assert_eq!(registry_default(&state).as_deref(), Some(INITIAL_DATABASE));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn health_reconnect_swaps_in_a_new_pool_while_an_old_checkout_keeps_working() {
        set_test_pool_factory(None);
        let (server, state) = open_mock_connection().await;
        let mut old_checkout = checkout_from_current_pool(&state).await;
        let connections_before = server.connection_count();

        attempt_reconnect_once_for_test(&state, SWAP_CONNECTION_ID)
            .await
            .expect("reconnect succeeds");

        run_probe(&mut old_checkout).await;
        assert!(server.connection_count() > connections_before);
        let mut new_checkout = checkout_from_current_pool(&state).await;
        run_probe(&mut new_checkout).await;
    }
}
