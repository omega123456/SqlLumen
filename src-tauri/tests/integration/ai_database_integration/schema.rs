use super::*;
use crate::common::{mock_http::*, schema_index_chunks::*};
use sqllumen_lib::ai_memory::storage;
use sqllumen_lib::schema_index::{
    storage as index,
    types::{IndexMeta, IndexStatus},
};

fn seed_index(harness: &Harness, endpoint: &str) {
    let fixture = data(SCHEMA);
    let mut database = harness.state.db.lock().unwrap();
    *database = setup_vec_db(TEST_VECTOR_DIMENSION);
    let model = fixture_text(SCHEMA, "model");
    common::configure_embedding(&database, common::EmbeddingSettings { endpoint, model });
    for (key, value) in fixture["settings"].as_object().unwrap() {
        sqllumen_lib::db::settings::set_setting(&database, key, value.as_str().unwrap()).unwrap();
    }
    for (axis, name) in fixture["candidates"].as_array().unwrap().iter().enumerate() {
        insert_table_chunk(
            &database,
            TestTableChunk {
                connection_id: CONNECTION,
                db_name: fixture["table"]["database"].as_str().unwrap(),
                table_name: name.as_str().unwrap(),
                embedding: match axis {
                    1 => blend_vec(0, 1, 0.8),
                    _ => unit_vec(axis),
                },
            },
        );
    }
    let edge = serde_json::from_value(fixture["edge"].clone()).unwrap();
    index::replace_fk_edges_for_connection(&database, CONNECTION, &[edge]).unwrap();
    let meta = IndexMeta {
        connection_id: CONNECTION.into(),
        model_id: model.into(),
        embedding_dimension: TEST_VECTOR_DIMENSION.try_into().unwrap(),
        last_build_at: None,
        status: IndexStatus::Ready,
        vec_schema_version: None,
    };
    index::upsert_index_meta(&database, &meta).unwrap();
}

#[tokio::test]
async fn revoked_index_hits_and_graph_neighbors_never_reach_reranking_or_results() {
    let fixture = data(SCHEMA);
    let mut script = script();
    script.steps[0].rows.truncate(1);
    script.steps.push(mock_rows(SCHEMA, "ddl"));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    let http = wiremock::MockServer::start().await;
    mount_json(&http, EMBEDDINGS_PATH, fixture["embedding"].clone()).await;
    mount_json(&http, CHAT_COMPLETIONS_PATH, fixture["ranking"].clone()).await;
    seed_index(&harness, &server_endpoint(&http, API_BASE_PATH));
    let call = harness.call(fixture_text(SCHEMA, "semantic"), fixture["search"].clone());
    assert_eq!(
        output(harness.provider.execute(call).await),
        fixture["visible"]
    );
    let requests = http.received_requests().await.unwrap();
    let [embed, rank] = requests.as_slice() else {
        panic!("unexpected requests")
    };
    assert_eq!(embed.url.path(), EMBEDDINGS_PATH);
    assert_eq!(rank.url.path(), CHAT_COMPLETIONS_PATH);
    let body: Value = rank.body_json().unwrap();
    let prompt = body["messages"][1]["content"].as_str().unwrap();
    let (_, candidates) = prompt.split_once("Candidates: ").unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(candidates.lines().next().unwrap()).unwrap(),
        fixture["reranked"]
    );
    let lookups = server
        .prepared_executions()
        .into_iter()
        .map(|record| record.binds)
        .collect::<Vec<_>>();
    let expected = fixture["lookups"]
        .as_array()
        .unwrap()
        .iter()
        .map(|table| vec![identifier(&fixture["table"]["database"]), identifier(table)])
        .collect::<Vec<_>>();
    assert_eq!(lookups, expected);
}
fn identifier(value: &Value) -> RecordedBind {
    RecordedBind::Bytes(value.as_str().unwrap().as_bytes().to_vec())
}
#[tokio::test]
async fn live_discovery_and_scoped_memory_without_index_or_data_access() {
    let mut script = script();
    script.steps.push(mock_rows(SCHEMA, "direct"));
    script.steps.push(mock_rows(SCHEMA, "relationships"));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    let fixture = data(SCHEMA);
    let tools = available_tools(&harness);
    assert_eq!(serde_json::json!(tools), fixture["tools"]);
    check_discovery(&harness, &fixture, &tools).await;
    let queries = server
        .prepared_executions()
        .into_iter()
        .map(|record| record.sql.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>();
    assert_eq!(
        queries,
        ["direct", "metadata", "relationships"].map(|key| fixture[key]["sql"].as_str().unwrap())
    );
    assert!(application_text(&server).is_empty());
}
fn available_tools(harness: &Harness) -> Vec<String> {
    let permissions = harness
        .state
        .assistant
        .access_board()
        .permissions(&harness.chat)
        .unwrap();
    let scope = AvailabilityScope {
        session: &harness.session,
        chat: &harness.chat,
        permissions: &permissions.effective,
    };
    harness
        .provider
        .tools(&scope)
        .into_iter()
        .map(|spec| spec.definition.name)
        .collect()
}
async fn check_discovery(harness: &Harness, fixture: &Value, tools: &[String]) {
    let search = harness.call(&tools[0], fixture["search"].clone());
    assert_eq!(
        output(harness.provider.execute(search).await),
        fixture["matches"]
    );
    let details = harness.call(&tools[1], fixture["table"].clone());
    let current = output(harness.provider.execute(details).await);
    assert_eq!(current, fixture["details"]);
    {
        let database = harness.state.db.lock().unwrap();
        database
            .execute_batch(fixture["seed"].as_str().unwrap())
            .unwrap();
        let content = |index: usize| fixture["memories"][index]["content"].as_str().unwrap();
        storage::insert_global_memory(&database, content(0)).unwrap();
        storage::insert_group_memory(&database, "g", content(1)).unwrap();
        storage::insert_memory(&database, CONNECTION, content(2)).unwrap();
        storage::insert_memory(&database, common::DEFAULT_PROFILE_ID, content(2)).unwrap();
        storage::insert_group_memory(&database, common::DEFAULT_PROFILE_ID, content(1)).unwrap();
    }
    let memory = harness.call(&tools[2], fixture["search"].clone());
    assert_eq!(
        output(harness.provider.execute(memory).await),
        fixture["memories"]
    );
}

fn paged_direct_step(table_count: u64) -> MockQueryStep {
    let mut step = mock_rows(SCHEMA, "direct");
    let template = step.rows[0].clone();
    step.rows = (0..table_count)
        .map(|index| paged_row(&template, index))
        .collect();
    step
}

fn paged_row(template: &[MockCell], index: u64) -> Vec<MockCell> {
    const TABLE_SUBSTRING_RANK: i64 = 4;
    let mut row = template.to_vec();
    let table = format!("t{index:02}");
    row[0] = MockCell::Bytes(b"shop");
    row[1] = MockCell::Bytes(table.leak().as_bytes());
    row[2] = MockCell::Bytes(b"id");
    row[3] = MockCell::Bytes(b"int");
    row[4] = MockCell::Bytes(b"PRI");
    row[5] = MockCell::I64(TABLE_SUBSTRING_RANK);
    row
}

fn with_results(mut call: ToolInvocation, results: &ChatResults) -> ToolInvocation {
    call.results = results.clone();
    call
}

#[tokio::test]
async fn direct_search_pages_through_ranked_tables_with_a_bound_cursor_and_no_second_query() {
    let fixture = data(SCHEMA)["paging"].clone();
    let table_count = fixture["tables"].as_u64().unwrap();
    let mut script = script();
    script.steps.push(paged_direct_step(table_count));
    let server = MockMySqlServer::start_with(script).await;
    let harness = Harness::mock(&server);
    let directory = tempfile::tempdir().unwrap();
    let root = sqllumen_lib::ai::tool_results::ResultRoot::open(directory.path()).unwrap();
    let results = ChatResults::new(root.create_chat_store().unwrap());
    let tool = "search_schema";

    let first_call = with_results(harness.call(tool, fixture["query"].clone()), &results);
    let first = output(harness.provider.execute(first_call).await);
    let next = first["next"]["arguments"].clone();
    let second_call = with_results(harness.call(tool, next), &results);
    let second = output(harness.provider.execute(second_call).await);
    let stale_call = with_results(harness.call(tool, fixture["staleCursor"].clone()), &results);
    let stale = harness.provider.execute(stale_call).await;
    let mixed = harness.provider.validate(&ValidationRequest {
        tool,
        arguments: &fixture["mixedCursor"],
        scope: &AvailabilityScope {
            session: &harness.session,
            chat: &harness.chat,
            permissions: &harness
                .read(&harness.chat, Value::Null)
                .permissions
                .effective,
        },
    });

    let first_summary = serde_json::json!({
        "returned": first["returned"],
        "complete": first["complete"],
        "tool": first["next"]["tool"],
    });
    assert_eq!(first_summary, fixture["firstPage"]);
    let shown_count = first["results"].as_array().unwrap().len();
    assert_eq!(serde_json::json!(shown_count), first["returned"]);
    let second_summary = serde_json::json!({
        "returned": second["returned"],
        "complete": second["complete"],
        "results": second["results"],
    });
    assert_eq!(second_summary, fixture["secondPage"]);
    assert_eq!(
        (stale.status, stale.message.as_deref()),
        (ToolStatus::Unavailable, fixture["staleMessage"].as_str())
    );
    assert_eq!(
        mixed,
        Err(fixture["mixedError"].as_str().unwrap().to_string())
    );
    assert_eq!(server.prepared_executions().len(), 1);
}

#[test]
fn instructions_fit_their_token_budgets() {
    use sqllumen_lib::ai::harness::budget::estimate_tokens;
    use sqllumen_lib::ai::harness::environment::current_context_definition;
    use sqllumen_lib::ai::harness::prompt::{SystemPromptInput, render_system_prompt};
    const SYSTEM_PROMPT_TOKENS: usize = 450;
    const TOOL_DESCRIPTION_TOKENS: usize = 80;
    const READ_EXAMPLE_TOKENS: usize = 160;
    const READ_TOOL: &str = "read_data";
    let server_less = Harness::new(BackgroundPool::connect_lazily(
        mysql_opts(&mock_connection_input(0)).unwrap(),
        PoolSettings {
            max_connections: 1,
            connect_timeout: BACKGROUND_WORK_DEADLINE,
        },
    ));
    server_less.permissions(true, true);
    let permissions = server_less.read(&server_less.chat, Value::Null).permissions;
    let scope = AvailabilityScope {
        session: &server_less.session,
        chat: &server_less.chat,
        permissions: &permissions.effective,
    };
    let mut definitions: Vec<_> = server_less
        .provider
        .tools(&scope)
        .into_iter()
        .map(|spec| spec.definition)
        .collect();
    definitions.push(current_context_definition());
    let prompt = render_system_prompt(&SystemPromptInput {
        connection_label: CONNECTION,
        round_limit: sqllumen_lib::ai::harness::budget::DEFAULT_ROUND_LIMIT,
    });

    assert!(estimate_tokens(&prompt) <= SYSTEM_PROMPT_TOKENS);
    assert!(
        definitions
            .iter()
            .any(|definition| definition.name == READ_TOOL)
    );
    for definition in definitions {
        let allowance = match definition.name.as_str() {
            READ_TOOL => TOOL_DESCRIPTION_TOKENS + READ_EXAMPLE_TOKENS,
            _ => TOOL_DESCRIPTION_TOKENS,
        };
        let tokens = estimate_tokens(&definition.description);
        assert!(
            tokens <= allowance,
            "{} uses {tokens} tokens",
            definition.name
        );
    }
}
