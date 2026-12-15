use std::time::Duration;

use jiff::{SignedDuration, Timestamp};
use reqwest::header::{AUTHORIZATION, HeaderMap, HeaderValue};
use rmcp::transport::auth::StoredCredentials;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Authentication, Mcp, McpError, McpResult, Server};
use crate::credentials::{delete_password, get_password, store_password};
use crate::timestamps::unix_seconds_now;

const API_KEY_HEADER: &str = "x-api-key";
const MAX_HEADER_BYTES: usize = 8192;
const RENEWAL_FRACTION_DIVISOR: i32 = 2;
pub(super) const RENEWAL_MARGIN: SignedDuration = SignedDuration::from_mins(1);

#[derive(Serialize, Deserialize)]
pub(super) struct Grant {
    pub credentials: StoredCredentials,
    pub resource: String,
    pub token_endpoint: String,
}

#[derive(Serialize, Deserialize)]
pub(super) enum Secret {
    Header(String),
    OAuth(Box<Grant>),
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    endpoint: String,
    authentication: Authentication,
    secret: Secret,
}

pub(super) struct Access {
    pub headers: HeaderMap,
    pub token: String,
    pub expires: Option<i64>,
}

impl Access {
    pub fn exposed(&self, value: &serde_json::Value) -> bool {
        match value {
            serde_json::Value::String(text) => text.contains(&self.token),
            serde_json::Value::Array(items) => items.iter().any(|item| self.exposed(item)),
            serde_json::Value::Object(fields) => fields
                .iter()
                .any(|(key, field)| key.contains(&self.token) || self.exposed(field)),
            _ => false,
        }
    }

    pub fn expired(&self) -> bool {
        self.expires
            .is_some_and(|deadline| deadline <= unix_seconds_now())
    }

    pub fn expires_within(&self, margin: SignedDuration) -> bool {
        self.remaining()
            .is_some_and(|remaining| remaining <= margin)
    }

    pub fn renewal_delay(&self) -> Option<Duration> {
        let remaining = self.remaining()?;
        let before_margin = remaining.saturating_sub(RENEWAL_MARGIN);
        let halfway = remaining / RENEWAL_FRACTION_DIVISOR;
        Duration::try_from(before_margin.max(halfway)).ok()
    }

    fn remaining(&self) -> Option<SignedDuration> {
        let deadline = Timestamp::from_second(self.expires?).ok()?;
        Some(deadline.duration_since(Timestamp::now()))
    }
}

impl Secret {
    pub fn access(&self, authentication: &Authentication) -> McpResult<Access> {
        let mut headers = HeaderMap::new();
        let token = self.token()?;
        let malformed = token.trim().is_empty() || token.len() > MAX_HEADER_BYTES;
        if malformed {
            return Err(McpError::Authentication);
        }
        let mut value = match authentication {
            Authentication::ApiKey => HeaderValue::from_str(&token),
            _ => HeaderValue::from_str(&format!("Bearer {token}")),
        }
        .map_err(|_| McpError::Authentication)?;
        value.set_sensitive(true);
        match authentication {
            Authentication::ApiKey => headers.insert(API_KEY_HEADER, value),
            _ => headers.insert(AUTHORIZATION, value),
        };
        Ok(Access {
            headers,
            token,
            expires: self.expiry()?,
        })
    }

    fn token(&self) -> McpResult<String> {
        match self {
            Self::Header(token) => Ok(token.clone()),
            Self::OAuth(grant) => {
                let response = serde_json::to_value(&grant.credentials.token_response)
                    .map_err(|_| McpError::Storage)?;
                response["access_token"]
                    .as_str()
                    .map(str::to_owned)
                    .ok_or(McpError::Authentication)
            }
        }
    }

    fn expiry(&self) -> McpResult<Option<i64>> {
        let Self::OAuth(grant) = self else {
            return Ok(None);
        };
        let response = serde_json::to_value(&grant.credentials.token_response)
            .map_err(|_| McpError::Storage)?;
        let Some(seconds) = response.get("expires_in") else {
            return Ok(None);
        };
        let lifetime = seconds.as_i64().ok_or(McpError::Authentication)?;
        let received = grant
            .credentials
            .token_received_at
            .and_then(|epoch| i64::try_from(epoch).ok())
            .ok_or(McpError::Authentication)?;
        let received =
            jiff::Timestamp::from_second(received).map_err(|_| McpError::Authentication)?;
        let expiry = received
            .checked_add(jiff::SignedDuration::from_secs(lifetime))
            .map_err(|_| McpError::Authentication)?;
        Ok(Some(expiry.as_second()))
    }
}

fn account(id: Uuid, slot: Uuid) -> String {
    format!("assistant:mcp:v1:{id}:{slot}")
}

pub(super) fn remove(server: &Server) -> McpResult<()> {
    let Some(slot) = server.credential else {
        return Ok(());
    };
    delete_password(&account(server.id, slot)).map_err(|_| McpError::Storage.report())
}

pub(super) fn load(server: &Server) -> McpResult<Secret> {
    let slot = server.credential.ok_or(McpError::Authentication)?;
    let json = get_password(&account(server.id, slot))
        .map_err(|_| McpError::Storage.report())?
        .ok_or(McpError::Authentication)?;
    let envelope: Envelope = serde_json::from_str(&json).map_err(|_| McpError::Storage.report())?;
    let matches = envelope.endpoint == server.destination.endpoint
        && envelope.authentication == server.destination.authentication;
    if !matches {
        return Err(McpError::Authentication);
    }
    Ok(envelope.secret)
}

pub(super) struct Login {
    pub server: Server,
    pub attempt: Uuid,
}

impl Mcp {
    pub fn sign_out(&self, id: Uuid) -> McpResult<()> {
        let mut state = self.state();
        let old = state.server(id)?.clone();
        let disconnected = Server {
            credential: None,
            ..old.clone()
        };
        self.replace(&mut state, disconnected)?;
        drop(state);
        remove(&old)
    }

    pub fn authenticate(&self, id: Uuid, value: String) -> McpResult<()> {
        let login = self.begin_login(id)?;
        if matches!(
            login.server.destination.authentication,
            Authentication::OAuth { .. }
        ) {
            return Err(McpError::Authentication);
        }
        self.finish_login(login, Secret::Header(value))
    }

    pub(super) fn begin_login(&self, id: Uuid) -> McpResult<Login> {
        let mut state = self.state();
        let old = state.server(id)?.clone();
        let server = Server {
            credential: None,
            ..old.clone()
        };
        self.replace(&mut state, server.clone())?;
        remove(&old)?;
        let attempt = Uuid::new_v4();
        state.signing_in.insert(id, attempt);
        Ok(Login { server, attempt })
    }

    pub(super) fn finish_login(&self, login: Login, secret: Secret) -> McpResult<()> {
        let mut state = self.state();
        let id = login.server.id;
        if state.signing_in.get(&id) != Some(&login.attempt) {
            return Err(McpError::Invalidated);
        }
        state.signing_in.remove(&id);
        let server = Server {
            credential: Some(login.attempt),
            ..state.server(id)?.clone()
        };
        save(&server, secret)?;
        if let Err(error) = self.replace(&mut state, server.clone()) {
            remove(&server)?;
            return Err(error);
        }
        Ok(())
    }
}

pub(super) fn save(server: &Server, secret: Secret) -> McpResult<()> {
    secret.access(&server.destination.authentication)?;
    let slot = server.credential.ok_or(McpError::Authentication)?;
    let envelope = Envelope {
        endpoint: server.destination.endpoint.clone(),
        authentication: server.destination.authentication.clone(),
        secret,
    };
    let json = serde_json::to_string(&envelope).map_err(|_| McpError::Storage.report())?;
    store_password(&account(server.id, slot), &json).map_err(|_| McpError::Storage.report())
}
