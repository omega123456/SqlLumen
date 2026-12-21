use super::coordinator::Context;
use super::execution::Read;
use crate::ai::harness::access::AccessWatch;
use crate::ai::harness::session::{ChatId, ExecutionPoolGeneration};
use std::collections::HashMap;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

struct RetryTimeout {
    key: String,
    deadline: Duration,
}

struct ChatTimeouts {
    access: AccessWatch,
    generation: ExecutionPoolGeneration,
    retired: CancellationToken,
    pending: Vec<RetryTimeout>,
}

impl ChatTimeouts {
    fn is_active(&self) -> bool {
        !self.retired.is_cancelled() && self.access.current().is_some()
    }
}

#[derive(Default)]
pub(super) struct RetryLedger {
    chats: HashMap<ChatId, ChatTimeouts>,
}

impl RetryLedger {
    pub(super) fn record_timeout(&mut self, read: &Read<'_>) -> bool {
        self.chats.retain(|_, chat| chat.is_active());
        let invalidated =
            read.lease.retired.is_cancelled() || read.invocation.cancellation.is_cancelled();
        if invalidated {
            return false;
        }
        let identity = &read.invocation.identity;
        let chat = self
            .chats
            .entry(identity.chat.clone())
            .or_insert_with(|| ChatTimeouts {
                access: read.invocation.access.clone(),
                generation: read.lease.generation,
                retired: read.lease.retired.clone(),
                pending: Vec::new(),
            });
        chat.pending.push(RetryTimeout {
            key: read.statement.retry_key().to_owned(),
            deadline: read.deadline,
        });
        true
    }

    pub(super) fn has_timeout(&self, context: &Context<'_>) -> bool {
        let chat = &context.invocation.identity.chat;
        self.chats.get(chat).is_some_and(|timeouts| {
            timeouts.generation == context.lease.generation && !timeouts.pending.is_empty()
        })
    }

    pub(super) fn take(&mut self, context: &Context<'_>, key: &str) -> Option<Duration> {
        let chat = &context.invocation.identity.chat;
        let timeouts = self.chats.get_mut(chat)?;
        if timeouts.generation != context.lease.generation {
            return None;
        }
        let index = timeouts
            .pending
            .iter()
            .position(|timeout| timeout.key == key && timeout.deadline < context.limits.longest)?;
        Some(timeouts.pending.remove(index).deadline)
    }
}
