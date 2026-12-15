use super::*;

#[tokio::test]
async fn selections_are_chat_scoped_and_arguments_checked_twice() {
    let fixture = Fixture::connected().await;
    let owner = &fixture.owner;
    let chat = &fixture.chat;
    assert_eq!(json!(chat.names(owner)), CATALOGUE["initial"]);
    let name = chat.select(owner, "byName").await;
    let permissions = chat.access.current().unwrap();
    let scope = chat.scope(&permissions);
    let selected = owner
        .tools(&scope)
        .into_iter()
        .find(|spec| spec.definition.name == name)
        .unwrap();
    let description = selected
        .definition
        .description
        .strip_prefix(CATALOGUE["modelPrefix"].as_str().unwrap())
        .unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(description).unwrap(),
        CATALOGUE["modelDescription"]
    );
    assert_eq!(
        selected.definition.parameters,
        CATALOGUE["tool"]["inputSchema"]
    );
    for arguments in CATALOGUE["bad"].as_array().unwrap() {
        let request = ValidationRequest {
            tool: &name,
            arguments,
            scope: &scope,
        };
        assert_eq!(owner.validate(&request), Err(text(&CATALOGUE["invalid"])));
    }
    let mut call = chat.call(owner).await;
    call.input.canonical = CATALOGUE["bad"][0].clone();
    assert_eq!(
        owner.execute(call).await,
        ToolOutcome::ended(ToolStatus::Denied, text(&CATALOGUE["invalid"]))
    );
    assert_eq!(json!(Chat::new().names(owner)), CATALOGUE["initial"]);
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
    let native = fixture.chat.select(&owner, "all").await;
    assert_ne!(native, SEARCH);
}

async fn wait_until_connected(owner: &Mcp) {
    while !owner.servers()[0].connected {
        tokio::task::yield_now().await;
    }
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

const MAX_DEFINITION: usize = 64 * KIB;
const MAX_TOOLS: usize = 1024;
const FULL_PAGE: usize = 128;

fn page(count: usize, size: usize) -> Value {
    let tools: Vec<_> = (0..count)
        .map(|index| {
            let mut tool = CATALOGUE["tool"].clone();
            tool["name"] = json!(index.to_string());
            tool["description"] = json!("");
            let padding = size.saturating_sub(tool.to_string().len());
            tool["description"] = json!("a".repeat(padding));
            tool
        })
        .collect();
    json!({"tools":tools,"nextCursor":CATALOGUE["cursor"]})
}

async fn overflow(count: usize, size: usize) {
    let fixture = Fixture::connected().await;
    fixture.remote.pages(vec![
        page(count, size),
        json!({"tools":[CATALOGUE["tool"]]}),
    ]);
    assert_eq!(
        fixture.owner.refresh(fixture.id).await,
        Err(McpError::IncompleteDiscovery)
    );
    assert_eq!(fixture.chat.names(&fixture.owner), Vec::<String>::new());
    assert_eq!(
        fixture.owner.servers()[0].error,
        Some(McpError::IncompleteDiscovery)
    );
}

#[tokio::test]
async fn count_is_bounded_across_pages() {
    overflow(MAX_TOOLS, 0).await;
}

#[tokio::test]
async fn definition_bytes_are_bounded_across_pages() {
    overflow(FULL_PAGE, MAX_DEFINITION).await;
}

#[tokio::test]
async fn individual_definition_is_bounded() {
    overflow(1, MAX_DEFINITION + 1).await;
}

#[tokio::test]
async fn repeated_cursors_and_echoed_secrets_never_publish_partial_results() {
    let fixture = Fixture::connected().await;
    fixture
        .remote
        .pages(vec![page(1, MAX_DEFINITION), page(0, 0)]);
    assert_eq!(
        fixture.owner.refresh(fixture.id).await,
        Err(McpError::IncompleteDiscovery)
    );
    let mut tool = CATALOGUE["tool"].clone();
    tool["description"] = TRANSPORT["secret"].clone();
    fixture.remote.pages(vec![json!({"tools":[tool]})]);
    assert_eq!(
        fixture.owner.refresh(fixture.id).await,
        Err(McpError::IncompleteDiscovery)
    );
    assert_eq!(fixture.chat.names(&fixture.owner), Vec::<String>::new());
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
    let other_tool = other_chat.select(&fixture.owner, "search").await;

    assert!(harness.runtime.close_session(&first_session));

    assert_eq!(json!(chat_one.names(&fixture.owner)), CATALOGUE["initial"]);
    assert_eq!(json!(chat_two.names(&fixture.owner)), CATALOGUE["initial"]);
    assert_eq!(
        other_chat.names(&fixture.owner),
        vec![SEARCH.to_owned(), other_tool]
    );

    let reselected = chat_one.call(&fixture.owner).await;
    assert_eq!(
        fixture.owner.execute(reselected).await.status,
        ToolStatus::Completed
    );
}
