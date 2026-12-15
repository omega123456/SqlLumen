mod credentials;
mod discovery;
mod execution;
mod oauth;
mod settings;
mod transport;

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::Connection;
use serde::Serialize;
use uuid::Uuid;

use crate::ai::harness::session::{ChatKey, ConnectedSessionId};
use discovery::Catalogue;
#[cfg(feature = "test-utils")]
pub use execution::validate_arguments;
pub use oauth::{Browser, BrowserLogin};
pub use settings::{
    Authentication, Destination, Server, ServerSnapshot, ToolSelection, ToolSummary,
};
use tokio_util::sync::CancellationToken;
use transport::Network;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum McpError {
    InvalidDestination,
    Storage,
    Authentication,
    AuthorizationDenied,
    InvalidCallback,
    InvalidMetadata,
    RegistrationUnavailable,
    Unavailable,
    IncompleteDiscovery,
    InvalidArguments,
    Invalidated,
    TimedOut,
    Unconfirmed,
    SessionExpired,
    Remote,
    Cancelled,
}

impl McpError {
    pub fn message(self) -> &'static str {
        match self {
            Self::InvalidDestination => {
                "MCP requires a trusted HTTPS destination without credentials, query or fragment."
            }
            Self::Storage => "MCP settings or secure storage are unavailable.",
            Self::Authentication => "Sign in to the MCP server again.",
            Self::AuthorizationDenied => "The MCP authorization request was denied.",
            Self::InvalidCallback => "The MCP sign-in callback was invalid.",
            Self::InvalidMetadata => "The MCP authorization metadata could not be verified.",
            Self::RegistrationUnavailable => {
                "The MCP sign-in server refused automatic client registration. Add the server again with a client ID."
            }
            Self::Unavailable => "The MCP server is unavailable.",
            Self::IncompleteDiscovery => "MCP discovery was incomplete. Refresh the tool list.",
            Self::InvalidArguments => "The arguments do not match the current MCP schema.",
            Self::Invalidated => "The MCP tool or its permissions changed. Search again.",
            Self::TimedOut => {
                "The MCP request timed out. Delivery is unconfirmed. Do not repeat it."
            }
            Self::Unconfirmed => "MCP delivery is unconfirmed. Do not repeat this call.",
            Self::SessionExpired => {
                "The MCP session expired. Delivery is unconfirmed. Do not repeat this call."
            }
            Self::Remote => "The MCP server reported a tool error.",
            Self::Cancelled => "MCP request stopped locally. Remote cancellation is best effort.",
        }
    }

    fn report(self) -> Self {
        tracing::warn!(reason = ?self, "MCP operation failed");
        self
    }
}

pub type McpResult<Output> = Result<Output, McpError>;
type Database = Arc<Mutex<Connection>>;

#[derive(Clone)]
pub struct Mcp(Arc<Core>);

struct Core {
    database: Database,
    state: Mutex<State>,
    network: Network,
    renewal: tokio::sync::Mutex<()>,
}

#[derive(Default)]
struct State {
    servers: BTreeMap<Uuid, Server>,
    catalogues: HashMap<Uuid, Arc<Catalogue>>,
    selections: HashMap<ChatKey, Vec<String>>,
    refreshing: HashMap<Uuid, Uuid>,
    waiters: HashMap<String, CancellationToken>,
    dispatched: HashMap<ChatKey, execution::DispatchHistory>,
    failures: HashMap<Uuid, McpError>,
    signing_in: HashMap<Uuid, Uuid>,
}

impl State {
    fn server(&self, id: Uuid) -> McpResult<&Server> {
        self.servers.get(&id).ok_or(McpError::Invalidated)
    }

    fn retire(&mut self, catalogue: &Catalogue) {
        catalogue.slot.close();
        for tool in catalogue.tools.values() {
            self.cancel_waiters(&tool.definition.name);
        }
    }

    fn cancel_waiters(&mut self, name: &str) {
        if let Some(signal) = self.waiters.remove(name) {
            signal.cancel();
        }
    }

    fn invalidate(&mut self, id: Uuid) {
        if let Some(catalogue) = self.catalogues.remove(&id) {
            self.retire(&catalogue);
        }
        self.refreshing.remove(&id);
        self.signing_in.remove(&id);
        self.failures.remove(&id);
    }
}

impl Mcp {
    pub fn new(database: Database) -> McpResult<Self> {
        Self::open(database, Network::new()?)
    }

    #[cfg(feature = "test-utils")]
    pub fn for_loopback_tests(database: Database) -> McpResult<Self> {
        Self::open(database, Network::loopback()?)
    }

    fn open(database: Database, network: Network) -> McpResult<Self> {
        let servers = settings::load(&database, &network)?;
        let state = State {
            servers,
            ..State::default()
        };
        Ok(Self(Arc::new(Core {
            database,
            state: Mutex::new(state),
            network,
            renewal: tokio::sync::Mutex::new(()),
        })))
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().expect("MCP state lock poisoned")
    }

    pub fn forget_chat(&self, key: &ChatKey) {
        let mut state = self.state();
        state.selections.remove(key);
        state.dispatched.remove(key);
    }

    pub fn forget_session(&self, session: &ConnectedSessionId) {
        let mut state = self.state();
        state.selections.retain(|key, _| key.session != *session);
        state.dispatched.retain(|key, _| key.session != *session);
    }
}
