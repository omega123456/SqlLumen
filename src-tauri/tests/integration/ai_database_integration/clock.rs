use super::*;
use sqllumen_lib::ai::tools::database::execution::{capture_clock, check_session};
use sqllumen_lib::mysql::registry::PoolLease;

const CLOCK: &str = include_str!("../../fixtures/assistant/clock.json");
const CLOCK_BYTES: usize = 420;
const IDENTIFIER_CHARS: usize = 64;

fn clock_reply(key: &str) -> MockQueryStep {
    let mut step = mock_rows(CLOCK, "clock");
    step.rows[0] = data(CLOCK)[key]
        .as_array()
        .unwrap()
        .iter()
        .map(mock_cell)
        .collect();
    step
}

async fn captured(lease: &PoolLease) -> Value {
    let text = capture_clock(lease).await.unwrap();
    assert!(text.len() <= CLOCK_BYTES);
    assert!(!text.contains(['<', '>']));
    data(&text)
}

#[tokio::test]
async fn captures_consecutive_calendar_midnights_across_a_short_day_without_select_access() {
    let clock = mock_rows(CLOCK, "clock");
    let query = clock.query;
    let server = MockMySqlServer::start_script(vec![clock]).await;
    server.reply_once_to_text(clock_reply("before"));
    let harness = Harness::mock(&server);
    harness.permissions(false, true);
    let lease = harness.state.registry.lease(CONNECTION).unwrap();
    let fixture = data(CLOCK);
    assert_eq!(captured(&lease).await, fixture["beforeExpected"]);
    assert_eq!(captured(&lease).await, fixture["afterExpected"]);
    assert_eq!(application_text(&server), [query, query]);
    assert!(server.prepared_executions().is_empty());
    assert!(harness.state.assistant.approvals().pending().is_empty());
}

#[tokio::test]
async fn keeps_system_literal_and_omits_an_oversized_escaped_label_before_clock_fields() {
    let mut server_reply = clock_reply("server");
    let server = MockMySqlServer::start_script(vec![server_reply.clone()]).await;
    let harness = Harness::mock(&server);
    let mut lease = harness.state.registry.lease(CONNECTION).unwrap();
    let mut expected = data(CLOCK)["serverExpected"].clone();
    lease.params.default_database = Some(expected["database"].as_str().unwrap().into());
    assert_eq!(captured(&lease).await, expected);

    let label = fixture_text(CLOCK, "oversizedLabel").repeat(IDENTIFIER_CHARS);
    server_reply.rows[0][0] = mock_cell(&Value::String(label.clone()));
    server.reply_once_to_text(server_reply);
    lease.params.default_database = Some(label);
    expected.as_object_mut().unwrap().remove("database");
    assert_eq!(captured(&lease).await, expected);
}

#[tokio::test]
async fn rejects_malformed_missing_and_stale_clock_metadata_without_fallback_or_replay() {
    let server = MockMySqlServer::start_script(vec![]).await;
    let harness = Harness::mock(&server);
    let lease = harness.state.registry.lease(CONNECTION).unwrap();
    let unavailable = Err(fixture_text(CLOCK, "unavailable").to_owned());
    let query = mock_rows(CLOCK, "clock").query;
    server.reply_once_to_text(clock_reply("invalid"));
    server.reply_once_to_text(clock_reply("server"));
    assert_eq!(capture_clock(&lease).await, unavailable);
    assert_eq!(capture_clock(&lease).await, unavailable);
    assert_eq!(capture_clock(&lease).await, unavailable);
    harness
        .state
        .registry
        .replace_pool(CONNECTION, lease.pool.clone());
    assert_eq!(capture_clock(&lease).await, unavailable);
    assert_eq!(application_text(&server), [query, query, query]);
}

#[tokio::test]
async fn executing_checkout_refuses_a_changed_zone_before_starting_the_transaction() {
    let server = MockMySqlServer::start_with(script()).await;
    let harness = Harness::mock(&server);
    let lease = harness.state.registry.lease(CONNECTION).unwrap();
    let fixture = data(CLOCK);
    let expected_zone = fixture["afterExpected"]["zone"].as_str().unwrap();
    let mut checkout = lease.pool.checkout().await.unwrap();
    let failure = check_session(&mut checkout, &lease, Some(expected_zone))
        .await
        .unwrap_err();
    let message = fixture["changed"].as_str().unwrap();
    assert_eq!(
        failure.terminal(),
        OperationTerminal::Invalidated {
            reason: message.into()
        }
    );
    assert_eq!(
        failure.outcome(),
        ToolOutcome::ended(ToolStatus::Invalidated, message)
    );
    assert_eq!(
        application_text(&server),
        [mock_rows(EXECUTION, "session").query]
    );
    assert!(server.prepared_executions().is_empty());
}

#[tokio::test]
async fn provider_clock_source_reads_the_current_lease_and_skips_a_replaced_generation() {
    use sqllumen_lib::ai::harness::environment::{ClockRequest, ClockSource};
    let clock = mock_rows(CLOCK, "clock");
    let query = clock.query;
    let server = MockMySqlServer::start_script(vec![clock]).await;
    let harness = Harness::mock(&server);
    let current = harness.state.registry.current_generation(CONNECTION);
    let request = |pool_generation| ClockRequest {
        connection_id: CONNECTION.into(),
        pool_generation,
    };

    let captured = harness.provider.capture(request(current)).await.unwrap();
    let lease = harness.state.registry.lease(CONNECTION).unwrap();
    harness
        .state
        .registry
        .replace_pool(CONNECTION, lease.pool.clone());
    let stale = harness.provider.capture(request(current)).await;

    let fixture = data(CLOCK);
    assert_eq!(
        captured.zone,
        fixture["afterExpected"]["zone"].as_str().unwrap()
    );
    assert_eq!(data(&captured.text), fixture["afterExpected"]);
    assert_eq!(stale, None);
    assert_eq!(application_text(&server), [query]);
}
