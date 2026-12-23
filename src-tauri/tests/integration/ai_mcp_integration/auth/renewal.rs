use super::*;
use crate::common::polling::wait_until;

fn authorizations(remote: &Remote, method: &str) -> Value {
    let records = remote.records.lock().unwrap();
    records
        .iter()
        .filter(|record| record.rpc["method"] == method)
        .map(|record| json!(record.headers["authorization"]))
        .collect()
}

fn stage_catalogue(fixture: &Fixture, tool: &Value, marker: &Value) {
    fixture.remote.pages(vec![json!({"tools": [tool, marker]})]);
}

async fn connected_with_short_lived_token() -> Fixture {
    let fixture = oauth().await;
    stage_catalogue(
        &fixture,
        &CATALOGUE["tool"],
        &AUTH["renewalMarkers"]["before"],
    );
    fixture.remote.mode("short");
    login(&fixture, "ok").await.unwrap();
    fixture.owner.enable(fixture.id, true).unwrap();
    fixture.owner.refresh(fixture.id).await.unwrap();
    fixture
}

fn stage_renewal(fixture: &Fixture, tool: &Value) {
    stage_catalogue(fixture, tool, &AUTH["renewalMarkers"]["after"]);
    fixture.remote.mode("renew");
}

async fn wait_for_published_renewal(fixture: &Fixture, expected_tools: &Value) {
    let marker = text(&AUTH["renewalMarkers"]["after"]["name"]);
    let published = wait_until(WAIT, || {
        assert_eq!(
            fixture.chat.tool_definitions(&fixture.owner),
            *expected_tools
        );
        fixture.owner.servers()[0]
            .tools
            .iter()
            .any(|tool| tool.name == marker)
    })
    .await;
    assert!(published, "the renewed catalogue was not published");
    assert_eq!(
        authorizations(&fixture.remote, "initialize"),
        AUTH["renewedInitializations"]
    );
}

#[tokio::test]
async fn short_lived_token_is_renewed_before_it_expires() {
    let fixture = connected_with_short_lived_token().await;
    let entry = fixture.chat.select(&fixture.owner, "byName").await;
    let initial_tools = fixture.chat.tool_definitions(&fixture.owner);
    stage_renewal(&fixture, &CATALOGUE["tool"]);

    wait_for_published_renewal(&fixture, &initial_tools).await;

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
        authorizations(&fixture.remote, "tools/call"),
        json!([AUTH["oauthHeader"]])
    );
}

fn token_requests(remote: &Remote) -> usize {
    let records = remote.records.lock().unwrap();
    records.iter().filter(|record| record.path == TOKEN).count()
}

#[tokio::test]
async fn a_failed_renewal_keeps_the_tools_and_the_sign_in_until_a_retry_succeeds() {
    const SIGN_IN_AND_TWO_FAILED_RENEWALS: usize = 3;
    let fixture = connected_with_short_lived_token().await;
    let initial_tools = fixture.chat.tool_definitions(&fixture.owner);
    fixture.remote.mode("unavailable");

    let failed_attempts = wait_until(WAIT, || {
        token_requests(&fixture.remote) >= SIGN_IN_AND_TWO_FAILED_RENEWALS
    })
    .await;
    assert!(failed_attempts, "the failed renewal was not retried");
    let server = fixture.owner.servers().remove(0);
    assert!(server.connected);
    assert!(server.has_credential);
    assert_eq!(server.error, None);
    assert_eq!(fixture.chat.tool_definitions(&fixture.owner), initial_tools);

    stage_renewal(&fixture, &CATALOGUE["tool"]);
    wait_for_published_renewal(&fixture, &initial_tools).await;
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
    let fixture = connected_with_short_lived_token().await;
    let entry = fixture.chat.select(&fixture.owner, "byName").await;
    let initial_tools = fixture.chat.tool_definitions(&fixture.owner);
    let mut changed = CATALOGUE["tool"].clone();
    let updated_description = &AUTH["changedToolDescription"];
    changed["description"] = updated_description.clone();
    stage_renewal(&fixture, &changed);

    wait_for_published_renewal(&fixture, &initial_tools).await;

    let envelope = call_envelope(
        &text(&entry["server"]),
        &text(&entry["name"]),
        &CATALOGUE["arguments"],
    );
    let permissions = fixture.chat.access.current().unwrap();
    let request = ValidationRequest {
        tool: CALL,
        arguments: &envelope,
        scope: &fixture.chat.scope(&permissions),
    };
    assert_eq!(
        fixture.owner.validate(&request),
        Err(text(&TRANSPORT["invalid"]))
    );

    let refreshed = fixture.chat.select(&fixture.owner, "byName").await;
    assert_eq!(refreshed["description"], *updated_description);
    let invocation = fixture.chat.invocation(&fixture.owner, (CALL, &envelope));
    assert_eq!(
        fixture.owner.execute(invocation).await.status,
        ToolStatus::Completed
    );
}
