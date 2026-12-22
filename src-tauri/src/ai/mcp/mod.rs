mod credentials;
mod discovery;
mod execution;
mod oauth;
mod settings;
mod transport;

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use rusqlite::Connection;
use serde::Serialize;
use uuid::Uuid;

use crate::ai::harness::session::{ChatKey, ConnectedSessionId};
use discovery::{Catalogue, RetryDelays};
#[cfg(feature = "test-utils")]
pub use execution::validate_arguments;
pub use oauth::{Browser, BrowserLogin};
pub use settings::{
    Authentication, Destination, Server, ServerSnapshot, ToolSelection, ToolSummary,
};
use tokio_util::sync::CancellationToken;
use transport::Network;

const FIRST_RETRY_DELAY: Duration = Duration::from_secs(5);
const LONGEST_RETRY_DELAY: Duration = Duration::from_mins(5);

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
                "The MCP sign-in server refused automatic client registration. Add a client ID."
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

    fn is_retryable(self) -> bool {
        !matches!(self, Self::Authentication | Self::Invalidated)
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
    retries: RetryDelays,
}

struct Environment {
    network: Network,
    retries: RetryDelays,
}

pub(super) type ToolKey = (Uuid, String);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum RefreshMode {
    Replace,
    Renewal,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct PendingRefresh {
    pub generation: Uuid,
    pub mode: RefreshMode,
}

#[derive(Default)]
struct State {
    servers: BTreeMap<Uuid, Server>,
    catalogues: HashMap<Uuid, Arc<Catalogue>>,
    selections: HashMap<ChatKey, HashMap<ToolKey, [u8; 32]>>,
    refreshing: HashMap<Uuid, PendingRefresh>,
    waiters: HashMap<ToolKey, CancellationToken>,
    dispatched: HashMap<ChatKey, execution::DispatchHistory>,
    failures: HashMap<Uuid, McpError>,
    signing_in: HashMap<Uuid, Uuid>,
}

impl State {
    fn server(&self, id: Uuid) -> McpResult<&Server> {
        self.servers.get(&id).ok_or(McpError::Invalidated)
    }

    fn retire(&mut self, server_id: Uuid, catalogue: &Catalogue) {
        catalogue.slot.close();
        for name in catalogue.tools.keys() {
            self.cancel_waiters(&(server_id, name.clone()));
        }
    }

    fn cancel_waiters(&mut self, key: &ToolKey) {
        if let Some(signal) = self.waiters.remove(key) {
            signal.cancel();
        }
    }

    fn invalidate(&mut self, id: Uuid) {
        if let Some(catalogue) = self.catalogues.remove(&id) {
            self.retire(id, &catalogue);
        }
        for selected in self.selections.values_mut() {
            selected.retain(|(server_id, _), _| *server_id != id);
        }
        self.waiters
            .retain(|(server_id, _), signal| keep_other_waiter(id, *server_id, signal));
        self.refreshing.remove(&id);
        self.signing_in.remove(&id);
        self.failures.remove(&id);
    }

    fn swap_renewed(&mut self, id: Uuid, catalogue: Arc<Catalogue>) {
        if let Some(previous) = self.catalogues.remove(&id) {
            self.retire(id, &previous);
        }
        let disabled = self.servers.get(&id).map(|server| &server.disabled_tools);
        let context = (id, disabled, &*catalogue);
        for selected in self.selections.values_mut() {
            selected.retain(|key, digest| keeps_renewed_selection(context, key, digest));
        }
        self.catalogues.insert(id, catalogue);
        self.failures.remove(&id);
    }
}

fn keep_other_waiter(invalidated: Uuid, server_id: Uuid, signal: &CancellationToken) -> bool {
    if server_id == invalidated {
        signal.cancel();
        return false;
    }
    true
}

fn keeps_renewed_selection(
    context: (
        Uuid,
        Option<&std::collections::BTreeSet<String>>,
        &Catalogue,
    ),
    key: &ToolKey,
    digest: &[u8; 32],
) -> bool {
    let (id, disabled, catalogue) = context;
    let (server_id, name) = key;
    if *server_id != id {
        return true;
    }
    let blocked = disabled.is_some_and(|set| set.contains(name));
    !blocked
        && catalogue
            .tools
            .get(name)
            .is_some_and(|tool| tool.schema_digest == *digest)
}

impl Mcp {
    pub fn new(database: Database) -> McpResult<Self> {
        let environment = Environment {
            network: Network::new()?,
            retries: RetryDelays {
                first: FIRST_RETRY_DELAY,
                longest: LONGEST_RETRY_DELAY,
            },
        };
        Self::open(database, environment)
    }

    #[cfg(feature = "test-utils")]
    pub fn for_loopback_tests(database: Database) -> McpResult<Self> {
        let environment = Environment {
            network: Network::loopback()?,
            retries: RetryDelays {
                first: Duration::from_millis(10),
                longest: Duration::from_millis(40),
            },
        };
        Self::open(database, environment)
    }

    fn open(database: Database, environment: Environment) -> McpResult<Self> {
        let Environment { network, retries } = environment;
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
            retries,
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
