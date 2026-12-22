use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::transport::Network;
use super::{Database, Mcp, McpError, McpResult, State, credentials};
use crate::db::settings::{get_setting, set_setting};

const SETTINGS_KEY: &str = "assistant.mcp.servers.v1";
const MAX_LABEL_BYTES: usize = 256;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Authentication {
    Bearer,
    ApiKey,
    OAuth {
        issuer: Option<String>,
        client_id: Option<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Destination {
    pub name: String,
    pub endpoint: String,
    pub authentication: Authentication,
}

impl Destination {
    fn validate(&self, network: &Network) -> McpResult<()> {
        let invalid_name = self.name.trim().is_empty() || self.name.len() > MAX_LABEL_BYTES;
        if invalid_name {
            return Err(McpError::InvalidDestination);
        }
        network.url(&self.endpoint)?;
        if let Authentication::OAuth {
            issuer: Some(issuer),
            ..
        } = &self.authentication
        {
            network.url(issuer)?;
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Server {
    pub id: Uuid,
    pub destination: Destination,
    pub enabled: bool,
    pub disabled_tools: BTreeSet<String>,
    pub(super) credential: Option<Uuid>,
}

impl Server {
    fn allow_tool(&mut self, name: &str, enabled: bool) {
        if enabled {
            self.disabled_tools.remove(name);
            return;
        }
        self.disabled_tools.insert(name.to_owned());
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolSummary {
    pub name: String,
    pub description: String,
    pub enabled: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerSnapshot {
    pub id: Uuid,
    pub destination: Destination,
    pub enabled: bool,
    pub has_credential: bool,
    pub connected: bool,
    pub tools: Vec<ToolSummary>,
    pub error: Option<McpError>,
}

pub(super) fn load(database: &Database, network: &Network) -> McpResult<BTreeMap<Uuid, Server>> {
    let connection = database.lock().map_err(|_| McpError::Storage.report())?;
    let saved = get_setting(&connection, SETTINGS_KEY).map_err(|_| McpError::Storage.report())?;
    let Some(json) = saved else {
        return Ok(BTreeMap::new());
    };
    let servers: BTreeMap<Uuid, Server> =
        serde_json::from_str(&json).map_err(|_| McpError::Storage.report())?;
    for (id, server) in &servers {
        if id != &server.id {
            return Err(McpError::Storage.report());
        }
        server.destination.validate(network)?;
    }
    Ok(servers)
}

impl Mcp {
    pub fn servers(&self) -> Vec<ServerSnapshot> {
        let state = self.state();
        state
            .servers
            .values()
            .map(|server| state.snapshot(server))
            .collect()
    }

    pub fn configure(&self, id: Option<Uuid>, destination: Destination) -> McpResult<Uuid> {
        destination.validate(&self.0.network)?;
        let mut state = self.state();
        let previous = id.map(|id| state.server(id).cloned()).transpose()?;
        let id = id.unwrap_or_else(Uuid::new_v4);
        let unchanged = previous.as_ref().is_some_and(|server| {
            server.destination.endpoint == destination.endpoint
                && server.destination.authentication == destination.authentication
        });
        let mut server = previous.clone().unwrap_or_else(|| Server {
            id,
            destination: destination.clone(),
            enabled: false,
            disabled_tools: BTreeSet::new(),
            credential: None,
        });
        server.destination = destination;
        if unchanged {
            self.save(&mut state, server)?;
            return Ok(id);
        }
        server.enabled = false;
        server.credential = None;
        self.replace(&mut state, server)?;
        drop(state);
        if let Some(old) = previous {
            credentials::remove(&old)?;
        }
        Ok(id)
    }

    pub fn remove(&self, id: Uuid) -> McpResult<()> {
        let mut state = self.state();
        let old = state.server(id)?.clone();
        let mut next = state.servers.clone();
        next.remove(&id);
        self.persist(&mut state, next)?;
        state.invalidate(id);
        drop(state);
        credentials::remove(&old)
    }

    pub fn is_enabled(&self, id: Uuid) -> bool {
        self.state().server(id).is_ok_and(|server| server.enabled)
    }

    pub fn enable(&self, id: Uuid, enabled: bool) -> McpResult<()> {
        let mut state = self.state();
        let server = state.server(id)?.clone();
        if server.enabled == enabled {
            return Ok(());
        }
        self.replace(&mut state, Server { enabled, ..server })
    }

    pub fn select_tools(&self, id: Uuid, selection: ToolSelection) -> McpResult<()> {
        let mut state = self.state();
        let mut server = state.server(id)?.clone();
        let all_known = selection
            .names
            .iter()
            .all(|name| state.knows_tool(id, name));
        if !all_known {
            return Err(McpError::Invalidated.report());
        }
        if selection.names.is_empty() {
            return Ok(());
        }
        for name in &selection.names {
            server.allow_tool(name, selection.enabled);
        }
        self.save(&mut state, server)?;
        for name in &selection.names {
            state.forget_selection(id, name);
        }
        Ok(())
    }

    pub(super) fn replace(&self, state: &mut State, server: Server) -> McpResult<()> {
        let id = server.id;
        self.save(state, server)?;
        state.invalidate(id);
        Ok(())
    }

    fn save(&self, state: &mut State, server: Server) -> McpResult<()> {
        let mut next = state.servers.clone();
        next.insert(server.id, server);
        self.persist(state, next)
    }

    fn persist(&self, state: &mut State, next: BTreeMap<Uuid, Server>) -> McpResult<()> {
        let json = serde_json::to_string(&next).map_err(|_| McpError::Storage.report())?;
        let connection = self
            .0
            .database
            .lock()
            .map_err(|_| McpError::Storage.report())?;
        set_setting(&connection, SETTINGS_KEY, &json).map_err(|_| McpError::Storage.report())?;
        state.servers = next;
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ToolSelection {
    pub names: Vec<String>,
    pub enabled: bool,
}

impl State {
    fn knows_tool(&self, id: Uuid, name: &str) -> bool {
        self.catalogues
            .get(&id)
            .is_some_and(|catalogue| catalogue.tools.contains_key(name))
    }

    fn snapshot(&self, server: &Server) -> ServerSnapshot {
        let catalogue = self.catalogues.get(&server.id);
        let tools = catalogue
            .into_iter()
            .flat_map(|catalogue| catalogue.tools.values())
            .map(|tool| ToolSummary {
                name: tool.name.clone(),
                description: format!("External tool {}: {}", tool.name, tool.description),
                enabled: !server.disabled_tools.contains(&tool.name),
            })
            .collect();
        ServerSnapshot {
            id: server.id,
            destination: server.destination.clone(),
            enabled: server.enabled,
            has_credential: server.credential.is_some(),
            connected: catalogue.is_some_and(|catalogue| catalogue.current()),
            tools,
            error: self.failures.get(&server.id).copied(),
        }
    }
}
