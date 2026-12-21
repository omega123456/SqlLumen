use super::*;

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
async fn oversized_single_match_schema_is_returned_and_callable() {
    let fixture = Fixture::connected().await;
    let owner = &fixture.owner;
    let chat = &fixture.chat;
    let large_tool = json!({
        "name": "large_schema",
        "description": "Oversized schema match",
        "inputSchema": {
            "type": "object",
            "properties": {
                "term": {
                    "type": "string",
                    "description": "x".repeat(INLINE_LIMIT_BYTES + KIB)
                }
            },
            "required": ["term"],
            "additionalProperties": false
        }
    });
    fixture
        .remote
        .pages(vec![json!({"tools": [large_tool, CATALOGUE["tool"]]})]);
    owner.refresh(fixture.id).await.unwrap();

    let found = chat.search_raw(owner, &CATALOGUE["all"]).await;
    assert_eq!(found["matches"].as_array().unwrap().len(), 1);
    assert_eq!(found["matches"][0]["name"], "large_schema");
    assert_eq!(found["more"], true);

    let envelope = call_envelope(
        &text(&TRANSPORT["name"]),
        "large_schema",
        &CATALOGUE["arguments"],
    );
    let invocation = chat.invocation(owner, (CALL, &envelope));
    assert_eq!(
        owner.execute(invocation).await.status,
        ToolStatus::Completed
    );
}
