use super::execution::{Read, ReadLimits, format_read_limit};
use super::extension::RetryLedger;
use super::read_policy::{Refusal, Verified};
use super::read_request::ReadRequest;
use super::server_support::UNSUPPORTED_SERVER;
use super::statement::{Statement, StatementInput};
use crate::ai::harness::access::{
    ApprovalGrant, ApprovalOutcome, ApprovalWait, GrantCheck, ReadExtension,
};
use crate::ai::harness::events::{
    OperationDetails, OperationKind, OperationState, OperationTerminal,
};
use crate::ai::harness::session::{ChatId, OperationId};
use crate::ai::tools::contracts::{ToolInvocation, ToolOutcome, ToolStatus};
use crate::mysql::registry::{ConnectionRegistry, PoolLease};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

const CONCURRENCY: usize = 3;
const STALE: &str = "Connection, permission or metadata changed. Send the question again.";
const ZONE_CHANGED: &str =
    "Database time zone changed. Send the question again to refresh the date bounds.";
const FAILED: &str = "Database read failed. It was not replayed.";
const LOOKUP_FAILED: &str = "Search failed. It was not replayed.";
const UNCERTAIN: &str = "Stop unconfirmed. The original checkout was discarded.";
const RETRY_REFUSED: &str = "No unused retry is available for this exact read in this chat. A retry requires the same SQL and bound values.";

#[derive(Clone, Debug)]
pub enum Failure {
    Database,
    Lookup,
    Invalidated,
    ZoneChanged,
    Rejected,
    Cancelled,
    Timeout,
    RetryRefused,
    Stopped,
    Unconfirmed,
    Interrupted,
    Denied,
    Refused(Refusal),
    UnsupportedServer,
}
impl Failure {
    pub fn refused(refusal: Refusal) -> Self {
        tracing::warn!(
            subject = %refusal.subject,
            kind = refusal.kind.as_deref().unwrap_or_default(),
            reason = %refusal.reason,
            "assistant read refused by database policy"
        );
        Self::Refused(refusal)
    }
    pub fn database(_error: impl std::fmt::Display) -> Self {
        tracing::warn!("assistant database operation failed");
        Self::Database
    }
    pub fn lookup(error: impl std::fmt::Display) -> Self {
        tracing::warn!(error = %error, "assistant schema or memory lookup failed");
        Self::Lookup
    }
    pub fn mysql(error: mysql_async::Error) -> Self {
        const INTERRUPTED: u16 = 1317;
        const MYSQL_EXECUTION_TIMEOUT: u16 = 3024;
        const MARIADB_STATEMENT_TIMEOUT: u16 = 1969;
        let mysql_async::Error::Server(server) = &error else {
            return Self::database(error);
        };
        match server.code {
            INTERRUPTED => Self::Interrupted,
            MYSQL_EXECUTION_TIMEOUT | MARIADB_STATEMENT_TIMEOUT => Self::Timeout,
            _ => Self::database(error),
        }
    }
    pub fn outcome(self) -> ToolOutcome {
        match self {
            Self::Invalidated => ToolOutcome::ended(ToolStatus::Invalidated, STALE),
            Self::ZoneChanged => ToolOutcome::ended(ToolStatus::Invalidated, ZONE_CHANGED),
            Self::Rejected => ToolOutcome::ended(ToolStatus::Rejected, "Read rejected."),
            Self::Cancelled | Self::Stopped => {
                ToolOutcome::ended(ToolStatus::Cancelled, "Read cancelled.")
            }
            Self::Timeout => ToolOutcome::ended(ToolStatus::TimedOut, "Read timed out."),
            Self::RetryRefused => ToolOutcome::ended(ToolStatus::Denied, RETRY_REFUSED),
            Self::Unconfirmed => ToolOutcome::ended(ToolStatus::Failed, UNCERTAIN),
            Self::Denied => {
                ToolOutcome::ended(ToolStatus::Denied, "Read refused by database policy.")
            }
            Self::Refused(refusal) => {
                ToolOutcome::ended(ToolStatus::Denied, format!("Read refused. {refusal}."))
            }
            Self::UnsupportedServer => ToolOutcome::ended(ToolStatus::Denied, UNSUPPORTED_SERVER),
            Self::Database | Self::Interrupted => ToolOutcome::ended(ToolStatus::Failed, FAILED),
            Self::Lookup => ToolOutcome::ended(ToolStatus::Failed, LOOKUP_FAILED),
        }
    }
    pub fn terminal(&self) -> OperationTerminal {
        match self {
            Self::Invalidated => OperationTerminal::Invalidated {
                reason: STALE.into(),
            },
            Self::ZoneChanged => OperationTerminal::Invalidated {
                reason: ZONE_CHANGED.into(),
            },
            Self::Rejected => OperationTerminal::Rejected,
            Self::Cancelled => OperationTerminal::Cancelled,
            Self::Stopped => OperationTerminal::Stopped,
            Self::Timeout => OperationTerminal::TimedOut,
            Self::Unconfirmed => OperationTerminal::Failed {
                message: UNCERTAIN.into(),
            },
            Self::Lookup => OperationTerminal::Failed {
                message: LOOKUP_FAILED.into(),
            },
            Self::UnsupportedServer => OperationTerminal::Failed {
                message: UNSUPPORTED_SERVER.into(),
            },
            _ => OperationTerminal::Failed {
                message: FAILED.into(),
            },
        }
    }
}

enum TimeoutNotice {
    RetryAllowed,
    RequestsOff,
    TimedOutAgain,
    Superseded,
}

impl TimeoutNotice {
    fn outcome(self, deadline: Duration, longest: Duration) -> ToolOutcome {
        let limit = format_read_limit(deadline);
        let message = match self {
            Self::RetryAllowed => {
                let cap = format_read_limit(longest);
                format!(
                    "Read timed out after {limit} with no rows returned. Request approval now for one {cap} retry. Repeat the exact read with longerLimit before changing any filters, dates or joins. If declined or unsuccessful, narrow the read or report an incomplete result."
                )
            }
            Self::RequestsOff => format!(
                "Read timed out after {limit} with no rows returned. Longer reads are off in settings. Narrow the filters or date range, or report the result as incomplete."
            ),
            Self::TimedOutAgain => format!(
                "Read timed out again after {limit}, the longest allowed. Do not retry. Narrow the read or report the result as incomplete."
            ),
            Self::Superseded => format!(
                "Read timed out after {limit} with no rows returned. This read is no longer eligible for a longer limit. Narrow the read or report the result as incomplete."
            ),
        };
        ToolOutcome::ended(ToolStatus::TimedOut, message)
    }
}

struct PreparedRead {
    verified: Verified,
    statement: Statement,
    deadline: Duration,
}

struct Entry {
    id: OperationId,
    connection: String,
    chat: ChatId,
    running: bool,
}
#[derive(Default)]
pub struct Coordinator {
    entries: Mutex<Vec<Entry>>,
    retries: Mutex<RetryLedger>,
    changes: watch::Sender<u64>,
    #[cfg(feature = "test-utils")]
    pub barrier: Mutex<Option<super::ReadBarrier>>,
    #[cfg(feature = "test-utils")]
    pub limits_override: Mutex<Option<ReadLimits>>,
}

pub struct Ticket<'a> {
    queue: &'a Coordinator,
    id: OperationId,
}
impl Drop for Ticket<'_> {
    fn drop(&mut self) {
        self.queue.lock().retain(|entry| entry.id != self.id);
        self.queue.changes.send_modify(|revision| *revision += 1);
    }
}

impl Coordinator {
    fn lock(&self) -> MutexGuard<'_, Vec<Entry>> {
        self.entries.lock().expect("read queue poisoned")
    }
    pub fn enqueue(&self, read: &Read<'_>) -> Ticket<'_> {
        let id = read.operation.id().clone();
        self.lock().push(Entry {
            id: id.clone(),
            connection: read.lease.connection_id.clone(),
            chat: read.invocation.identity.chat.clone(),
            running: false,
        });
        Ticket { queue: self, id }
    }

    pub fn reserve(&self, read: &Read<'_>) -> Option<usize> {
        let mut entries = self.lock();
        let mut running = 0;
        let mut position = 1;
        let mut busy = false;
        let mut earlier = false;
        let mut ahead = true;
        for entry in entries
            .iter()
            .filter(|entry| entry.connection == read.lease.connection_id)
        {
            let same_chat = entry.chat == read.invocation.identity.chat;
            let current = entry.id == *read.operation.id();
            ahead &= !current;
            running += usize::from(entry.running);
            busy |= entry.running && same_chat;
            earlier |= ahead && !entry.running && same_chat;
            position += usize::from(ahead && !entry.running);
        }
        let blocked = running >= CONCURRENCY || busy || earlier;
        if blocked {
            return Some(position);
        }
        let entry = entries
            .iter_mut()
            .find(|entry| entry.id == *read.operation.id())
            .expect("queued read");
        entry.running = true;
        None
    }

    pub async fn wait(&self, read: &Read<'_>) -> Result<(), Failure> {
        let mut changes = self.changes.subscribe();
        while let Some(position) = self.reserve(read) {
            read.operation.update(OperationState::Queued { position });
            changes.changed().await.map_err(Failure::database)?;
        }
        read.operation
            .update(OperationState::Queued { position: 1 });
        self.changes.send_modify(|revision| *revision += 1);
        Ok(())
    }

    pub async fn run(
        &self,
        context: Context<'_>,
        request: ReadRequest,
    ) -> Result<ToolOutcome, Failure> {
        let PreparedRead {
            verified,
            statement,
            deadline,
        } = context.prepare_read(&request, self).await?;
        let details = OperationDetails {
            kind: OperationKind::Query,
            label: format!("Read {}", statement.review.target),
            target: Some(statement.review.target.clone()),
            statement: Some(statement.review.statement.clone()),
            bound_values: statement.review.bound_values.clone(),
            time_limit_seconds: Some(deadline.as_secs()),
        };
        let operation = context.invocation.events.begin_operation(details);
        let read = Read {
            invocation: context.invocation,
            lease: context.lease,
            request,
            verified,
            statement,
            operation: &operation,
            deadline,
            #[cfg(feature = "test-utils")]
            barrier: self.barrier.lock().expect("barrier lock").clone(),
        };
        let result = self.schedule(&context, &read).await;
        let terminal = match &result {
            Ok(_) => OperationTerminal::Completed,
            Err(error) => error.terminal(),
        };
        let rows = result.as_ref().ok().and_then(|outcome| outcome.row_count);
        let outcome = match result {
            Err(Failure::Timeout) => {
                let longest = context.limits.longest;
                Ok(self
                    .timeout_notice(&read, longest)
                    .outcome(deadline, longest))
            }
            result => result,
        };
        operation.finish_with(terminal, rows);
        outcome
    }

    fn retries(&self) -> MutexGuard<'_, RetryLedger> {
        self.retries.lock().expect("retry ledger poisoned")
    }

    fn timeout_notice(&self, read: &Read<'_>, longest: Duration) -> TimeoutNotice {
        if read.statement.review.extension.is_some() {
            return TimeoutNotice::TimedOutAgain;
        }
        if longest <= read.deadline {
            return TimeoutNotice::RequestsOff;
        }
        if !self.retries().record_timeout(read) {
            return TimeoutNotice::Superseded;
        }
        TimeoutNotice::RetryAllowed
    }

    async fn schedule(
        &self,
        context: &Context<'_>,
        read: &Read<'_>,
    ) -> Result<ToolOutcome, Failure> {
        let grant = context.approval(read).await?;
        let _ticket = self.enqueue(read);
        let stop = read.operation.stop_signal();
        let connection = tokio::select! {
            biased;
            ()=stop.cancelled()=>return Err(Failure::Cancelled),
            failure=context.invalidated()=>return Err(failure),
            result=async { self.wait(read).await?; read.lease.pool.checkout().await.map_err(Failure::database) }=>result?,
        };
        read.run(
            connection,
            Permit {
                registry: context.registry,
                grant,
            },
        )
        .await
    }
}

pub struct Context<'a> {
    pub registry: &'a ConnectionRegistry,
    pub lease: &'a PoolLease,
    pub invocation: &'a ToolInvocation,
    pub limits: ReadLimits,
}
impl Context<'_> {
    async fn prepare_read(
        &self,
        request: &ReadRequest,
        coordinator: &Coordinator,
    ) -> Result<PreparedRead, Failure> {
        let current = self.invocation.access.current();
        let allowed = current == Some(self.invocation.permissions)
            && self.invocation.permissions.effective.allow_select;
        if !allowed {
            return Err(Failure::Invalidated);
        }
        let unavailable = request.longer_limit.is_some()
            && (self.limits.longest <= self.limits.default
                || !coordinator.retries().has_timeout(self));
        if unavailable {
            return Err(Failure::RetryRefused);
        }
        let verified = tokio::select! {
            biased;
            failure = self.invalidated() => return Err(failure),
            result = self.inspect(request) => result?,
        };
        let mut statement = Statement::build(&StatementInput {
            request,
            verified: &verified,
            identity: &self.invocation.identity,
            deadline: self.limits.default,
            extension: None,
        })
        .map_err(|reason| Failure::refused(request.refusal(reason)))?;
        let mut deadline = self.limits.default;
        if let Some(longer_limit) = &request.longer_limit {
            let original = coordinator
                .retries()
                .take(self, statement.retry_key())
                .ok_or(Failure::RetryRefused)?;
            deadline = self.limits.longest;
            statement.extend_limit(ReadExtension {
                timed_out_after_seconds: original.as_secs(),
                requested_seconds: deadline.as_secs(),
                reason: longer_limit.reason.clone(),
            });
        }
        Ok(PreparedRead {
            verified,
            statement,
            deadline,
        })
    }

    async fn inspect(&self, request: &ReadRequest) -> Result<Verified, Failure> {
        let mut connection = self
            .lease
            .pool
            .checkout()
            .await
            .map_err(Failure::database)?;
        Verified::inspect(&mut connection, request)
            .await
            .map_err(Failure::from)
    }
    pub async fn invalidated(&self) -> Failure {
        tokio::select! {
            ()=self.invocation.cancellation.cancelled()=>Failure::Cancelled,
            ()=self.lease.retired.cancelled()=>Failure::Invalidated,
            ()=self.invocation.access.changed_since(&self.invocation.permissions)=>Failure::Invalidated,
        }
    }
    pub async fn approval(&self, read: &Read<'_>) -> Result<Option<ApprovalGrant>, Failure> {
        if !read.needs_approval() {
            return Ok(None);
        }
        let stop = read.operation.stop_signal();
        let cancellation = CancellationToken::new();
        let wait = ApprovalWait {
            request: read.statement.review.clone(),
            cancellation: &cancellation,
        };
        let pending = self.invocation.approvals.request(wait);
        tokio::pin!(pending);
        let failure = tokio::select! {
            biased;
            ()=stop.cancelled()=>Failure::Cancelled,
            failure=self.invalidated()=>failure,
            outcome=&mut pending=>return resolve(outcome),
        };
        cancellation.cancel();
        pending.await;
        Err(failure)
    }
}

pub fn resolve(outcome: ApprovalOutcome) -> Result<Option<ApprovalGrant>, Failure> {
    match outcome {
        ApprovalOutcome::Approved(grant) => Ok(Some(grant)),
        ApprovalOutcome::Rejected => Err(Failure::Rejected),
        ApprovalOutcome::Invalidated { .. } => Err(Failure::Invalidated),
        ApprovalOutcome::Cancelled => Err(Failure::Cancelled),
    }
}

pub struct Permit<'a> {
    registry: &'a ConnectionRegistry,
    grant: Option<ApprovalGrant>,
}
impl<'a> Permit<'a> {
    #[cfg(feature = "test-utils")]
    pub fn new(registry: &'a ConnectionRegistry, grant: Option<ApprovalGrant>) -> Self {
        Self { registry, grant }
    }

    pub fn authorize(self, read: &Read<'_>) -> Result<(), Failure> {
        self.registry
            .dispatch(read.lease, || self.consume(read))
            .ok_or(Failure::Invalidated)?
    }
    fn consume(&self, read: &Read<'_>) -> Result<(), Failure> {
        let invocation = read.invocation;
        let cancelled =
            read.operation.stop_signal().is_cancelled() || invocation.cancellation.is_cancelled();
        if cancelled {
            return Err(Failure::Cancelled);
        }
        let current = invocation.access.current().ok_or(Failure::Invalidated)?;
        let valid = current == invocation.permissions
            && current.effective.allow_select
            && !read.lease.retired.is_cancelled();
        if !valid {
            return Err(Failure::Invalidated);
        }
        if !read.needs_approval() {
            return Ok(());
        }
        let grant = self.grant.as_ref().ok_or(Failure::Denied)?;
        let check = GrantCheck {
            fingerprint: &read.statement.review.fingerprint(),
            identity: &invocation.identity,
            pool_generation: Some(read.lease.generation),
        };
        grant.consume(&check).map_err(|_| Failure::Denied)
    }
}
