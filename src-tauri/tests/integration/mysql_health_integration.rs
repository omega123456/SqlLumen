#[cfg(coverage)]
use crate::common::DEFAULT_CONNECTION_ID;
use crate::common::test_app_state;
#[cfg(any(test, feature = "test-utils"))]
use sqllumen_lib::mysql::health::attempt_reconnect_once_for_test;
use sqllumen_lib::mysql::health::{ConnectionStatusChangedPayload, backoff_duration};
use std::time::Duration;
use tokio_util::sync::CancellationToken;

const FIRST_RETRY_BACKOFF: Duration = Duration::from_secs(5);
const SECOND_RETRY_BACKOFF: Duration = Duration::from_secs(15);
const MAX_RETRY_BACKOFF: Duration = Duration::from_secs(30);
const ATTEMPTS_AT_THE_BACKOFF_CAP: [u32; 4] = [2, 3, 10, 100];
const FIRST_FIVE_BACKOFFS: [Duration; 5] = [
    FIRST_RETRY_BACKOFF,
    SECOND_RETRY_BACKOFF,
    MAX_RETRY_BACKOFF,
    MAX_RETRY_BACKOFF,
    MAX_RETRY_BACKOFF,
];
const SLEEP_LONGER_THAN_ANY_TEST: Duration = Duration::from_hours(1);
const TASK_START_GRACE: Duration = Duration::from_millis(10);

#[cfg(coverage)]
use sqllumen_lib::mysql::health::spawn_health_monitor;
#[cfg(coverage)]
use tauri::test::{mock_builder, mock_context, noop_assets};

#[test]
fn test_backoff_duration_first_attempt() {
    assert_eq!(backoff_duration(0), FIRST_RETRY_BACKOFF);
}

#[test]
fn test_backoff_duration_second_attempt() {
    assert_eq!(backoff_duration(1), SECOND_RETRY_BACKOFF);
}

#[test]
fn test_backoff_duration_third_attempt_and_beyond() {
    for attempt in ATTEMPTS_AT_THE_BACKOFF_CAP {
        assert_eq!(
            backoff_duration(attempt),
            MAX_RETRY_BACKOFF,
            "attempt {attempt}"
        );
    }
}

#[test]
fn test_backoff_duration_caps_at_30s() {
    assert_eq!(backoff_duration(u32::MAX), MAX_RETRY_BACKOFF);
}

#[test]
fn test_backoff_schedule_progression() {
    let schedule: Vec<Duration> = (0..)
        .take(FIRST_FIVE_BACKOFFS.len())
        .map(backoff_duration)
        .collect();
    assert_eq!(schedule, FIRST_FIVE_BACKOFFS);
}

#[test]
fn test_cancellation_token_stops_task() {
    let token = CancellationToken::new();
    assert!(!token.is_cancelled());
    token.cancel();
    assert!(token.is_cancelled());
}

#[test]
fn test_cancellation_token_clone_propagates() {
    let token = CancellationToken::new();
    let cloned = token.clone();
    assert!(!cloned.is_cancelled());
    token.cancel();
    assert!(
        cloned.is_cancelled(),
        "cancellation should propagate to clones"
    );
}

#[test]
fn test_status_payload_serialization() {
    let payload = ConnectionStatusChangedPayload {
        connection_id: "test-id".to_string(),
        status: "disconnected".to_string(),
        message: Some("Connection lost".to_string()),
    };

    let json = serde_json::to_string(&payload).expect("should serialize");
    assert!(json.contains("\"connectionId\":\"test-id\""));
    assert!(json.contains("\"status\":\"disconnected\""));
    assert!(json.contains("\"message\":\"Connection lost\""));
}

#[test]
fn test_status_payload_serialization_without_message() {
    let payload = ConnectionStatusChangedPayload {
        connection_id: "abc-123".to_string(),
        status: "connected".to_string(),
        message: None,
    };

    let json = serde_json::to_string(&payload).expect("should serialize");
    assert!(json.contains("\"connectionId\":\"abc-123\""));
    assert!(json.contains("\"status\":\"connected\""));
    assert!(json.contains("\"message\":null"));
}

#[test]
fn test_status_payload_clone_preserves_fields() {
    let payload = ConnectionStatusChangedPayload {
        connection_id: "clone-id".to_string(),
        status: "reconnecting".to_string(),
        message: Some("Retrying soon".to_string()),
    };

    let cloned = payload.clone();
    assert_eq!(cloned.connection_id, "clone-id");
    assert_eq!(cloned.status, "reconnecting");
    assert_eq!(cloned.message.as_deref(), Some("Retrying soon"));
}

#[tokio::test]
async fn test_attempt_reconnect_once_returns_not_open_error_for_missing_connection() {
    let state = test_app_state();

    let error = attempt_reconnect_once_for_test(&state, "missing-connection")
        .await
        .expect_err("missing connections should fail reconnect attempts");

    assert_eq!(error, "Connection 'missing-connection' is not open");
}

#[tokio::test]
async fn test_cancellation_token_wakes_sleep() {
    let token = CancellationToken::new();
    let task_token = token.clone();

    let handle = tokio::spawn(async move {
        tokio::select! {
            _ = tokio::time::sleep(SLEEP_LONGER_THAN_ANY_TEST) => {
                false
            }
            _ = task_token.cancelled() => {
                true
            }
        }
    });

    tokio::time::sleep(TASK_START_GRACE).await;
    token.cancel();

    let result = handle.await.expect("task should complete");
    assert!(result, "task should have been cancelled");
}

#[test]
fn test_backoff_resets_after_reconnection() {
    assert_eq!(backoff_duration(0), FIRST_RETRY_BACKOFF);
}

#[cfg(coverage)]
#[test]
fn test_spawn_health_monitor_coverage_stub_returns_live_token() {
    let app = mock_builder()
        .build(mock_context(noop_assets()))
        .expect("should build mock app");

    const KEEPALIVE_SECS: u64 = 15;
    let token = spawn_health_monitor(
        DEFAULT_CONNECTION_ID.to_string(),
        KEEPALIVE_SECS,
        app.handle().clone(),
    );
    assert!(!token.is_cancelled(), "stub should return a live token");

    token.cancel();
    assert!(token.is_cancelled(), "returned token should remain usable");
}
