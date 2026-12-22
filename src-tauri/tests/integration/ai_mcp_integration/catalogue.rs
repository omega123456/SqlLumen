mod bounds;

use super::*;

#[tokio::test]
async fn selections_are_chat_scoped_and_arguments_checked_twice() {
    let fixture = Fixture::connected().await;
    let owner = &fixture.owner;
    let chat = &fixture.chat;
    assert_eq!(json!(chat.names(owner)), CATALOGUE["initial"]);
    let entry = chat.select(owner, "byName").await;
    assert_eq!(entry["server"], TRANSPORT["name"]);
    assert_eq!(entry["name"], CATALOGUE["tool"]["name"]);
    assert_eq!(entry["parameters"], CATALOGUE["tool"]["inputSchema"]);
    let server = text(&entry["server"]);
    let name = text(&entry["name"]);
    let permissions = chat.access.current().unwrap();
    let scope = chat.scope(&permissions);
    for arguments in CATALOGUE["bad"].as_array().unwrap() {
        let envelope = call_envelope(&server, &name, arguments);
        let request = ValidationRequest {
            tool: CALL,
            arguments: &envelope,
            scope: &scope,
        };
        assert_eq!(owner.validate(&request), Err(text(&CATALOGUE["invalid"])));
    }
    let bad_envelope = json!({"server": server, "tool": name});
    let invalid_request = ValidationRequest {
        tool: CALL,
        arguments: &bad_envelope,
        scope: &scope,
    };
    assert_eq!(
        owner.validate(&invalid_request),
        Err(text(&CATALOGUE["invalid"]))
    );
    let mut call = chat.call(owner).await;
    call.input.canonical = call_envelope(&server, &name, &CATALOGUE["bad"][0]);
    assert_eq!(
        owner.execute(call).await,
        ToolOutcome::ended(ToolStatus::Denied, text(&CATALOGUE["invalid"]))
    );
    let other_chat = Chat::new();
    let other_permissions = other_chat.access.current().unwrap();
    let other_scope = other_chat.scope(&other_permissions);
    let valid_envelope = call_envelope(&server, &name, &CATALOGUE["arguments"]);
    let cross_chat = ValidationRequest {
        tool: CALL,
        arguments: &valid_envelope,
        scope: &other_scope,
    };
    assert_eq!(
        owner.validate(&cross_chat),
        Err(text(&TRANSPORT["invalid"]))
    );
    let stale = chat.call(owner).await;
    owner.refresh(fixture.id).await.unwrap();
    assert_eq!(
        owner.execute(stale).await,
        ToolOutcome::ended(ToolStatus::Invalidated, text(&TRANSPORT["invalid"]))
    );
}

#[tokio::test]
async fn reconnect_and_restart_keep_exceptions_and_admit_new_namespaced_tools() {
    let fixture = Fixture::connected().await;
    fixture.disable_lookup();
    fixture.owner.enable(fixture.id, false).unwrap();
    fixture.owner.enable(fixture.id, true).unwrap();
    let owner = Mcp::for_loopback_tests(fixture.database.clone()).unwrap();
    fixture
        .remote
        .pages(vec![json!({"tools":[CATALOGUE["new"]]})]);
    owner.reconnect_enabled();
    tokio::time::timeout(WAIT, wait_until_connected(&owner))
        .await
        .unwrap();
    fixture.remote.pages(vec![
        json!({"tools":[CATALOGUE["new"]],"nextCursor":CATALOGUE["cursor"]}),
        json!({"tools":[CATALOGUE["tool"]]}),
    ]);
    owner.refresh(fixture.id).await.unwrap();
    assert_eq!(json!(owner.servers()[0].tools), CATALOGUE["summaries"]);
    let permissions = fixture.chat.access.current().unwrap();
    let search = owner.tools(&fixture.chat.scope(&permissions)).remove(0);
    assert_eq!(
        search.definition.description,
        CATALOGUE["searchDescription"]
    );
    let entry = fixture.chat.select(&owner, "all").await;
    assert_eq!(entry["name"], SEARCH);
    let envelope = call_envelope(&text(&entry["server"]), &text(&entry["name"]), &json!({}));
    let invocation = fixture.chat.invocation(&owner, (CALL, &envelope));
    assert_eq!(
        owner.execute(invocation).await.status,
        ToolStatus::Completed
    );
}

#[tokio::test]
async fn renaming_a_server_keeps_its_tools_under_the_new_name() {
    let fixture = Fixture::connected().await;
    let owner = &fixture.owner;
    let requests = fixture.remote.sequence();
    let renamed = Destination {
        name: "Renamed handbook".into(),
        ..owner.servers()[0].destination.clone()
    };

    owner.configure(Some(fixture.id), renamed).unwrap();

    assert!(owner.servers()[0].connected);
    assert_eq!(fixture.remote.sequence(), requests);
    let entry = fixture.chat.select(owner, "byName").await;
    assert_eq!(entry["server"], "Renamed handbook");
}

#[tokio::test]
async fn change_notice_replaces_the_catalogue() {
    let fixture = Fixture::connected().await;
    let call = fixture.chat.call(&fixture.owner).await;
    fixture
        .remote
        .pages(vec![json!({"tools":[CATALOGUE["new"]]})]);
    fixture.remote.mode("changed");
    let response = fixture.owner.execute(call).await;
    assert_eq!(response.status, ToolStatus::Completed);
    tokio::time::timeout(WAIT, wait_for_change(&fixture.owner))
        .await
        .unwrap();
    assert_eq!(
        json!(fixture.chat.names(&fixture.owner)),
        CATALOGUE["initial"]
    );
    let permissions = fixture.chat.access.current().unwrap();
    let scope = fixture.chat.scope(&permissions);
    let stale_envelope = call_envelope(
        &text(&TRANSPORT["name"]),
        &text(&CATALOGUE["tool"]["name"]),
        &CATALOGUE["arguments"],
    );
    assert_eq!(
        fixture.owner.validate(&ValidationRequest {
            tool: CALL,
            arguments: &stale_envelope,
            scope: &scope,
        }),
        Err(text(&TRANSPORT["invalid"]))
    );
}

async fn wait_for_change(owner: &Mcp) {
    while owner.servers()[0]
        .tools
        .first()
        .is_none_or(|tool| tool.name != SEARCH)
    {
        tokio::task::yield_now().await;
    }
}

#[tokio::test]
async fn closing_a_session_forgets_mcp_chat_state_for_only_that_session() {
    use crate::common::ai_fixtures::AssistantHarness;

    let fixture = Fixture::connected().await;
    let harness = AssistantHarness::new();
    harness
        .runtime
        .register_provider(Arc::new(fixture.owner.clone()) as Arc<dyn CapabilityProvider>);

    let first_session = harness.open_session();
    let second_session = harness.open_session();
    let mut chat_one = Chat::new();
    chat_one.session = first_session.clone();
    chat_one.chat = harness.new_chat(&first_session).chat;
    let mut chat_two = Chat::new();
    chat_two.session = first_session.clone();
    chat_two.chat = harness.new_chat(&first_session).chat;
    let mut other_chat = Chat::new();
    other_chat.session = second_session.clone();
    other_chat.chat = harness.new_chat(&second_session).chat;

    let call = chat_one.call(&fixture.owner).await;
    assert_eq!(
        fixture.owner.execute(call).await.status,
        ToolStatus::Completed
    );
    let _ = chat_two.select(&fixture.owner, "search").await;
    let other_entry = other_chat.select(&fixture.owner, "search").await;

    assert!(harness.runtime.close_session(&first_session));

    let envelope = call_envelope(
        &text(&other_entry["server"]),
        &text(&other_entry["name"]),
        &CATALOGUE["arguments"],
    );
    for cleared in [&chat_one, &chat_two] {
        let permissions = cleared.access.current().unwrap();
        let scope = cleared.scope(&permissions);
        assert_eq!(
            fixture.owner.validate(&ValidationRequest {
                tool: CALL,
                arguments: &envelope,
                scope: &scope,
            }),
            Err(text(&TRANSPORT["invalid"]))
        );
    }
    let other_call = other_chat.invocation(&fixture.owner, (CALL, &envelope));
    assert_eq!(
        fixture.owner.execute(other_call).await.status,
        ToolStatus::Completed
    );

    let reselected = chat_one.call(&fixture.owner).await;
    assert_eq!(
        fixture.owner.execute(reselected).await.status,
        ToolStatus::Completed
    );
}

#[tokio::test]
async fn static_tools_and_accumulated_discovery_preserve_earlier_tools() {
    let fixture = Fixture::connected().await;
    let owner = &fixture.owner;
    let chat = &fixture.chat;
    let second = json!({
        "name": "zoom",
        "description": "Inspect route details",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": false}
    });
    fixture
        .remote
        .pages(vec![json!({"tools": [CATALOGUE["tool"], second]})]);
    owner.refresh(fixture.id).await.unwrap();

    let initial_tools = chat.tool_definitions(owner);
    let first_entry = chat.select(owner, "byName").await;
    assert_eq!(chat.tool_definitions(owner), initial_tools);

    let zoom_found = chat.search_raw(owner, &json!({"query": "zoom"})).await;
    assert_eq!(zoom_found["matches"][0]["name"], "zoom");
    assert_eq!(chat.tool_definitions(owner), initial_tools);

    let first_envelope = call_envelope(
        &text(&first_entry["server"]),
        &text(&first_entry["name"]),
        &CATALOGUE["arguments"],
    );
    let first_call = chat.invocation(owner, (CALL, &first_envelope));
    assert_eq!(
        owner.execute(first_call).await.status,
        ToolStatus::Completed
    );

    let second_envelope = call_envelope(&text(&TRANSPORT["name"]), "zoom", &json!({}));
    let second_call = chat.invocation(owner, (CALL, &second_envelope));
    assert_eq!(
        owner.execute(second_call).await.status,
        ToolStatus::Completed
    );
}

#[tokio::test]
async fn undiscovered_tool_and_ambiguous_server_names_are_rejected() {
    let fixture = Fixture::connected().await;
    let owner = &fixture.owner;
    let chat = &fixture.chat;
    let permissions = chat.access.current().unwrap();
    let scope = chat.scope(&permissions);
    let envelope = call_envelope(
        &text(&TRANSPORT["name"]),
        &text(&CATALOGUE["tool"]["name"]),
        &CATALOGUE["arguments"],
    );
    assert_eq!(
        owner.validate(&ValidationRequest {
            tool: CALL,
            arguments: &envelope,
            scope: &scope,
        }),
        Err(text(&TRANSPORT["invalid"]))
    );

    let _ = chat.select(owner, "byName").await;
    let second_id = owner
        .configure(
            None,
            Destination {
                name: text(&TRANSPORT["name"]),
                endpoint: format!("{}/mcp", fixture.remote.origin),
                authentication: Authentication::Bearer,
            },
        )
        .unwrap();
    owner
        .authenticate(second_id, text(&TRANSPORT["secret"]))
        .unwrap();
    owner.enable(second_id, true).unwrap();
    owner.refresh(second_id).await.unwrap();
    assert_eq!(
        owner.validate(&ValidationRequest {
            tool: CALL,
            arguments: &envelope,
            scope: &scope,
        }),
        Err(text(&TRANSPORT["invalid"]))
    );
}

async fn catalogue_for_selection() -> Fixture {
    let fixture = Fixture::new(Authentication::Bearer).await;
    fixture.authenticate();
    fixture.remote.pages(vec![json!({
        "tools": [CATALOGUE["tool"], CATALOGUE["new"]]
    })]);
    fixture.owner.refresh(fixture.id).await.unwrap();
    fixture
}

fn selection(names: &str, enabled: bool) -> ToolSelection {
    ToolSelection {
        names: serde_json::from_value(CATALOGUE[names].clone()).unwrap(),
        enabled,
    }
}

fn settings_writes(fixture: &Fixture) -> u64 {
    fixture.database.lock().unwrap().total_changes()
}

#[tokio::test]
async fn blocking_and_allowing_listed_tools_each_saves_once() {
    let fixture = catalogue_for_selection().await;
    let owner = &fixture.owner;
    let before = settings_writes(&fixture);

    owner
        .select_tools(fixture.id, selection("selectedNames", false))
        .unwrap();
    assert_eq!(settings_writes(&fixture) - before, 1);
    assert_eq!(json!(owner.servers()[0].tools), CATALOGUE["allBlocked"]);

    let before = settings_writes(&fixture);
    owner
        .select_tools(fixture.id, selection("selectedNames", true))
        .unwrap();
    assert_eq!(settings_writes(&fixture) - before, 1);
    assert_eq!(json!(owner.servers()[0].tools), CATALOGUE["allAllowed"]);
}

async fn assert_selection_rejected(fixture: &Fixture, names: &str, reason: McpError) {
    let owner = &fixture.owner;
    let before = settings_writes(fixture);
    let call = fixture.chat.call(owner).await;

    assert_eq!(
        owner.select_tools(fixture.id, selection(names, false)),
        Err(reason)
    );
    assert_eq!(settings_writes(fixture), before);
    assert_eq!(json!(owner.servers()[0].tools), CATALOGUE["allAllowed"]);
    assert_eq!(owner.execute(call).await.status, ToolStatus::Completed);
}

#[tokio::test]
async fn one_unknown_tool_leaves_the_whole_selection_unchanged() {
    let fixture = catalogue_for_selection().await;
    assert_selection_rejected(&fixture, "namesWithUnknown", McpError::Invalidated).await;
}

#[tokio::test]
async fn a_failed_save_leaves_the_whole_selection_unchanged() {
    let fixture = catalogue_for_selection().await;
    fixture
        .database
        .lock()
        .unwrap()
        .pragma_update(None, "query_only", true)
        .unwrap();
    assert_selection_rejected(&fixture, "selectedNames", McpError::Storage).await;
}
