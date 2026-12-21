use crate::ai::harness::session::{ChatId, ExecutionPoolGeneration};
use std::collections::VecDeque;
use std::time::Duration;

const RETRY_CHAT_CAPACITY: usize = 64;

#[derive(Clone, PartialEq, Eq)]
pub(super) struct ReadAttempt {
    chat: ChatId,
    sequence: u64,
}

pub(super) struct RetryTimeout {
    pub(super) key: String,
    pub(super) deadline: Duration,
    pub(super) pool_generation: ExecutionPoolGeneration,
}

pub(super) struct StartedRead {
    pub(super) attempt: ReadAttempt,
    pub(super) previous_timeout: Option<RetryTimeout>,
}

struct Entry {
    attempt: ReadAttempt,
    timeout: Option<RetryTimeout>,
}

#[derive(Default)]
pub(super) struct RetryLedger {
    recent: VecDeque<Entry>,
    sequence: u64,
}

impl RetryLedger {
    pub(super) fn begin(&mut self, chat: &ChatId) -> StartedRead {
        let previous_timeout = self.take(chat);
        self.sequence += 1;
        let attempt = ReadAttempt {
            chat: chat.clone(),
            sequence: self.sequence,
        };
        if self.recent.len() == RETRY_CHAT_CAPACITY {
            self.recent.pop_front();
        }
        self.recent.push_back(Entry {
            attempt: attempt.clone(),
            timeout: None,
        });
        StartedRead {
            attempt,
            previous_timeout,
        }
    }

    fn take(&mut self, chat: &ChatId) -> Option<RetryTimeout> {
        let index = self
            .recent
            .iter()
            .position(|entry| &entry.attempt.chat == chat)?;
        self.recent.remove(index)?.timeout
    }

    pub(super) fn record_timeout(&mut self, attempt: &ReadAttempt, timeout: RetryTimeout) -> bool {
        let current = self
            .recent
            .iter_mut()
            .find(|entry| &entry.attempt == attempt);
        let Some(entry) = current else {
            return false;
        };
        entry.timeout = Some(timeout);
        true
    }
}
