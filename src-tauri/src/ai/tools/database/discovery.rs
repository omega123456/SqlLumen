use super::continuation::{self, Position};
use crate::ai::tool_results::{Completeness, INLINE_LIMIT_BYTES, KIB};
use crate::ai::tools::contracts::{ToolInvocation, ToolOutcome, ToolPayload, ToolStatus, ToolText};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub(super) const PAGE_SIZE: usize = 20;
const PRIORITY_COUNT: usize = 10;
const TARGET_BYTES: usize = 6 * KIB;
const BUDGET_ERROR: &str = "Not enough space for a complete identifier. Narrow the search.";

#[derive(Serialize, Deserialize, Clone)]
#[serde(untagged)]
pub(super) enum Record {
    Candidate {
        table: String,
        reason: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        columns: Vec<Hint>,
    },
    Field {
        table: String,
        column: String,
        #[serde(rename = "type")]
        kind: String,
        nullable: bool,
        key: String,
        generated: bool,
        selectable: bool,
    },
    Relationship {
        table: String,
        column: String,
        references: String,
    },
}

#[derive(Serialize, Deserialize, Clone)]
pub(super) struct Hint {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub key: String,
}

impl Record {
    fn evidence(&self) -> String {
        match self {
            Self::Candidate { table, .. } => table.clone(),
            Self::Field { table, column, .. } => format!("{table}.{column}"),
            Self::Relationship {
                table,
                column,
                references,
            } => format!("{table}.{column} -> {references}"),
        }
    }
}

#[derive(Serialize)]
struct Response<'a> {
    returned: usize,
    complete: bool,
    results: &'a [Record],
    #[serde(skip_serializing_if = "Option::is_none")]
    next: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    limit: Option<&'static str>,
}

pub(super) struct Discovery {
    pub records: Vec<Record>,
    pub exhaustive: bool,
}

impl Discovery {
    pub fn first_page(self, call: &ToolInvocation) -> ToolOutcome {
        let start = Position::new();
        let page = Page {
            discovery: &self,
            call,
            start: &start,
        };
        if let Some(outcome) = page.complete_page() {
            return outcome;
        }
        let position = continuation::save(call, &self);
        Page {
            start: &position,
            ..page
        }
        .render()
    }
}

pub(super) fn resume(call: &ToolInvocation, cursor: &str) -> ToolOutcome {
    let Some(position) = Position::parse(call, cursor) else {
        return unavailable();
    };
    let Some(discovery) = continuation::load(call, &position) else {
        return unavailable();
    };
    Page {
        discovery: &discovery,
        call,
        start: &position,
    }
    .render()
}

fn unavailable() -> ToolOutcome {
    ToolOutcome::ended(
        ToolStatus::Unavailable,
        "This page is unavailable or stale. Narrow the search instead.",
    )
}

struct Page<'a> {
    discovery: &'a Discovery,
    call: &'a ToolInvocation,
    start: &'a Position,
}

impl Page<'_> {
    fn limit(&self) -> usize {
        self.call.budget.max_result_bytes.min(INLINE_LIMIT_BYTES)
    }

    fn complete_page(&self) -> Option<ToolOutcome> {
        let records = &self.discovery.records;
        if records.len() > PAGE_SIZE {
            return None;
        }
        self.fit(records)
    }

    fn encode(&self, records: &[Record]) -> String {
        let more = records.len() < self.discovery.records.len();
        let complete = !more && self.discovery.exhaustive;
        let limited = !more && !complete;
        let response = Response {
            returned: records.len(),
            complete,
            results: records,
            next: more.then(|| self.next(records)),
            limit: limited.then_some("Not exhaustive. Narrow the search for other matches."),
        };
        serde_json::to_string(&response).expect("serializable discovery page")
    }

    fn next(&self, records: &[Record]) -> Value {
        match self.start.cursor(self.call, records.len()) {
            Some(cursor) => json!({"tool":self.call.tool,"arguments":{"cursor":cursor}}),
            None => json!("Page storage unavailable. Narrow the search."),
        }
    }

    fn render(&self) -> ToolOutcome {
        let records = &self.discovery.records;
        let maximum = records.len().min(PAGE_SIZE);
        (1..=maximum)
            .rev()
            .find_map(|count| self.fit(&records[..count]))
            .unwrap_or_else(|| ToolOutcome::ended(ToolStatus::Failed, BUDGET_ERROR))
    }

    fn fit(&self, records: &[Record]) -> Option<ToolOutcome> {
        let mut displayed = records.to_vec();
        let mut text = self.encode(&displayed);
        if text.len() <= self.limit().min(TARGET_BYTES) {
            return Some(self.outcome(text, &displayed));
        }
        if records.len() > PRIORITY_COUNT {
            return None;
        }
        while text.len() > self.limit() {
            displayed.iter_mut().rev().find_map(|record| match record {
                Record::Candidate { columns, .. } => columns.pop(),
                _ => None,
            })?;
            text = self.encode(&displayed);
        }
        Some(self.outcome(text, &displayed))
    }

    fn outcome(&self, text: String, records: &[Record]) -> ToolOutcome {
        let completeness = match records.len() < self.discovery.records.len() {
            true => Completeness::Incomplete,
            false if self.discovery.exhaustive => Completeness::Complete,
            false => Completeness::Unknown,
        };
        let evidence = records.iter().map(Record::evidence).collect();
        ToolOutcome::completed(ToolPayload::Text(ToolText { text, completeness }))
            .counted(records.len())
            .evidenced(evidence)
    }
}
