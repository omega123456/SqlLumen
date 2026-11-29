//! Registers an in-process mock MySQL server as an open connection in `AppState`.

use opensrv_mysql::{ColumnFlags, ColumnType};
use sqllumen_lib::mysql::connection_options::mysql_opts;
use sqllumen_lib::mysql::pool::{BackgroundPool, ConnectionParams, PoolSettings, SslSettings};
use sqllumen_lib::mysql::registry::{ConnectionStatus, RegistryEntry, StoredConnectionParams};
use sqllumen_lib::state::AppState;
use std::time::Duration;

use crate::common::mock_mysql_server::MockColumnDef;

pub const MOCK_CONNECT_TIMEOUT_SECS: u64 = 1;
pub const MOCK_POOL_MAX_CONNECTIONS: usize = 2;
pub const MOCK_USERNAME: &str = "root";
pub const MOCK_HOST: &str = "127.0.0.1";
pub const UNREACHABLE_MYSQL_PORT: u16 = 13306;
pub const REGISTERED_SERVER_VERSION: &str = "8.0.0";

/// A registry entry for an already-open session; `port` only lands in the stored params.
#[derive(Debug, Clone, Copy)]
pub struct MockSession<'a> {
    pub session_id: &'a str,
    pub profile_id: &'a str,
    pub default_database: Option<&'a str>,
    pub read_only: bool,
    pub port: u16,
}

impl<'a> MockSession<'a> {
    pub fn new(session_id: &'a str) -> Self {
        Self {
            session_id,
            profile_id: session_id,
            default_database: None,
            read_only: false,
            port: UNREACHABLE_MYSQL_PORT,
        }
    }
}

pub fn mock_connection_input(port: u16) -> ConnectionParams {
    ConnectionParams {
        host: MOCK_HOST.to_string(),
        port,
        username: MOCK_USERNAME.to_string(),
        password: String::new(),
        default_database: None,
        ssl: SslSettings::default(),
        connect_timeout_secs: MOCK_CONNECT_TIMEOUT_SECS,
    }
}

pub fn mock_pool_with_params(params: &ConnectionParams) -> BackgroundPool {
    let opts = mysql_opts(params).expect("mock connection options are valid");
    let settings = PoolSettings {
        connect_timeout: Duration::from_secs(params.connect_timeout_secs),
        max_connections: MOCK_POOL_MAX_CONNECTIONS,
    };
    BackgroundPool::connect_lazily(opts, settings)
}

pub fn mock_pool(port: u16) -> BackgroundPool {
    mock_pool_with_params(&mock_connection_input(port))
}

/// A held connection opened straight through mysql_async, so it also works in coverage builds.
pub async fn mock_connection(port: u16) -> mysql_async::Conn {
    let opts = mysql_opts(&mock_connection_input(port)).expect("mock connection options are valid");
    mysql_async::Conn::new(opts)
        .await
        .expect("the mock server accepts the connection")
}

pub fn mock_connection_params(connection_id: &str, port: u16) -> StoredConnectionParams {
    StoredConnectionParams {
        profile_id: connection_id.to_string(),
        host: MOCK_HOST.to_string(),
        port,
        username: MOCK_USERNAME.to_string(),
        has_password: false,
        keychain_ref: None,
        default_database: None,
        ssl: SslSettings::default(),
        connect_timeout_secs: MOCK_CONNECT_TIMEOUT_SECS,
        keepalive_interval_secs: 0,
        session_password: None,
    }
}

pub fn register_mock_pool(state: &AppState, connection_id: &str, pool: BackgroundPool) {
    register_session_pool(state, MockSession::new(connection_id), pool);
}

pub fn register_mock_connection(
    state: &AppState,
    pool: BackgroundPool,
    connection_params: StoredConnectionParams,
) {
    let connection_id = connection_params.profile_id.clone();
    let entry = connected_entry(pool, MockSession::new(&connection_id), connection_params);
    state.registry.insert(connection_id, entry);
}

pub fn register_session_pool(state: &AppState, session: MockSession<'_>, pool: BackgroundPool) {
    let mut connection_params = mock_connection_params(session.profile_id, session.port);
    connection_params.default_database = session.default_database.map(str::to_string);
    let entry = connected_entry(pool, session, connection_params);
    state.registry.insert(session.session_id.to_string(), entry);
}

pub fn register_unreachable_session(state: &AppState, session: MockSession<'_>) {
    register_session_pool(state, session, unreachable_pool());
}

fn connected_entry(
    pool: BackgroundPool,
    session: MockSession<'_>,
    connection_params: StoredConnectionParams,
) -> RegistryEntry {
    RegistryEntry {
        pool,
        session_id: session.session_id.to_string(),
        profile_id: session.profile_id.to_string(),
        status: ConnectionStatus::Connected,
        server_version: REGISTERED_SERVER_VERSION.to_string(),
        cancellation_token: tokio_util::sync::CancellationToken::new(),
        connection_params,
        read_only: session.read_only,
    }
}

pub fn text_column(name: &'static str) -> MockColumnDef {
    MockColumnDef::new(
        name,
        ColumnType::MYSQL_TYPE_VAR_STRING,
        ColumnFlags::empty(),
    )
}

pub fn required_text_column(name: &'static str) -> MockColumnDef {
    MockColumnDef::new(
        name,
        ColumnType::MYSQL_TYPE_VAR_STRING,
        ColumnFlags::NOT_NULL_FLAG,
    )
}

pub fn integer_column(name: &'static str) -> MockColumnDef {
    MockColumnDef::new(name, ColumnType::MYSQL_TYPE_LONGLONG, ColumnFlags::empty())
}

/// A lazily connecting pool aimed at a port nothing listens on.
pub fn unreachable_pool() -> BackgroundPool {
    mock_pool(UNREACHABLE_MYSQL_PORT)
}
