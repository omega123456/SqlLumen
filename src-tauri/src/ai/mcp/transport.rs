use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, Weak};
use std::time::Duration;

use reqwest::{Client, Url, header::HeaderMap};
use rmcp::service::{NotificationContext, RunningService, ServiceError};
use rmcp::transport::StreamableHttpClientTransport;
use rmcp::transport::streamable_http_client::{
    StreamableHttpClientTransportConfig, StreamableHttpError,
};
use rmcp::{ClientHandler, RoleClient, ServiceExt};
use tokio::runtime::{Builder, Handle};
use tokio_util::sync::CancellationToken;
use tokio_util::task::AbortOnDropHandle;
use uuid::Uuid;

use super::credentials::Access;
use super::{Core, Mcp, McpError, McpResult};
use crate::ai::tool_results::KIB;

pub(super) const FRAME_BYTES: usize = 32 * KIB * KIB;
const ERROR_BYTES: usize = 64 * KIB;
pub(super) const DEADLINE: Duration = Duration::from_secs(30);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_ENDPOINT_BYTES: usize = 4096;

struct Worker {
    shutdown: CancellationToken,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl Drop for Worker {
    fn drop(&mut self) {
        self.shutdown.cancel();
        let Some(thread) = self.thread.take() else {
            return;
        };
        if thread.thread().id() == std::thread::current().id() {
            return;
        }
        if thread.join().is_err() {
            tracing::warn!("MCP transport stopped unexpectedly");
        }
    }
}

#[derive(Clone)]
pub(super) struct Network {
    pub runtime: Handle,
    _worker: Arc<Worker>,
    fixture: bool,
}

impl Network {
    pub fn new() -> McpResult<Self> {
        let runtime = Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|_| McpError::Unavailable.report())?;
        let handle = runtime.handle().clone();
        let shutdown = CancellationToken::new();
        let signal = shutdown.clone();
        let thread = std::thread::Builder::new()
            .name("mcp-transport".into())
            .spawn(move || {
                let _private =
                    tracing::subscriber::set_default(tracing::subscriber::NoSubscriber::default());
                runtime.block_on(signal.cancelled());
                runtime.shutdown_background();
            })
            .map_err(|_| McpError::Unavailable.report())?;
        Ok(Self {
            runtime: handle,
            _worker: Arc::new(Worker {
                shutdown,
                thread: Some(thread),
            }),
            fixture: false,
        })
    }

    #[cfg(feature = "test-utils")]
    pub fn loopback() -> McpResult<Self> {
        Ok(Self {
            fixture: true,
            ..Self::new()?
        })
    }

    pub fn url(&self, text: &str) -> McpResult<Url> {
        let url = Url::parse(text).map_err(|_| McpError::InvalidDestination)?;
        let unsafe_url = text.len() > MAX_ENDPOINT_BYTES
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || url.host_str().is_none();
        if unsafe_url {
            return Err(McpError::InvalidDestination);
        }
        let host = url.host_str().ok_or(McpError::InvalidDestination)?;
        let fixture = self.fixture && url.scheme() == "http" && host == "127.0.0.1";
        if fixture {
            return Ok(url);
        }
        let forbidden = url.scheme() != "https"
            || host.trim_end_matches('.').ends_with("localhost")
            || host
                .trim_matches(['[', ']'])
                .parse::<IpAddr>()
                .is_ok_and(|ip| !public_address(ip));
        if forbidden {
            return Err(McpError::InvalidDestination);
        }
        Ok(url)
    }

    pub async fn resolve(&self, url: &Url) -> McpResult<Vec<SocketAddr>> {
        let host = url
            .host_str()
            .ok_or(McpError::InvalidDestination)?
            .trim_matches(['[', ']']);
        let port = url
            .port_or_known_default()
            .ok_or(McpError::InvalidDestination)?;
        let addresses =
            tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::lookup_host((host, port)))
                .await
                .map_err(|_| McpError::TimedOut)?
                .map_err(|_| McpError::Unavailable)?
                .collect::<Vec<_>>();
        let allowed = |address: &SocketAddr| {
            public_address(address.ip()) || (self.fixture && address.ip() == Ipv4Addr::LOCALHOST)
        };
        let safe = !addresses.is_empty() && addresses.iter().all(allowed);
        if !safe {
            return Err(McpError::InvalidDestination);
        }
        Ok(addresses)
    }

    pub async fn client(&self, url: &Url, headers: HeaderMap) -> McpResult<Client> {
        let host = url.host_str().ok_or(McpError::InvalidDestination)?;
        let addresses = self.resolve(url).await?;
        crate::http_client_builder()
            .redirect(reqwest::redirect::Policy::none())
            .retry(reqwest::retry::never())
            .http1_only()
            .pool_max_idle_per_host(0)
            .resolve_to_addrs(host, &addresses)
            .connect_timeout(CONNECT_TIMEOUT)
            .default_headers(headers)
            .build()
            .map_err(|_| McpError::Unavailable)
    }
}

fn public_address(address: IpAddr) -> bool {
    match address.to_canonical() {
        IpAddr::V4(address) => public_ipv4(address),
        IpAddr::V6(address) => {
            let first = address.segments()[0];
            let global_unicast = (0x2000..=0x3fff).contains(&first);
            let transition = first == 0x2002 || address.segments()[..2] == [0x2001, 0];
            let documentation = address.segments()[..2] == [0x2001, 0xdb8]
                || first == 0x3fff && address.segments()[1] < 0x1000;
            let protocol_assignment = first == 0x2001 && address.segments()[1] < 0x200;
            global_unicast && !transition && !documentation && !protocol_assignment
        }
    }
}

fn public_ipv4(address: Ipv4Addr) -> bool {
    let [network, subnet, ..] = address.octets();
    let reserved = network == 0
        || network >= 224
        || address.is_private()
        || address.is_link_local()
        || address.is_loopback()
        || address.is_documentation()
        || address.octets()[..3] == [192, 0, 0];
    let shared = network == 100 && (64..=127).contains(&subnet);
    let benchmark = network == 198 && matches!(subnet, 18 | 19);
    !reserved && !shared && !benchmark
}

pub(super) type Service = RunningService<RoleClient, Listener>;

pub(super) struct Listener {
    pub owner: Weak<Core>,
    pub id: Uuid,
    pub generation: Uuid,
    pub changed: CancellationToken,
}

impl ClientHandler for Listener {
    async fn on_tool_list_changed(&self, _: NotificationContext<RoleClient>) {
        self.changed.cancel();
        if let Some(core) = self.owner.upgrade() {
            Mcp(core).rediscover(self.id, self.generation);
        }
    }
}

pub(super) async fn connect(listener: Listener, url: Url, access: &Access) -> McpResult<Service> {
    let network = listener
        .owner
        .upgrade()
        .ok_or(McpError::Invalidated)?
        .network
        .clone();
    let client = network.client(&url, access.headers.clone()).await?;
    let config = StreamableHttpClientTransportConfig::with_uri(url.to_string())
        .max_json_response_size(FRAME_BYTES)
        .max_sse_event_size(FRAME_BYTES)
        .max_error_response_size(ERROR_BYTES)
        .reinit_on_expired_session(false);
    let task = network.runtime.spawn(async move {
        let transport = StreamableHttpClientTransport::with_client(client, config);
        listener
            .serve(transport)
            .await
            .map_err(|error| match error.is_authorization_required() {
                true => McpError::Authentication,
                false => McpError::Unavailable,
            })
    });
    AbortOnDropHandle::new(task)
        .await
        .map_err(|_| McpError::Unavailable)?
}

pub(super) fn failure(error: ServiceError) -> McpError {
    match error {
        ServiceError::Timeout { .. } => McpError::TimedOut,
        ServiceError::McpError(_) => McpError::Remote,
        ServiceError::TransportSend(error) => transport_error(error.error.downcast_ref()),
        _ => McpError::Unconfirmed,
    }
}

fn transport_error(error: Option<&StreamableHttpError<reqwest::Error>>) -> McpError {
    match error {
        Some(StreamableHttpError::SessionExpired) => McpError::SessionExpired,
        Some(StreamableHttpError::AuthRequired(_) | StreamableHttpError::InsufficientScope(_)) => {
            McpError::Authentication
        }
        Some(StreamableHttpError::HttpStatus(status)) if matches!(status.status, 401 | 403) => {
            McpError::Authentication
        }
        Some(StreamableHttpError::Client(error)) if error.is_timeout() => McpError::TimedOut,
        _ => McpError::Unconfirmed,
    }
}
