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

    fn registration(&self) -> Reply {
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
        let mut body = json!({"resource":resource,"authorization_servers":[self.origin]});
        match self.current() {
            "other" => body["resource"] = json!(format!("{}/other", self.origin)),
            "foreign" => body["authorization_servers"] = json!(["http://127.0.0.1:1"]),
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
            "expired" => Reply::json(&AUTH["expired"]),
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
    fixture.owner.sign_out(fixture.id).unwrap();
    assert_eq!(
        fixture.owner.refresh(fixture.id).await,
        Err(McpError::Authentication)
    );
}

fn assert_header(remote: &Remote, header: &str, value: &Value) {
    let records = remote.records.lock().unwrap();
    let init = records
        .iter()
        .find(|record| record.rpc["method"] == "initialize")
        .unwrap();
    assert_eq!(init.headers[header], *value);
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
async fn callback_denial_and_bad_state_do_not_exchange_codes() {
    let fixture = oauth().await;
    assert_eq!(
        login(&fixture, "deny").await,
        Err(McpError::AuthorizationDenied)
    );
    assert_eq!(login(&fixture, "bad").await, Err(McpError::InvalidCallback));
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
    for mode in ["other", "foreign", "redirect", "large"] {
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
fn production_rejects_unsafe_destinations() {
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
}
