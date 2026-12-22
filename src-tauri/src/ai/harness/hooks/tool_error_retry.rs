use std::collections::HashMap;

use super::{BatchResult, HarnessHook, NOTICE_SEPARATOR, Observation, PostRoundDecision};

pub const FAILURES_BEFORE_NOTICE: usize = 2;

#[derive(Default)]
pub struct ToolErrorRetryHook {
    failures_in_a_row: HashMap<String, usize>,
}

impl HarnessHook for ToolErrorRetryHook {
    fn reason_code(&self) -> &'static str {
        "tool_error_retry"
    }

    fn after_round(&mut self, batch: &mut [BatchResult]) -> PostRoundDecision {
        let notices: Vec<String> = batch
            .iter()
            .filter_map(|result| self.observe(result))
            .collect();
        if notices.is_empty() {
            return PostRoundDecision::Continue;
        }
        PostRoundDecision::Notice(notices.join(NOTICE_SEPARATOR))
    }
}

impl ToolErrorRetryHook {
    fn observe(&mut self, result: &BatchResult) -> Option<String> {
        let tool = &result.record.tool;
        match result.observation {
            Observation::Refused => None,
            Observation::InvalidRequest => self
                .reaches_retry_limit(tool)
                .then(|| invalid_request_message(tool)),
            Observation::Failure => self
                .reaches_retry_limit(tool)
                .then(|| retry_limit_message(tool)),
            Observation::Search { .. } | Observation::Evidence { .. } => {
                self.failures_in_a_row.remove(tool);
                None
            }
        }
    }

    fn reaches_retry_limit(&mut self, tool: &str) -> bool {
        let failures = self.failures_in_a_row.entry(tool.to_string()).or_default();
        *failures += 1;
        *failures == FAILURES_BEFORE_NOTICE
    }
}

fn retry_limit_message(tool: &str) -> String {
    format!(
        "{tool} failed twice in a row. Do not try it again the same way. Use another tool, or tell the user what went wrong."
    )
}

fn invalid_request_message(tool: &str) -> String {
    format!(
        "{tool} works, but your last calls had invalid arguments, so they did not run. Read the last {tool} error, fix every argument it names and call {tool} again."
    )
}
