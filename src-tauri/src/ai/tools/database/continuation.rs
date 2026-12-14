use super::discovery::{Discovery, PAGE_SIZE, Record};
use crate::ai::tool_results::{Completeness, ResultReference, ResultSource, storage::EntryAccess};
use crate::ai::tools::contracts::ToolInvocation;
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader};
use std::sync::LazyLock;
use uuid::Uuid;

static CURSOR_KEY: LazyLock<Uuid> = LazyLock::new(Uuid::new_v4);

pub(super) struct Position {
    reference: Option<ResultReference>,
    index: usize,
}

impl Position {
    pub fn new() -> Self {
        Self {
            reference: None,
            index: 0,
        }
    }

    pub fn parse(call: &ToolInvocation, cursor: &str) -> Option<Self> {
        let mut parts = cursor.split('.');
        let reference = ResultReference::parse(parts.next()?)?;
        let index = parts.next()?.parse().ok()?;
        let position = Self {
            reference: Some(reference),
            index,
        };
        let valid = position.cursor(call, 0)? == cursor;
        valid.then_some(position)
    }

    pub fn cursor(&self, call: &ToolInvocation, displayed: usize) -> Option<String> {
        let reference = self.reference.as_ref()?.as_str();
        let generation = call.identity.pool_generation?;
        let index = self.index.checked_add(displayed)?;
        let binding = serde_json::json!([
            call.identity.session,
            call.identity.chat,
            call.tool,
            generation,
            reference,
            index
        ]);
        let mut digest = Sha256::new();
        digest.update(binding.to_string());
        digest.update(CURSOR_KEY.as_bytes());
        let signature = hex::encode(digest.finalize());
        Some(format!("{reference}.{index}.{signature}"))
    }
}

pub(super) fn save(call: &ToolInvocation, discovery: &Discovery) -> Position {
    let mut writer = call.results.begin(ResultSource::tool(&call.tool));
    for record in &discovery.records {
        let line = serde_json::to_string(record).expect("serializable discovery record");
        writer.append(&line);
        writer.append("\n");
    }
    let completeness = match discovery.exhaustive {
        true => Completeness::Complete,
        false => Completeness::Unknown,
    };
    let result = writer.finish(completeness);
    if result.truncated {
        return Position::new();
    }
    Position {
        reference: result.reference,
        index: 0,
    }
}

pub(super) fn load(call: &ToolInvocation, position: &Position) -> Option<Discovery> {
    let store = call.results.store()?;
    let access = store.access(position.reference.as_ref()?);
    let EntryAccess::Ready { entry, path } = access else {
        return None;
    };
    let file = std::fs::File::open(path).ok()?;
    let valid = entry.source.tool == call.tool
        && !entry.truncated
        && file.metadata().ok()?.len() == entry.retained_bytes;
    if !valid {
        return None;
    }
    let mut records = Vec::new();
    let lines = BufReader::new(file)
        .lines()
        .skip(position.index)
        .take(PAGE_SIZE + 1);
    for line in lines {
        let record: Record = serde_json::from_str(&line.ok()?).ok()?;
        records.push(record);
    }
    if records.is_empty() {
        return None;
    }
    Some(Discovery {
        records,
        exhaustive: entry.completeness == Completeness::Complete,
    })
}
