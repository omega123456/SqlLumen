use std::sync::Arc;
use std::time::Duration;

use reqwest::{Method, Request, Url, header::HeaderMap};
use rmcp::transport::auth::{
    AuthorizationManager, AuthorizationMetadataSource, AuthorizationRequest, AuthorizationSession,
    CredentialStore, InMemoryCredentialStore, OAuthHttpClient, OAuthHttpClientFuture,
    OAuthHttpRequest,
};
use tauri::http::Response;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_util::sync::CancellationToken;
use tokio_util::task::AbortOnDropHandle;
use uuid::Uuid;

use super::credentials::{self, Access, Grant, Secret};
use super::transport::{DEADLINE, Network};
use super::{Authentication, Mcp, McpError, McpResult, Server};
use crate::ai::tool_results::KIB;
use crate::timestamps::unix_seconds_now;

const OAUTH_BYTES: usize = KIB * KIB;
const CALLBACK_BYTES: usize = 8 * KIB;
const BROWSER_TIMEOUT: Duration = Duration::from_mins(5);
const CALLBACK_PATH: &str = "/oauth/callback";
const CALLBACK_REPLY: &[u8] = b"HTTP/1.1 200 OK\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Type: text/plain\r\nReferrer-Policy: no-referrer\r\n\r\nReturn to SqlLumen to check sign-in.";

struct Adapter {
    network: Network,
    resource: Url,
    issuer: Url,
}

impl OAuthHttpClient for Adapter {
    fn execute(&self, operation: OAuthHttpRequest) -> OAuthHttpClientFuture<'_> {
        Box::pin(async move {
            let request =
                Request::try_from(operation.request).map_err(|_| "Invalid OAuth request")?;
            tokio::time::timeout(DEADLINE, self.send(request))
                .await
                .map_err(|_| "OAuth timeout")?
                .map_err(|error| error.message().into())
        })
    }
}

impl Adapter {
    async fn send(&self, request: Request) -> McpResult<Response<Vec<u8>>> {
        let url = self.network.url(request.url().as_str())?;
        let discovery = request.method() == Method::GET && url.origin() == self.resource.origin();
        if !discovery && url.origin() != self.issuer.origin() {
            return Err(McpError::InvalidDestination);
        }
        let client = self.network.client(&url, HeaderMap::new()).await?;
        let response = client
            .execute(request)
            .await
            .map_err(|_| McpError::Unavailable)?;
        bounded_response(response).await
    }
}

async fn bounded_response(mut response: reqwest::Response) -> McpResult<Response<Vec<u8>>> {
    let too_large = response
        .content_length()
        .is_some_and(|bytes| bytes > OAUTH_BYTES as u64);
    let rejected = response.status().is_redirection() || too_large;
    if rejected {
        return Err(McpError::InvalidMetadata);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| McpError::Unavailable)? {
        if chunk.len() > OAUTH_BYTES - body.len() {
            return Err(McpError::InvalidMetadata);
        }
        body.extend_from_slice(&chunk);
    }
    let mut result = Response::new(body);
    *result.status_mut() = response.status();
    *result.headers_mut() = response.headers().clone();
    Ok(result)
}

async fn validate_endpoint(network: &Network, authority: &Url, endpoint: &str) -> McpResult<()> {
    let url = network.url(endpoint)?;
    if url.origin() != authority.origin() {
        return Err(McpError::InvalidMetadata);
    }
    network.resolve(&url).await?;
    Ok(())
}

struct Authorization {
    manager: AuthorizationManager,
    store: InMemoryCredentialStore,
    token_endpoint: String,
    issuer: String,
}

impl Authorization {
    async fn discover(network: Network, server: &Server) -> McpResult<Self> {
        let Authentication::OAuth { issuer, .. } = &server.destination.authentication else {
            return Err(McpError::Authentication);
        };
        let resource = network.url(&server.destination.endpoint)?;
        let authority = network.url(issuer.as_deref().unwrap_or(resource.as_str()))?;
        let adapter = Adapter {
            network: network.clone(),
            resource: resource.clone(),
            issuer: authority.clone(),
        };
        let mut manager =
            AuthorizationManager::new_with_oauth_http_client(resource, Arc::new(adapter))
                .await
                .map_err(|_| McpError::Authentication)?;
        let resolution = manager
            .resolve_metadata()
            .await
            .map_err(|_| McpError::InvalidMetadata)?;
        if !matches!(
            resolution.source,
            AuthorizationMetadataSource::ProtectedResourceMetadata
        ) {
            return Err(McpError::InvalidMetadata);
        }
        let metadata = resolution.metadata;
        let actual = metadata.issuer.clone().ok_or(McpError::InvalidMetadata)?;
        let changed = issuer.as_ref().is_some_and(|expected| expected != &actual);
        if changed {
            return Err(McpError::InvalidMetadata);
        }
        let endpoints = [
            Some(&actual),
            Some(&metadata.authorization_endpoint),
            Some(&metadata.token_endpoint),
            metadata.registration_endpoint.as_ref(),
        ];
        for endpoint in endpoints.into_iter().flatten() {
            validate_endpoint(&network, &authority, endpoint).await?;
        }
        let token_endpoint = metadata.token_endpoint.clone();
        let store = InMemoryCredentialStore::new();
        manager.set_metadata(metadata);
        manager.set_credential_store(store.clone());
        Ok(Self {
            manager,
            store,
            token_endpoint,
            issuer: actual,
        })
    }

    async fn renew(mut self, grant: Grant) -> McpResult<Secret> {
        let changed = self.token_endpoint != grant.token_endpoint
            || grant.credentials.issuer.as_ref() != Some(&self.issuer);
        if changed {
            return Err(McpError::InvalidMetadata);
        }
        self.store
            .save(grant.credentials)
            .await
            .map_err(|_| McpError::Storage)?;
        let initialized = self
            .manager
            .initialize_from_store()
            .await
            .map_err(|_| McpError::Authentication)?;
        if !initialized {
            return Err(McpError::Authentication);
        }
        let authorization = self
            .manager
            .get_authorization_url(&[])
            .await
            .map_err(|_| McpError::InvalidMetadata)?;
        if resource(&authorization)? != grant.resource {
            return Err(McpError::InvalidMetadata);
        }
        self.manager
            .refresh_token()
            .await
            .map_err(|_| McpError::Authentication)?;
        saved_grant(self.store, grant.resource, self.token_endpoint).await
    }

    async fn login(self, server: &Server, browser: Browser) -> McpResult<Secret> {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(|_| McpError::Unavailable)?;
        let address = listener.local_addr().map_err(|_| McpError::Unavailable)?;
        let redirect = format!("http://{address}{CALLBACK_PATH}");
        let mut request = AuthorizationRequest::new(redirect.clone())
            .with_client_name("SqlLumen")
            .with_initial_scope_selection();
        if let Authentication::OAuth {
            client_id: Some(client_id),
            ..
        } = &server.destination.authentication
        {
            request = request.with_preregistered_client(client_id);
        }
        let session = AuthorizationSession::new(self.manager, request)
            .await
            .map_err(|_| McpError::Authentication)?;
        let url = session.get_authorization_url();
        let resource = resource(url)?;
        let state = query_parameter(url, "state")?;
        browser(url.to_owned())?;
        let callback = receive(listener, &redirect).await?;
        let received =
            query_parameter(callback.as_str(), "state").map_err(|_| McpError::InvalidCallback)?;
        if received != state {
            return Err(McpError::InvalidCallback);
        }
        if callback.query_pairs().any(|(name, _)| name == "error") {
            return Err(McpError::AuthorizationDenied);
        }
        session
            .handle_callback_url(callback.as_str())
            .await
            .map_err(|_| McpError::InvalidCallback)?;
        saved_grant(self.store, resource, self.token_endpoint).await
    }
}

fn resource(authorization: &str) -> McpResult<String> {
    query_parameter(authorization, "resource")
}

fn query_parameter(authorization: &str, name: &str) -> McpResult<String> {
    let url = Url::parse(authorization).map_err(|_| McpError::InvalidMetadata)?;
    url.query_pairs()
        .find(|(key, _)| key == name)
        .map(|(_, value)| value.into_owned())
        .ok_or(McpError::InvalidMetadata)
}

async fn saved_grant(
    store: InMemoryCredentialStore,
    resource: String,
    token_endpoint: String,
) -> McpResult<Secret> {
    let mut credentials = store
        .load()
        .await
        .map_err(|_| McpError::Storage)?
        .ok_or(McpError::Authentication)?;
    credentials.token_received_at = Some(
        unix_seconds_now()
            .try_into()
            .map_err(|_| McpError::Authentication)?,
    );
    Ok(Secret::OAuth(Box::new(Grant {
        credentials,
        resource,
        token_endpoint,
    })))
}

async fn receive(listener: TcpListener, redirect: &str) -> McpResult<Url> {
    let (mut stream, peer) = listener
        .accept()
        .await
        .map_err(|_| McpError::InvalidCallback)?;
    if !peer.ip().is_loopback() {
        return Err(McpError::InvalidCallback);
    }
    let request = read_headers(&mut stream).await?;
    let callback = parse_callback(&request, redirect);
    if stream.write_all(CALLBACK_REPLY).await.is_err() {
        tracing::warn!("MCP callback browser disconnected");
    }
    callback
}

async fn read_headers(stream: &mut TcpStream) -> McpResult<String> {
    let mut buffer = [0; CALLBACK_BYTES];
    let mut used = 0;
    while used < CALLBACK_BYTES {
        let read = stream
            .read(&mut buffer[used..])
            .await
            .map_err(|_| McpError::InvalidCallback)?;
        if read == 0 {
            break;
        }
        used += read;
        if buffer[..used].ends_with(b"\r\n\r\n") {
            return String::from_utf8(buffer[..used].to_vec())
                .map_err(|_| McpError::InvalidCallback);
        }
    }
    Err(McpError::InvalidCallback)
}

fn parse_callback(request: &str, redirect: &str) -> McpResult<Url> {
    let mut lines = request.lines();
    let target = lines
        .next()
        .and_then(|line| line.strip_prefix("GET "))
        .and_then(|line| line.strip_suffix(" HTTP/1.1"))
        .ok_or(McpError::InvalidCallback)?;
    let expected = Url::parse(redirect).map_err(|_| McpError::InvalidCallback)?;
    let hosts: Vec<_> = lines
        .filter_map(|line| line.split_once(':'))
        .filter(|(name, _)| name.eq_ignore_ascii_case("host"))
        .map(|(_, value)| value.trim())
        .collect();
    let valid = hosts == [expected.authority()]
        && target.starts_with("/oauth/callback?")
        && !target.contains('#');
    if !valid {
        return Err(McpError::InvalidCallback);
    }
    let callback = expected
        .join(target)
        .map_err(|_| McpError::InvalidCallback)?;
    let mut keys = std::collections::HashSet::new();
    for (key, value) in callback.query_pairs() {
        if value.is_empty() || !keys.insert(key) {
            return Err(McpError::InvalidCallback);
        }
    }
    let unambiguous = keys.contains("code") != keys.contains("error");
    let required = unambiguous && keys.contains("state");
    if !required {
        return Err(McpError::InvalidCallback);
    }
    Ok(callback)
}

pub type Browser = Box<dyn FnOnce(String) -> McpResult<()> + Send>;

pub struct BrowserLogin {
    pub browser: Browser,
    pub cancellation: CancellationToken,
}

impl Mcp {
    pub async fn authorize(&self, id: Uuid, request: BrowserLogin) -> McpResult<()> {
        let BrowserLogin {
            browser,
            cancellation,
        } = request;
        let login = self.begin_login(id)?;
        let server = login.server.clone();
        let network = self.0.network.clone();
        let task = self.0.network.runtime.spawn(async move {
            let auth = Authorization::discover(network, &server).await?;
            auth.login(&server, browser).await
        });
        let mut task = AbortOnDropHandle::new(task);
        let result = tokio::select! {
            biased;
            _ = cancellation.cancelled() => Err(McpError::Cancelled),
            _ = tokio::time::sleep(BROWSER_TIMEOUT) => Err(McpError::TimedOut),
            result = &mut task => result.unwrap_or(Err(McpError::Unavailable)),
        };
        self.finish_login(login, result.map_err(McpError::report)?)
    }

    pub async fn refresh_token(&self, id: Uuid) -> McpResult<()> {
        let _guard = self.0.renewal.lock().await;
        let server = self.state().server(id)?.clone();
        self.renew(&server, credentials::load(&server)?).await?;
        Ok(())
    }

    pub(super) async fn access(&self, server: &Server) -> McpResult<Access> {
        let _guard = self.0.renewal.lock().await;
        let secret = credentials::load(server)?;
        let access = secret.access(&server.destination.authentication)?;
        if !access.expired() {
            return Ok(access);
        }
        self.renew(server, secret).await
    }

    async fn renew(&self, server: &Server, secret: Secret) -> McpResult<Access> {
        let Secret::OAuth(grant) = secret else {
            return Err(McpError::Authentication);
        };
        let network = self.0.network.clone();
        let source = server.clone();
        let task = self.0.network.runtime.spawn(async move {
            let auth = Authorization::discover(network, &source).await?;
            auth.renew(*grant).await
        });
        let result = AbortOnDropHandle::new(task)
            .await
            .map_err(|_| McpError::Unavailable)?;
        let mut state = self.state();
        if state.server(server.id)? != server {
            return Err(McpError::Invalidated);
        }
        if let Some(old) = state.catalogues.remove(&server.id) {
            state.retire(&old);
        }
        let saved = result.and_then(|renewed| {
            let access = renewed.access(&server.destination.authentication)?;
            credentials::save(server, renewed)?;
            Ok(access)
        });
        if let Err(error) = saved {
            let disconnected = Server {
                credential: None,
                ..server.clone()
            };
            self.replace(&mut state, disconnected)?;
            state.failures.insert(server.id, error.report());
            credentials::remove(server)?;
        }
        saved
    }
}
