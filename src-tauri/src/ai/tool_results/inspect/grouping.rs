use std::collections::HashMap;

use serde_json::Value;

use super::query::{Condition, MatchCounts, PageItem, PageLines, PageTotals, QueryPage};
use super::{InspectError, InspectTarget, Inspection, StoredEntry};
use crate::ai::tool_results::preview::shortened_json;

pub const MAX_GROUPS: usize = 10_000;
pub const MAX_GROUP_KEY_BYTES: usize = 1024;
const SHORTENED_MARKER: &str = " (shortened)";
const GROUP_VALUE_TOO_LARGE_MESSAGE: &str = "Group values are too large; group by a smaller field.";

struct Group {
    value: Value,
    count: usize,
}

struct RankedGroup {
    key: String,
    group: Group,
}

fn group_line(value_text: &str, count: usize) -> String {
    format!("{{\"value\":{value_text},\"count\":{count}}}")
}

impl PageItem for RankedGroup {
    fn line(&self) -> String {
        group_line(&self.key, self.group.count)
    }

    fn shortened_line(&self, room: usize) -> String {
        let frame_bytes = group_line("", self.group.count).len() + SHORTENED_MARKER.len();
        let shortened = shortened_json(&self.group.value, room.saturating_sub(frame_bytes));
        format!(
            "{}{SHORTENED_MARKER}",
            group_line(&shortened, self.group.count)
        )
    }
}

fn most_records_first(left: &RankedGroup, right: &RankedGroup) -> std::cmp::Ordering {
    right
        .group
        .count
        .cmp(&left.group.count)
        .then_with(|| left.key.cmp(&right.key))
}

pub(super) struct GroupCounts<'a> {
    pointer: &'a str,
    page: &'a QueryPage,
    counts: MatchCounts,
    groups: HashMap<String, Group>,
    missing: usize,
}

impl<'a> GroupCounts<'a> {
    pub(super) fn new(pointer: &'a str, page: &'a QueryPage) -> Self {
        Self {
            pointer,
            page,
            counts: MatchCounts::default(),
            groups: HashMap::new(),
            missing: 0,
        }
    }

    pub(super) fn consider(
        &mut self,
        conditions: &[Condition],
        record: &Value,
    ) -> Result<(), InspectError> {
        let matches = self.counts.observe(conditions, record);
        if !matches {
            return Ok(());
        }
        let Some(key_value) = record.pointer(self.pointer) else {
            self.record_missing();
            return Ok(());
        };
        self.add(key_value)
    }

    pub(super) fn add(&mut self, key_value: &Value) -> Result<(), InspectError> {
        let key = key_value.to_string();
        if key.len() > MAX_GROUP_KEY_BYTES {
            return Err(InspectError::InvalidRange(
                GROUP_VALUE_TOO_LARGE_MESSAGE.to_string(),
            ));
        }
        if let Some(group) = self.groups.get_mut(&key) {
            group.count += 1;
            return Ok(());
        }
        if self.groups.len() >= MAX_GROUPS {
            return Err(InspectError::InvalidRange(format!(
                "More than {MAX_GROUPS} distinct values at {}. Narrow the records with where.",
                self.pointer
            )));
        }
        let group = Group {
            value: key_value.clone(),
            count: 1,
        };
        self.groups.insert(key, group);
        Ok(())
    }

    pub(super) fn record_missing(&mut self) {
        self.missing += 1;
    }

    fn counts_label(&self) -> String {
        let label = format!("{}; groups: {}", self.counts.label(), self.groups.len());
        if self.missing == 0 {
            return label;
        }
        format!("{label}; missing: {}", self.missing)
    }

    fn ranked(self) -> Vec<RankedGroup> {
        let mut ranked: Vec<RankedGroup> = self
            .groups
            .into_iter()
            .map(|(key, group)| RankedGroup { key, group })
            .collect();
        ranked.sort_by(most_records_first);
        ranked
    }

    pub(super) fn finish(self, target: &InspectTarget<'_>, entry: &StoredEntry) -> Inspection {
        let counts_label = self.counts_label();
        let total = self.groups.len();
        let mut output = PageLines::new(target, self.page);
        let skip = self.page.skip;
        let ranked = self.ranked();
        for (position, group) in ranked.iter().enumerate().skip(skip) {
            output.offer(position, group);
        }
        output.inspection(PageTotals {
            entry,
            counts_label,
            total,
        })
    }
}
