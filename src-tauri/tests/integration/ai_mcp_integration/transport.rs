use super::*;

impl Remote {
    pub(super) fn resume(&self) -> Reply {
        let records = self.records.lock().unwrap();
        let call = records
            .iter()
            .find(|request| request.rpc["method"] == "tools/call")
            .unwrap();
        event(&call.rpc, "large_event")
    }

    pub(super) async fn call(&self, request: &Value) -> Reply {
        self.accepted.notify_one();
        let mode = self.current();
        match mode {
            "expired" => Reply::status("404 Not Found"),
            "diagnostic" => Reply {
                headers: "Content-Type: text/plain\r\n".into(),
                content: text(&TRANSPORT["secret"]).repeat(64 * KIB),
                ..Reply::status("503 Unavailable")
            },
            "resume" => event(request, mode),
            "lost" => Reply::status(""),
            "redirect" => Reply {
                headers: format!("Location: {}/redirected\r\n", self.origin),
                ..Reply::status("307 Temporary Redirect")
            },
            "error" | "echo" => Reply::rpc(request, &TRANSPORT[mode]),
            "blocked" => {
                self.release.notified().await;
                Reply::rpc(request, &TRANSPORT["call"])
            }
            "event" | "broken" | "large_event" | "changed" => event(request, mode),
            "large_json" | "boundary" | "stored" | "mixed" | "partial" | "oversized_text" => {
                results::response(request, mode)
            }
            _ => Reply::rpc(request, &TRANSPORT["call"]),
        }
    }
}

fn event(request: &Value, mode: &str) -> Reply {
    let json = Reply::rpc(request, &TRANSPORT["call"]).content;
    let content = match mode {
        "broken" => "data: {\n\n".into(),
        "resume" => "id: checkpoint\nretry: 1\ndata: \n\n".into(),
        "large_event" => format!("data: {}{json}\n\n", " ".repeat(FRAME)),
        "changed" => format!(
            "data: {{\"jsonrpc\":\"2.0\",\"method\":\"notifications/tools/list_changed\"}}\n\ndata: {json}\n\n"
        ),
        _ => format!("data: {json}\n\n"),
    };
    Reply {
        headers: "Content-Type: text/event-stream\r\n".into(),
        content,
        ..Reply::status("200 OK")
    }
}

async fn no_replay(mode: &'static str) {
    let fixture = Fixture::connected().await;
    fixture.remote.mode(mode);
    let owner = &fixture.owner;
    let invocation = fixture.chat.call(owner).await;
    let outcome = tokio::time::timeout(WAIT, owner.execute(invocation))
        .await
        .unwrap();
    if mode == "resume" {
        assert_resume(&fixture.remote);
    }
    let key = match mode {
        "expired" => "expired",
        _ => "lost",
    };
    assert_eq!(
        outcome,
        ToolOutcome::ended(ToolStatus::Failed, text(&TRANSPORT[key]))
    );
    fixture.remote.mode("");
    tokio::time::timeout(WAIT, wait_until_connected(owner))
        .await
        .unwrap();
    let repeated = fixture.chat.call(owner).await;
    assert_eq!(
        owner.execute(repeated).await,
        ToolOutcome::ended(ToolStatus::Invalidated, text(&TRANSPORT["invalid"]))
    );
    assert_eq!(fixture.remote.sequence(), TRANSPORT["sequence"]);
}

fn assert_resume(remote: &Remote) {
    let records = remote.records.lock().unwrap();
    let ids: Vec<_> = records
        .iter()
        .filter_map(|request| request.headers.get("last-event-id"))
        .collect();
    assert_eq!(json!(ids), TRANSPORT["resumed"]);
}

#[tokio::test]
async fn resumed_event_uses_the_same_limit() {
    no_replay("resume").await;
}

#[tokio::test]
async fn large_http_errors_are_sanitized() {
    no_replay("diagnostic").await;
}

#[tokio::test]
async fn expired_session_does_not_repeat_the_post() {
    no_replay("expired").await;
}

#[tokio::test]
async fn delivery_without_a_response_is_never_replayed() {
    no_replay("lost").await;
}

#[tokio::test]
async fn redirects_are_not_followed() {
    no_replay("redirect").await;
}

#[tokio::test]
async fn stop_notifies_remote_and_retires_the_operation() {
    let fixture = Fixture::connected().await;
    fixture.remote.mode("blocked");
    let call = fixture.chat.call(&fixture.owner).await;
    let pending = tokio::spawn(fixture.owner.execute(call));
    tokio::time::timeout(WAIT, fixture.remote.accepted.notified())
        .await
        .unwrap();
    let board = &fixture.chat.operations;
    board.request_stop(&board.list()[0].operation_id).unwrap();
    assert_eq!(
        pending.await.unwrap(),
        ToolOutcome::ended(ToolStatus::Cancelled, text(&TRANSPORT["cancelled"]))
    );
    tokio::time::timeout(WAIT, fixture.remote.stopped.notified())
        .await
        .unwrap();
    assert_eq!(fixture.remote.sequence(), TRANSPORT["cancel"]);
    assert_eq!(board.list(), Vec::new());
    fixture.remote.release.notify_one();
}

#[tokio::test]
async fn fragmented_sse_is_decoded_and_remote_errors_are_private() {
    let mut fixture = Fixture::connected().await;
    fixture.remote.mode("event");
    let call = fixture.chat.call(&fixture.owner).await;
    results::assert_inline(fixture.owner.execute(call).await, "event");
    for mode in ["error", "echo"] {
        fixture.chat.turn = TurnId::generate();
        fixture.remote.mode(mode);
        let invocation = fixture.chat.call(&fixture.owner).await;
        let outcome = fixture.owner.execute(invocation).await;
        assert_eq!(
            outcome,
            ToolOutcome::ended(ToolStatus::Failed, text(&TRANSPORT["failed"]))
        );
    }
}

#[tokio::test]
async fn broken_stream_is_not_evidence() {
    no_replay("broken").await;
}

#[tokio::test]
async fn oversized_event_is_not_evidence() {
    no_replay("large_event").await;
}

#[tokio::test]
async fn oversized_json_is_not_evidence() {
    no_replay("large_json").await;
}
