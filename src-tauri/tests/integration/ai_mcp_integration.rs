mod auth;
mod catalogue;
mod results;
mod transport;

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::{
    AccessBoard, AccessDefaults, AccessWatch, ApprovalDesk, PermissionSnapshot,
};
use sqllumen_lib::ai::harness::events::{
    EventPublisher, OperationBoard, SilentEventSink, ToolEventParts, ToolEventPublisher,
};
use sqllumen_lib::ai::harness::session::{
    CallId, CallIdentity, ChatId, ConnectedSessionId, TurnId,
};
use sqllumen_lib::ai::mcp::{Authentication, Destination, Mcp, McpError, ToolSelection};
use sqllumen_lib::ai::tool_results::{ChatResults, INLINE_LIMIT_BYTES, KIB};
use sqllumen_lib::ai::tools::contracts::*;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;
use tokio_util::task::AbortOnDropHandle;
use uuid::Uuid;

use crate::common::{ensure_fake_backend_once, test_db_fk_enabled};

static TRANSPORT: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/mcp_transport.json")).unwrap()
});
static CATALOGUE: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/mcp_catalogue.json")).unwrap()
});
static AUTH: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/mcp_auth.json")).unwrap()
});
static RESULTS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../fixtures/assistant/mcp_results.json")).unwrap()
});
const SEARCH: &str = "search_remote_tools";
const CALL: &str = "call_remote_tool";
const WAIT: Duration = Duration::from_millis(1500);
const FRAME: usize = 32 * KIB * KIB;

fn text(value: &Value) -> String {
    value.as_str().unwrap().to_owned()
}

async fn wait_until_connected(owner: &Mcp) {
    while !owner.servers()[0].connected {
        tokio::task::yield_now().await;
    }
}

fn call_envelope(server: &str, tool: &str, arguments: &Value) -> Value {
    json!({
        "server": server,
        "tool": tool,
        "arguments": arguments,
    })
}

struct Chat {
    session: ConnectedSessionId,
    chat: ChatId,
    turn: TurnId,
    access: AccessWatch,
    results: ChatResults,
    operations: Arc<OperationBoard>,
}

impl Chat {
    fn new() -> Self {
        let board = Arc::new(AccessBoard::new(AccessDefaults::default()));
        let chat = ChatId::generate();
        board.register_chat(&chat);
        Self {
            session: ConnectedSessionId::generate(),
            access: AccessWatch::new(board, chat.clone()),
            chat,
            turn: TurnId::generate(),
            results: ChatResults::unavailable(),
            operations: Arc::default(),
        }
    }

    fn scope<'scope>(
        &'scope self,
        permissions: &'scope PermissionSnapshot,
    ) -> AvailabilityScope<'scope> {
        AvailabilityScope {
            session: &self.session,
            chat: &self.chat,
            permissions: &permissions.effective,
        }
    }

    fn names(&self, owner: &Mcp) -> Vec<String> {
        let permissions = self.access.current().unwrap();
        owner
            .tools(&self.scope(&permissions))
            .into_iter()
            .map(|spec| spec.definition.name)
            .collect()
    }

    fn invocation(&self, owner: &Mcp, request: (&str, &Value)) -> ToolInvocation {
        let (tool, arguments) = request;
        let permissions = self.access.current().unwrap();
        let scope = self.scope(&permissions);
        let input = owner
            .validate(&ValidationRequest {
                tool,
                arguments,
                scope: &scope,
            })
            .unwrap();
        let identity = CallIdentity {
            session: self.session.clone(),
            chat: self.chat.clone(),
            connection_id: self.session.as_str().into(),
            turn: self.turn.clone(),
            call: CallId::generate(),
            pool_generation: None,
        };
        let publisher = EventPublisher::new(Arc::new(SilentEventSink));
        let events = ToolEventPublisher::new(ToolEventParts {
            publisher: publisher.clone(),
            operations: self.operations.clone(),
            identity: identity.clone(),
            environment: None,
        });
        let kind = match tool {
            SEARCH => ToolKind::RemoteDiscovery,
            _ => ToolKind::Remote,
        };
        ToolInvocation {
            identity,
            tool: tool.into(),
            kind,
            input,
            permissions,
            access: self.access.clone(),
            cancellation: CancellationToken::new(),
            budget: RemainingBudget {
                max_result_bytes: INLINE_LIMIT_BYTES,
            },
            events,
            results: self.results.clone(),
            approvals: ApprovalDesk::new(publisher),
        }
    }

    fn tool_definitions(&self, owner: &Mcp) -> Value {
        let permissions = self.access.current().unwrap();
        let specs: Vec<_> = owner
            .tools(&self.scope(&permissions))
            .into_iter()
            .map(|spec| {
                json!({
                    "name": spec.definition.name,
                    "description": spec.definition.description,
                    "parameters": spec.definition.parameters,
                })
            })
            .collect();
        Value::Array(specs)
    }

    async fn search_raw(&self, owner: &Mcp, query: &Value) -> Value {
        let invocation = self.invocation(owner, (SEARCH, query));
        let outcome = owner.execute(invocation).await;
        let ToolPayload::Text(result) = outcome.payload else {
            panic!("search failed")
        };
        serde_json::from_str(&result.text).unwrap()
    }

    async fn select(&self, owner: &Mcp, query: &str) -> Value {
        let found = self.search_raw(owner, &CATALOGUE[query]).await;
        let entry = found["matches"][0].clone();
        assert!(entry.get("tool").is_none());
        assert!(entry["server"].is_string());
        assert!(entry["name"].is_string());
        assert!(entry["description"].is_string());
        assert!(entry["shortened"].is_boolean());
        assert!(entry["parameters"].is_object());
        assert_eq!(json!(self.names(owner)), CATALOGUE["initial"]);
        entry
    }

    async fn call(&self, owner: &Mcp) -> ToolInvocation {
        let entry = self.select(owner, "search").await;
        let envelope = call_envelope(
            &text(&entry["server"]),
            &text(&entry["name"]),
            &CATALOGUE["arguments"],
        );
        self.invocation(owner, (CALL, &envelope))
    }
}

struct Fixture {
    database: Arc<Mutex<rusqlite::Connection>>,
    owner: Mcp,
    id: Uuid,
    chat: Chat,
    remote: Arc<Remote>,
    _task: AbortOnDropHandle<()>,
}

impl Fixture {
    async fn new(authentication: Authentication) -> Self {
        ensure_fake_backend_once();
        let database = Arc::new(Mutex::new(test_db_fk_enabled()));
        let owner = Mcp::for_loopback_tests(database.clone()).unwrap();
        let Hosted { remote, task } = Remote::host().await;
        let endpoint = format!("{}/mcp", remote.origin);
        let id = owner
            .configure(
                None,
                Destination {
                    name: text(&TRANSPORT["name"]),
                    endpoint,
                    authentication,
                },
            )
            .unwrap();
        Self {
            database,
            owner,
            id,
            chat: Chat::new(),
            remote,
            _task: task,
        }
    }

    async fn connected() -> Self {
        let fixture = Self::new(Authentication::Bearer).await;
        fixture.authenticate();
        fixture.owner.refresh(fixture.id).await.unwrap();
        fixture
    }

    fn authenticate(&self) {
        self.owner
            .authenticate(self.id, text(&TRANSPORT["secret"]))
            .unwrap();
        self.owner.enable(self.id, true).unwrap();
    }

    fn disable_lookup(&self) {
        let selection = ToolSelection {
            names: vec![text(&CATALOGUE["tool"]["name"])],
            enabled: false,
        };
        self.owner.select_tools(self.id, selection).unwrap();
    }
}

struct Hosted {
    remote: Arc<Remote>,
    task: AbortOnDropHandle<()>,
}

#[derive(Default)]
struct Remote {
    origin: String,
    authorization_server: Mutex<Option<String>>,
    records: Mutex<Vec<Request>>,
    pages: Mutex<Vec<Value>>,
    mode: Mutex<&'static str>,
    accepted: Notify,
    release: Notify,
    stopped: Notify,
}

struct Request {
    path: String,
    headers: HashMap<String, String>,
    body: String,
    rpc: Value,
}

impl Remote {
    async fn host() -> Hosted {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let remote = Arc::new(Remote {
            origin: format!("http://{}", listener.local_addr().unwrap()),
            ..Remote::default()
        });
        let task = tokio::spawn(remote.clone().listen(listener));
        Hosted {
            remote,
            task: AbortOnDropHandle::new(task),
        }
    }

    fn mode(&self, mode: &'static str) {
        *self.mode.lock().unwrap() = mode;
    }
    fn current(&self) -> &'static str {
        *self.mode.lock().unwrap()
    }
    fn pages(&self, pages: Vec<Value>) {
        *self.pages.lock().unwrap() = pages;
    }

    async fn listen(self: Arc<Self>, listener: TcpListener) {
        while let Ok((stream, _)) = listener.accept().await {
            tokio::spawn(self.clone().serve(stream));
        }
    }

    async fn serve(self: Arc<Self>, mut stream: TcpStream) {
        let Some(request) = read_request(&mut stream).await else {
            return;
        };
        let rpc = request.rpc.clone();
        let path = request.path.clone();
        let resumed = request.headers.contains_key("last-event-id");
        self.records.lock().unwrap().push(request);
        let reply = match rpc["method"].as_str() {
            Some("initialize") => Reply::rpc(&rpc, &TRANSPORT["initialize"]).session(),
            Some("notifications/initialized") => Reply::status("202 Accepted"),
            Some("notifications/cancelled") => {
                self.stopped.notify_one();
                Reply::status("202 Accepted")
            }
            Some("tools/list") => self.list(&rpc),
            Some("tools/call") => self.call(&rpc).await,
            _ if resumed => self.resume(),
            _ => self.oauth(&path),
        };
        reply.write(&mut stream).await;
    }

    fn sequence(&self) -> Value {
        let records = self.records.lock().unwrap();
        Value::Array(records.iter().filter_map(invocation_record).collect())
    }

    fn list(&self, rpc: &Value) -> Reply {
        let mut pages = self.pages.lock().unwrap();
        if pages.is_empty() {
            return Reply::rpc(rpc, &json!({"tools":[CATALOGUE["tool"]]}));
        }
        Reply::rpc(rpc, &pages.remove(0))
    }
}

fn invocation_record(request: &Request) -> Option<Value> {
    let method = request.rpc.get("method")?;
    if method == "tools/call" {
        return Some(request.rpc["params"].clone());
    }
    Some(method.clone())
}

async fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut bytes = Vec::new();
    while !bytes.ends_with(b"\r\n\r\n") {
        bytes.push(stream.read_u8().await.ok()?);
    }
    let raw = String::from_utf8(bytes).unwrap();
    let mut lines = raw.lines();
    let first = lines.next()?;
    let path = first.split_whitespace().nth(1)?.to_owned();
    let headers: HashMap<_, _> = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(key, value)| (key.to_lowercase(), value.trim().to_owned()))
        .collect();
    let size = headers
        .get("content-length")
        .map(|size| size.parse().unwrap())
        .unwrap_or_default();
    let mut body = vec![0; size];
    stream.read_exact(&mut body).await.ok()?;
    let body = String::from_utf8(body).unwrap();
    let rpc = serde_json::from_str(&body).unwrap_or(Value::Null);
    Some(Request {
        path,
        headers,
        body,
        rpc,
    })
}

struct Reply {
    status: &'static str,
    headers: String,
    content: String,
}

impl Reply {
    fn status(status: &'static str) -> Self {
        Self {
            status,
            headers: "Content-Type: application/json\r\n".into(),
            content: String::new(),
        }
    }
    fn json(body: &Value) -> Self {
        Self {
            content: body.to_string(),
            ..Self::status("200 OK")
        }
    }
    fn rpc(request: &Value, result: &Value) -> Self {
        Self::json(&json!({"jsonrpc":"2.0","id":request["id"],"result":result}))
    }
    fn session(mut self) -> Self {
        self.headers.push_str("Mcp-Session-Id: fixture-session\r\n");
        self
    }
    async fn write(self, stream: &mut TcpStream) {
        if self.status.is_empty() {
            return;
        }
        let head = format!(
            "HTTP/1.1 {}\r\n{}Connection: close\r\n\r\n",
            self.status, self.headers
        );
        if stream.write_all(head.as_bytes()).await.is_err() {
            return;
        }
        let _delivery = fragments(stream, &self.content).await;
    }
}

async fn fragments(stream: &mut TcpStream, content: &str) -> std::io::Result<()> {
    const FRAGMENT: usize = 7;
    const BLOCK: usize = 16 * KIB;
    let chunk = match content.len() > KIB {
        true => BLOCK,
        false => FRAGMENT,
    };
    for bytes in content.as_bytes().chunks(chunk) {
        stream.write_all(bytes).await?;
        tokio::task::yield_now().await;
    }
    Ok(())
}
