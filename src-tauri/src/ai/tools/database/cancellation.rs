use super::coordinator::Failure;
use super::execution::{Output, Read};
use crate::ai::harness::events::OperationState;
use crate::mysql::logged_query::{self, LoggedStatement};
use crate::mysql::pool::{connection_thread_id, kill_query_sql};
use mysql_async::Conn;
use std::future::Future;
use std::pin::Pin;
use std::time::Duration;
use tokio::sync::watch;
use tokio::time::{Instant, timeout};

const VERIFY: &str = "SELECT ID FROM information_schema.PROCESSLIST WHERE ID = ? AND COMMAND IN ('Query', 'Execute') AND LOCATE(?, INFO) > 0";
const STOP_WINDOW: Duration = Duration::from_secs(1);
const UNCONFIRMED: &str = "Stop could not be confirmed. Waiting for the original read.";

pub struct StopWatcher {
    receiver: watch::Receiver<u64>,
    seen: u64,
}

impl StopWatcher {
    pub fn new(receiver: watch::Receiver<u64>) -> Self {
        Self { receiver, seen: 0 }
    }

    pub fn acknowledge(&mut self) {
        self.seen = *self.receiver.borrow_and_update();
    }

    pub async fn next_stop(&mut self) {
        let target = self.seen;
        let Ok(current) = self.receiver.wait_for(|count| *count > target).await else {
            std::future::pending::<()>().await;
            return;
        };
        self.seen = *current;
    }
}

pub struct RetryLoop {
    pub deadline: Instant,
    pub confirmed: bool,
    pub watcher: StopWatcher,
}

async fn interrupt(read: &Read<'_>, thread: u64) -> Result<(), Failure> {
    let mut control = read
        .lease
        .pool
        .checkout()
        .await
        .map_err(Failure::database)?;
    let verify = LoggedStatement::bound(
        VERIFY,
        vec![thread.into(), read.statement.marker.as_str().into()],
    );
    let owner = logged_query::fetch_first_decoded(&mut control, verify)
        .await
        .map_err(Failure::database)?
        .ok_or(Failure::Unconfirmed)?;
    let same = owner.unsigned(0).map_err(Failure::database)? == thread
        && connection_thread_id(&control) != thread;
    if !same {
        return Err(Failure::Unconfirmed);
    }
    let kill = kill_query_sql(thread);
    logged_query::execute(&mut control, LoggedStatement::text(&kill))
        .await
        .map_err(Failure::database)?;
    Ok(())
}

async fn attempt_stop(read: &Read<'_>, thread: u64) -> bool {
    read.operation.update(OperationState::Stopping);
    let sent = timeout(STOP_WINDOW, interrupt(read, thread)).await;
    if matches!(sent, Ok(Ok(()))) {
        return true;
    }
    tracing::warn!(thread, "assistant stop failed ownership or delivery check");
    read.operation.update(OperationState::StopFailed {
        message: UNCONFIRMED.into(),
    });
    false
}

pub fn settled_result(result: Result<Output, Failure>, confirmed: bool) -> Result<Output, Failure> {
    if !confirmed {
        return Err(Failure::Unconfirmed);
    }
    match result {
        Err(Failure::Interrupted) => Err(Failure::Stopped),
        Ok(output) => Ok(output),
        Err(_) => Err(Failure::Unconfirmed),
    }
}

pub async fn settle_stopped_with<StreamFuture, RetryFuture>(
    mut loop_state: RetryLoop,
    mut stream: Pin<&mut StreamFuture>,
    mut retry: impl FnMut() -> RetryFuture,
) -> Result<Output, Failure>
where
    StreamFuture: Future<Output = Result<Output, Failure>>,
    RetryFuture: Future<Output = bool>,
{
    while !loop_state.confirmed {
        tokio::select! {
            biased;
            () = tokio::time::sleep_until(loop_state.deadline) => return Err(Failure::Unconfirmed),
            result = &mut stream => return settled_result(result, false),
            () = loop_state.watcher.next_stop() => {
                loop_state.confirmed = retry().await;
            }
        }
    }
    let remaining = loop_state
        .deadline
        .saturating_duration_since(Instant::now());
    match timeout(remaining, &mut stream).await {
        Ok(result) => settled_result(result, true),
        Err(_) => Err(Failure::Unconfirmed),
    }
}

pub async fn run(
    connection: &mut Conn,
    read: &Read<'_>,
    deadline: Instant,
) -> Result<Output, Failure> {
    let thread = connection_thread_id(connection);
    let stop = read.operation.stop_signal();
    let mut watcher = StopWatcher::new(read.operation.stop_requests());
    let stream = read.stream(connection);
    tokio::pin!(stream);
    let reason = tokio::select! {
        biased;
        () = tokio::time::sleep_until(deadline) => Failure::Timeout,
        result = &mut stream => return result,
        () = watcher.next_stop() => Failure::Stopped,
        () = stop.cancelled() => Failure::Stopped,
        () = read.invocation.cancellation.cancelled() => Failure::Stopped,
        () = read.lease.closed.cancelled() => Failure::Stopped,
    };
    watcher.acknowledge();
    let confirmed = attempt_stop(read, thread).await;
    if matches!(reason, Failure::Timeout) {
        let _ = timeout(STOP_WINDOW, &mut stream).await;
        return Err(Failure::Timeout);
    }
    let loop_state = RetryLoop {
        deadline,
        confirmed,
        watcher,
    };
    settle_stopped_with(loop_state, stream, || attempt_stop(read, thread)).await
}
