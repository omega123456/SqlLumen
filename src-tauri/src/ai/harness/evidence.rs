use super::transcript::{ReadOutcome, ReadSummary};
use crate::ai::tool_results::Completeness;
use crate::ai::tools::contracts::{ToolKind, ToolStatus};

const QUOTED_SEPARATOR: &str = "`.`";
const PLAIN_SEPARATOR: &str = ".";
const IDENTIFIER_QUOTE: char = '`';
const ESCAPED_QUOTE: &str = "``";
const PLAIN_QUOTE: &str = "`";
const LISTED_TABLE_LIMIT: usize = 5;
const NONE_LABEL: &str = "none";
const LIST_SEPARATOR: &str = ", ";
const STALL_PREFIX: &str = "The last rounds added no new evidence.";
const REFUSED_READ_STEP: &str = "The user stopped a read. Do not request it again. Answer with the evidence so far, or ask the user one specific question.";
const CORRECT_READ_STEP: &str = "The last read did not run. Read its error. If it names an argument or column you can fix, send a corrected read_data call. If not, do not repeat it: answer from the evidence so far and say what failed.";
const ANSWER_STEP: &str =
    "A read completed. Answer from it, naming the table, date range and time zone.";
const READ_STEP_UNAVAILABLE: &str =
    "Data reads are off, so explain what prevents a measured answer and give SQL the user can run.";
const BROADEN_STEP: &str = "Search with a different name part, use search_schema_semantic if it is offered, or ask the user one specific question.";
const NO_READ_WARNING: &str =
    "No database read succeeded, so do not state any count or value as measured.";

pub struct LedgerEntry<'a> {
    pub kind: Option<ToolKind>,
    pub status: ToolStatus,
    pub target: Option<&'a str>,
    pub evidence: &'a [String],
    pub completeness: Completeness,
}

#[derive(Default)]
pub struct EvidenceLedger {
    candidates: Vec<String>,
    inspected: Vec<String>,
    reads: ReadSummary,
    read_stopped_by_user: bool,
    last_read_needs_correction: bool,
    incomplete_results: usize,
}

impl EvidenceLedger {
    pub fn record(&mut self, entry: &LedgerEntry<'_>) -> Option<ReadOutcome> {
        let completed = entry.status == ToolStatus::Completed;
        let incomplete = completed && entry.completeness != Completeness::Complete;
        if incomplete {
            self.incomplete_results += 1;
        }
        match entry.kind {
            Some(ToolKind::SchemaSearch) if completed => self.add_candidates(entry.evidence),
            Some(ToolKind::SchemaMetadata) if completed => self.add_inspected(entry.target),
            Some(ToolKind::DatabaseRead) => return Some(self.add_read(entry)),
            _ => {}
        }
        None
    }

    fn add_candidates(&mut self, evidence: &[String]) {
        for table in evidence {
            add_unique(&mut self.candidates, table);
        }
    }

    fn add_inspected(&mut self, target: Option<&str>) {
        if let Some(quoted) = target {
            add_unique(&mut self.inspected, &unquoted_table(quoted));
        }
    }

    fn add_read(&mut self, entry: &LedgerEntry<'_>) -> ReadOutcome {
        let outcome = read_outcome(entry);
        self.reads.record(outcome);
        self.last_read_needs_correction =
            matches!(entry.status, ToolStatus::Failed | ToolStatus::Denied);
        if matches!(entry.status, ToolStatus::Rejected | ToolStatus::Cancelled) {
            self.read_stopped_by_user = true;
        }
        outcome
    }

    pub fn correction(&self, reads_offered: bool) -> String {
        format!("{STALL_PREFIX} {}", self.next_step(reads_offered))
    }

    fn next_step(&self, reads_offered: bool) -> String {
        if self.read_stopped_by_user {
            return REFUSED_READ_STEP.to_string();
        }
        if self.last_read_needs_correction && reads_offered {
            return CORRECT_READ_STEP.to_string();
        }
        if self.reads.successful > 0 {
            return ANSWER_STEP.to_string();
        }
        let uninspected = self
            .candidates
            .iter()
            .find(|table| !self.inspected.contains(table));
        if let Some(table) = uninspected {
            return format!("Next, call inspect_table for {table}.");
        }
        let needs_read = !self.inspected.is_empty();
        if needs_read && !reads_offered {
            return READ_STEP_UNAVAILABLE.to_string();
        }
        if let Some(table) = self.inspected.last().filter(|_| needs_read) {
            return format!("Next, call read_data on {table} using the inspected column names.");
        }
        BROADEN_STEP.to_string()
    }

    pub fn summary(&self) -> String {
        let reads = format!(
            "Database reads: {} successful, {} limited, {} unsuccessful.",
            self.reads.successful, self.reads.limited, self.reads.unsuccessful
        );
        let mut lines = vec![
            format!("Candidate tables: {}.", listed(&self.candidates)),
            format!("Inspected tables: {}.", listed(&self.inspected)),
            reads,
            format!("Incomplete results: {}.", self.incomplete_results),
        ];
        if self.reads.successful == 0 {
            lines.push(NO_READ_WARNING.to_string());
        }
        lines.join("\n")
    }
}

fn read_outcome(entry: &LedgerEntry<'_>) -> ReadOutcome {
    if entry.status != ToolStatus::Completed {
        return ReadOutcome::Unsuccessful;
    }
    if entry.completeness != Completeness::Complete {
        return ReadOutcome::Limited;
    }
    ReadOutcome::Successful
}

fn unquoted_table(quoted: &str) -> String {
    quoted
        .replace(QUOTED_SEPARATOR, PLAIN_SEPARATOR)
        .trim_matches(IDENTIFIER_QUOTE)
        .replace(ESCAPED_QUOTE, PLAIN_QUOTE)
}

fn add_unique(list: &mut Vec<String>, value: &str) {
    let is_new = !list.iter().any(|existing| existing == value);
    if is_new {
        list.push(value.to_string());
    }
}

fn listed(tables: &[String]) -> String {
    if tables.is_empty() {
        return NONE_LABEL.to_string();
    }
    let shown: Vec<&str> = tables
        .iter()
        .take(LISTED_TABLE_LIMIT)
        .map(String::as_str)
        .collect();
    let hidden = tables.len() - shown.len();
    let names = shown.join(LIST_SEPARATOR);
    if hidden == 0 {
        return names;
    }
    format!("{names} and {hidden} more")
}
