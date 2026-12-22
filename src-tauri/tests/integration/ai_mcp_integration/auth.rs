use super::*;
use crate::common::fake_credentials::queue_fake_credential_error;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::Url;
use sha2::{Digest, Sha256};
use sqllumen_lib::ai::mcp::{Browser, BrowserLogin};
use sqllumen_lib::db::settings::get_all_settings;

const RESOURCE: &str = "/mcp";
const TOKEN: &str = "/token";
const REGISTER: &str = "/register";
const METADATA: &str = "/.well-known/oauth-protected-resource/mcp";
const ISSUER: &str = "/.well-known/oauth-authorization-server";

impl Remote {
    pub(super) fn oauth(&self, path: &str) -> Reply {
        let origin = &self.origin;
        match path {
            RESOURCE => Reply::status("405 Method Not Allowed"),
            METADATA => self.metadata(),
            ISSUER => Reply::json(
                &json!({"issuer":origin,"authorization_endpoint":format!("{origin}/authorize"),"token_endpoint":format!("{origin}/token"),"registration_endpoint":format!("{origin}/register"),"code_challenge_methods_supported":["S256"]}),
            ),
            REGISTER => self.registration(),
            TOKEN => self.token(),
            _ => Reply::status("404 Not Found"),
        }
    }

    fn delegate(&self, authorization_server: Option<&str>) {
        *self.authorization_server.lock().unwrap() = authorization_server.map(str::to_owned);
    }

    fn registration(&self) -> Reply {
        if self.current() == "unregistered" {
            return Reply {
                status: "400 Bad Request",
                ..Reply::json(&AUTH["denied"])
            };
        }
        let records = self.records.lock().unwrap();
        let request = records
            .iter()
            .rev()
            .find(|record| record.path == REGISTER)
            .unwrap();
        let mut response = AUTH["registration"].clone();
        response["redirect_uris"] = request.rpc["redirect_uris"].clone();
        Reply::json(&response)
    }

    fn metadata(&self) -> Reply {
        let resource = format!("{}/mcp", self.origin);
        let authorization_server = self
            .authorization_server
            .lock()
            .unwrap()
            .clone()
            .unwrap_or_else(|| self.origin.clone());
        let mut body = json!({"resource":resource,"authorization_servers":[authorization_server]});
        match self.current() {
            "other" => body["resource"] = json!(format!("{}/other", self.origin)),
            "redirect" => {
                return Reply {
                    headers: format!("Location: {}/redirected\r\n", self.origin),
                    ..Reply::status("302 Found")
                };
            }
            "large" => body["padding"] = json!(" ".repeat(KIB * KIB)),
            _ => (),
        }
        Reply::json(&body)
    }

    fn token(&self) -> Reply {
        match self.current() {
            "renew" => Reply::json(&AUTH["renewed"]),
            "short" => Reply::json(&AUTH["short"]),
            "expired" => Reply::json(&AUTH["expired"]),
            "unavailable" => Reply::status("503 Service Unavailable"),
            "revoked" => Reply {
                status: "400 Bad Request",
                ..Reply::json(&AUTH["denied"])
            },
            _ => Reply::json(&AUTH["token"]),
        }
    }

    fn paths(&self) -> Value {
        let records = self.records.lock().unwrap();
        json!(
            records
                .iter()
                .map(|record| &record.path)
                .collect::<Vec<_>>()
        )
    }
}

fn browser(mode: &'static str, sender: tokio::sync::oneshot::Sender<Url>) -> Browser {
    Box::new(move |url| {
        let url = Url::parse(&url).unwrap();
        let fields: HashMap<_, _> = url.query_pairs().into_owned().collect();
        let mut callback = Url::parse(&fields["redirect_uri"]).unwrap();
        let state = match mode {
            "bad" => text(&AUTH["badState"]),
            _ => fields["state"].clone(),
        };
        callback.query_pairs_mut().append_pair("state", &state);
        let key = match mode {
            "deny" => "error",
            _ => "code",
        };
        callback
            .query_pairs_mut()
            .append_pair(key, &text(&AUTH[key]));
        sender.send(url).unwrap();
        tokio::spawn(async move { sqllumen_lib::http_client().get(callback).send().await.ok() });
        Ok(())
    })
}

async fn oauth() -> Fixture {
    Fixture::new(Authentication::OAuth {
        issuer: None,
        client_id: None,
    })
    .await
}

async fn login(fixture: &Fixture, mode: &'static str) -> Result<Url, McpError> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let request = BrowserLogin {
        browser: browser(mode, sender),
        cancellation: CancellationToken::new(),
    };
    let authorization = fixture.owner.authorize(fixture.id, request);
    tokio::time::timeout(WAIT, authorization).await.unwrap()?;
    Ok(receiver.await.unwrap())
}

fn assert_exchange(remote: &Remote, url: Url) {
    let fields: HashMap<_, _> = url.query_pairs().into_owned().collect();
    let records = remote.records.lock().unwrap();
    let registration = records
        .iter()
        .find(|record| record.path == REGISTER)
        .unwrap();
    let body: Value = serde_json::from_str(&registration.body).unwrap();
    assert_eq!(body["redirect_uris"], json!([fields["redirect_uri"]]));
    let mut exchanges = records
        .iter()
        .filter(|record| record.path == TOKEN)
        .map(|record| {
            let mut form = url.clone();
            form.set_query(Some(&record.body));
            form.query_pairs().into_owned().collect::<HashMap<_, _>>()
        });
    let first = exchanges.next().unwrap();
    let second = exchanges.next().unwrap();
    assert_eq!(fields["client_id"], AUTH["client"]);
    assert_eq!(fields["code_challenge_method"], AUTH["method"]);
    assert_eq!(
        fields["code_challenge"],
        URL_SAFE_NO_PAD.encode(Sha256::digest(&first["code_verifier"]))
    );
    assert_eq!(fields["resource"], format!("{}{RESOURCE}", remote.origin));
    assert_eq!(first["resource"], fields["resource"]);
    assert_eq!(first["code"], AUTH["code"]);
    assert_eq!(second["resource"], fields["resource"]);
    assert_eq!(second["refresh_token"], AUTH["token"]["refresh_token"]);
}

#[tokio::test]
async fn browser_login_registration_refresh_and_revocation() {
    let fixture = oauth().await;
    let url = login(&fixture, "ok").await.unwrap();
    assert!(!fixture.owner.servers()[0].enabled);
    fixture.remote.mode("renew");
    fixture.owner.refresh_token(fixture.id).await.unwrap();
    assert_eq!(fixture.remote.paths(), AUTH["requests"]);
    assert_exchange(&fixture.remote, url);
    fixture.owner.enable(fixture.id, true).unwrap();
    fixture.owner.refresh(fixture.id).await.unwrap();
    assert_header(&fixture.remote, "authorization", &AUTH["oauthHeader"]);
    fixture.remote.mode("revoked");
    assert_eq!(
        fixture.owner.refresh_token(fixture.id).await,
        Err(McpError::Authentication)
    );
    assert!(!fixture.owner.servers()[0].connected);
    assert!(!fixture.owner.servers()[0].has_credential);
    fixture.owner.sign_out(fixture.id).unwrap();
    assert_eq!(
        fixture.owner.refresh(fixture.id).await,
        Err(McpError::Authentication)
    );
}

fn initialize_params(remote: &Remote) -> Value {
    let records = remote.records.lock().unwrap();
    let init = records
        .iter()
        .find(|record| record.rpc["method"] == "initialize")
        .unwrap();
    init.rpc["params"].clone()
}

fn assert_header(remote: &Remote, header: &str, value: &Value) {
    let records = remote.records.lock().unwrap();
    let init = records
        .iter()
        .find(|record| record.rpc["method"] == "initialize")
        .unwrap();
    assert_eq!(init.headers[header], *value);
}

fn initialize_authorizations(remote: &Remote) -> Value {
    let records = remote.records.lock().unwrap();
    records
        .iter()
        .filter(|record| record.rpc["method"] == "initialize")
        .map(|record| json!(record.headers["authorization"]))
        .collect()
}

fn method_count(remote: &Remote, method: &str) -> usize {
    let records = remote.records.lock().unwrap();
    records
        .iter()
        .filter(|record| record.rpc["method"] == method)
        .count()
}

fn call_authorizations(remote: &Remote) -> Value {
    let records = remote.records.lock().unwrap();
    records
        .iter()
        .filter(|record| record.rpc["method"] == "tools/call")
        .map(|record| json!(record.headers["authorization"]))
        .collect()
}

async fn wait_for_renewal_without_tool_flicker(
    fixture: &Fixture,
    count: usize,
    expected_tools: &Value,
) {
    while initialize_authorizations(&fixture.remote)
        .as_array()
        .unwrap()
        .len()
        < count
        || method_count(&fixture.remote, "tools/list") < count
    {
        assert_eq!(
            fixture.chat.tool_definitions(&fixture.owner),
            *expected_tools
        );
        tokio::task::yield_now().await;
    }
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(
        fixture.chat.tool_definitions(&fixture.owner),
        *expected_tools
    );
}

#[tokio::test]
async fn short_lived_token_is_renewed_before_it_expires() {
    let fixture = oauth().await;
    fixture.remote.mode("short");
    login(&fixture, "ok").await.unwrap();
    fixture.owner.enable(fixture.id, true).unwrap();
    fixture.owner.refresh(fixture.id).await.unwrap();

    let entry = fixture.chat.select(&fixture.owner, "byName").await;
    let initial_tools = fixture.chat.tool_definitions(&fixture.owner);
    fixture.remote.mode("renew");
    let expected = &AUTH["renewedInitializations"];
    let count = expected.as_array().unwrap().len();
    tokio::time::timeout(
        WAIT,
        wait_for_renewal_without_tool_flicker(&fixture, count, &initial_tools),
    )
    .await
    .unwrap();
    assert_eq!(initialize_authorizations(&fixture.remote), *expected);

    let envelope = call_envelope(
        &text(&entry["server"]),
        &text(&entry["name"]),
        &CATALOGUE["arguments"],
    );
    let invocation = fixture.chat.invocation(&fixture.owner, (CALL, &envelope));
    assert_eq!(
        fixture.owner.execute(invocation).await.status,
        ToolStatus::Completed
    );
    assert_eq!(
        call_authorizations(&fixture.remote),
        json!([AUTH["oauthHeader"]])
    );
}

fn path_count(remote: &Remote, path: &str) -> usize {
    let records = remote.records.lock().unwrap();
    records.iter().filter(|record| record.path == path).count()
}

async fn wait_for_token_requests(remote: &Remote, count: usize) {
    while path_count(remote, TOKEN) < count {
        tokio::task::yield_now().await;
    }
}

#[tokio::test]
async fn a_failed_renewal_keeps_the_tools_and_the_sign_in_until_a_retry_succeeds() {
    const SIGN_IN_AND_TWO_FAILED_RENEWALS: usize = 3;
    let fixture = oauth().await;
    fixture.remote.mode("short");
    login(&fixture, "ok").await.unwrap();
    fixture.owner.enable(fixture.id, true).unwrap();
    fixture.owner.refresh(fixture.id).await.unwrap();
    let initial_tools = fixture.chat.tool_definitions(&fixture.owner);
    fixture.remote.mode("unavailable");

    let failures = wait_for_token_requests(&fixture.remote, SIGN_IN_AND_TWO_FAILED_RENEWALS);
    tokio::time::timeout(WAIT, failures).await.unwrap();
    let server = fixture.owner.servers().remove(0);
    assert!(server.connected);
    assert!(server.has_credential);
    assert_eq!(server.error, None);
    assert_eq!(fixture.chat.tool_definitions(&fixture.owner), initial_tools);

    fixture.remote.mode("renew");
    let expected = &AUTH["renewedInitializations"];
    let count = expected.as_array().unwrap().len();
    let renewed = wait_for_renewal_without_tool_flicker(&fixture, count, &initial_tools);
    tokio::time::timeout(WAIT, renewed).await.unwrap();
    assert_eq!(initialize_authorizations(&fixture.remote), *expected);
}

async fn wait_until_failure_is_reported(owner: &Mcp) {
    while owner.servers()[0].error.is_none() {
        tokio::task::yield_now().await;
    }
}

#[tokio::test]
async fn starting_without_the_sign_in_server_keeps_the_grant_and_connects_later() {
    let fixture = oauth().await;
    fixture.remote.mode("expired");
    login(&fixture, "ok").await.unwrap();
    fixture.owner.enable(fixture.id, true).unwrap();
    fixture.remote.mode("unavailable");
    let restarted = Mcp::for_loopback_tests(fixture.database.clone()).unwrap();

    restarted.reconnect_enabled();
    tokio::time::timeout(WAIT, wait_until_failure_is_reported(&restarted))
        .await
        .unwrap();
    let offline = restarted.servers().remove(0);
    fixture.remote.mode("renew");
    tokio::time::timeout(WAIT, wait_until_connected(&restarted))
        .await
        .unwrap();

    assert_eq!(offline.error, Some(McpError::Unavailable));
    assert!(offline.has_credential);
    assert_eq!(restarted.servers()[0].error, None);
}

#[tokio::test]
async fn proactive_renewal_invalidates_changed_tool_schema() {
    let fixture = oauth().await;
    fixture.remote.mode("short");
    login(&fixture, "ok").await.unwrap();
    fixture.owner.enable(fixture.id, true).unwrap();
    fixture.owner.refresh(fixture.id).await.unwrap();

    let entry = fixture.chat.select(&fixture.owner, "byName").await;
    let initial_tools = fixture.chat.tool_definitions(&fixture.owner);
    let mut changed = CATALOGUE["tool"].clone();
    changed["description"] = json!("Changed schema description");
    fixture.remote.pages(vec![json!({"tools": [changed]})]);
    fixture.remote.mode("renew");

    let count = AUTH["renewedInitializations"].as_array().unwrap().len();
    tokio::time::timeout(
        WAIT,
        wait_for_renewal_without_tool_flicker(&fixture, count, &initial_tools),
    )
    .await
    .unwrap();
    let envelope = call_envelope(
        &text(&entry["server"]),
        &text(&entry["name"]),
        &CATALOGUE["arguments"],
    );
    tokio::time::timeout(WAIT, wait_until_invalidated(&fixture, &envelope))
        .await
        .unwrap();

    let refreshed = fixture.chat.select(&fixture.owner, "byName").await;
    assert_eq!(refreshed["description"], "Changed schema description");
    let invocation = fixture.chat.invocation(&fixture.owner, (CALL, &envelope));
    assert_eq!(
        fixture.owner.execute(invocation).await.status,
        ToolStatus::Completed
    );
}

async fn wait_until_invalidated(fixture: &Fixture, envelope: &Value) {
    loop {
        let permissions = fixture.chat.access.current().unwrap();
        let scope = fixture.chat.scope(&permissions);
        let request = ValidationRequest {
            tool: CALL,
            arguments: envelope,
            scope: &scope,
        };
        if fixture.owner.validate(&request) == Err(text(&TRANSPORT["invalid"])) {
            return;
        }
        tokio::task::yield_now().await;
    }
}

#[tokio::test]
async fn expired_preregistered_grant_refreshes_before_initialization() {
    let fixture = Fixture::new(Authentication::OAuth {
        issuer: None,
        client_id: Some(text(&AUTH["client"])),
    })
    .await;
    fixture.remote.mode("expired");
    login(&fixture, "ok").await.unwrap();
    fixture.remote.mode("renew");
    fixture.owner.enable(fixture.id, true).unwrap();
    fixture.owner.refresh(fixture.id).await.unwrap();
    assert_header(&fixture.remote, "authorization", &AUTH["oauthHeader"]);
    assert!(
        !fixture
            .remote
            .records
            .lock()
            .unwrap()
            .iter()
            .any(|request| request.path == REGISTER)
    );
}

#[tokio::test]
async fn advertised_authorization_server_on_another_origin_is_followed_and_pinned() {
    let fixture = oauth().await;
    let issuer = Remote::host().await;
    fixture.remote.delegate(Some(&issuer.remote.origin));
    login(&fixture, "ok").await.unwrap();
    assert_eq!(fixture.remote.paths(), AUTH["delegated"]["resource"]);
    assert_eq!(issuer.remote.paths(), AUTH["delegated"]["issuer"]);
    fixture.remote.delegate(None);
    assert_eq!(
        fixture.owner.refresh_token(fixture.id).await,
        Err(McpError::InvalidMetadata)
    );
    assert!(!fixture.owner.servers()[0].has_credential);
}

#[tokio::test]
async fn configured_issuer_refuses_an_advertised_authorization_server_elsewhere() {
    let pinned = Remote::host().await;
    let advertised = Remote::host().await;
    let fixture = Fixture::new(Authentication::OAuth {
        issuer: Some(pinned.remote.origin.clone()),
        client_id: None,
    })
    .await;
    fixture.remote.delegate(Some(&advertised.remote.origin));
    assert_eq!(login(&fixture, "ok").await, Err(McpError::InvalidMetadata));
    assert_eq!(advertised.remote.paths(), json!([]));
    assert_eq!(pinned.remote.paths(), json!([]));
}

#[tokio::test]
async fn refused_registration_callback_denial_and_bad_state_do_not_exchange_codes() {
    let fixture = oauth().await;
    assert_eq!(
        login(&fixture, "deny").await,
        Err(McpError::AuthorizationDenied)
    );
    assert_eq!(login(&fixture, "bad").await, Err(McpError::InvalidCallback));
    fixture.remote.mode("unregistered");
    assert_eq!(
        login(&fixture, "ok").await,
        Err(McpError::RegistrationUnavailable)
    );
    assert!(
        !fixture
            .remote
            .records
            .lock()
            .unwrap()
            .iter()
            .any(|record| record.path == TOKEN)
    );
    assert!(!fixture.owner.servers()[0].has_credential);
}

#[tokio::test]
async fn metadata_is_origin_bound_and_stream_limited() {
    let fixture = oauth().await;
    for mode in ["other", "redirect", "large"] {
        fixture.remote.mode(mode);
        assert_eq!(login(&fixture, "ok").await, Err(McpError::InvalidMetadata));
    }
    assert!(
        !fixture
            .remote
            .records
            .lock()
            .unwrap()
            .iter()
            .any(|record| matches!(record.path.as_str(), REGISTER | TOKEN | "/redirected"))
    );
}

#[tokio::test]
async fn destination_change_resets_trust_and_never_persists_secrets() {
    let fixture = Fixture::connected().await;
    assert_header(&fixture.remote, "authorization", &AUTH["header"]);
    assert_eq!(
        initialize_params(&fixture.remote)["protocolVersion"],
        TRANSPORT["requestedVersion"]
    );
    let mut destination = fixture.owner.servers()[0].destination.clone();
    let settings = get_all_settings(&fixture.database.lock().unwrap()).unwrap();
    let secret = text(&TRANSPORT["secret"]);
    assert!(!json!(settings).to_string().contains(&secret));
    assert!(!json!(fixture.owner.servers()).to_string().contains(&secret));
    destination.endpoint.push_str("/changed");
    fixture
        .owner
        .configure(Some(fixture.id), destination)
        .unwrap();
    let snapshot = fixture.owner.servers().remove(0);
    assert!(!snapshot.enabled);
    assert!(!snapshot.has_credential);
    fixture.owner.enable(fixture.id, true).unwrap();
    assert_eq!(
        fixture.owner.refresh(fixture.id).await,
        Err(McpError::Authentication)
    );
    fixture.owner.remove(fixture.id).unwrap();
    assert_eq!(json!(fixture.owner.servers()), json!([]));
}

#[tokio::test]
async fn keyring_failures_are_closed_and_api_key_uses_its_own_header() {
    let fixture = Fixture::new(Authentication::ApiKey).await;
    let secret = text(&TRANSPORT["secret"]);
    queue_fake_credential_error(&secret);
    assert_eq!(
        fixture.owner.authenticate(fixture.id, secret),
        Err(McpError::Storage)
    );
    assert!(!fixture.owner.servers()[0].has_credential);
    fixture.authenticate();
    fixture.owner.refresh(fixture.id).await.unwrap();
    assert_header(&fixture.remote, "x-api-key", &TRANSPORT["secret"]);
    assert!(
        !fixture
            .remote
            .records
            .lock()
            .unwrap()
            .iter()
            .any(|request| request.headers.contains_key("authorization"))
    );
}

#[test]
fn production_rejects_unsafe_destinations_and_accepts_private_networks() {
    let owner = Mcp::new(Arc::new(Mutex::new(test_db_fk_enabled()))).unwrap();
    for endpoint in AUTH["invalid"].as_array().unwrap() {
        let destination = Destination {
            name: text(&TRANSPORT["name"]),
            endpoint: text(endpoint),
            authentication: Authentication::Bearer,
        };
        assert_eq!(
            owner.configure(None, destination),
            Err(McpError::InvalidDestination)
        );
    }
    for endpoint in AUTH["private"].as_array().unwrap() {
        let destination = Destination {
            name: text(&TRANSPORT["name"]),
            endpoint: text(endpoint),
            authentication: Authentication::Bearer,
        };
        assert!(owner.configure(None, destination).is_ok());
    }
}
