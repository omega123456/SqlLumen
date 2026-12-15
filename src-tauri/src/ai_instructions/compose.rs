use sha2::{Digest, Sha256};

use super::types::{AssistantScope, ConnectionOwners, InstructionEntry, StoredInstructions};
use crate::ai::harness::instructions::{
    InstructionSet, InstructionsFingerprint, ScopeFingerprint, ScopeLabel,
};

const BLOCK_HEADING: &str = "INSTRUCTIONS FROM THE USER";
const BLOCK_ORDER_RULE: &str = "They apply in this order. When two conflict, follow the later one.";
const SECTION_SEPARATOR: &str = "\n\n";

fn section_heading(entry: &InstructionEntry) -> String {
    match entry.scope {
        AssistantScope::Global => "[Global]".to_string(),
        AssistantScope::Group => format!("[Group: {}]", entry.owner_label),
        AssistantScope::Connection => format!("[Connection: {}]", entry.owner_label),
    }
}

fn render_section(entry: &InstructionEntry) -> String {
    format!("{}\n{}", section_heading(entry), entry.content.trim())
}

pub fn compose_instructions_block(entries: &[InstructionEntry]) -> Option<String> {
    if entries.is_empty() {
        return None;
    }
    let preamble = format!("{BLOCK_HEADING}\n{BLOCK_ORDER_RULE}");
    let sections = entries.iter().map(render_section);
    let blocks: Vec<String> = std::iter::once(preamble).chain(sections).collect();
    Some(blocks.join(SECTION_SEPARATOR))
}

fn belongs_to(row: &StoredInstructions, owners: &ConnectionOwners) -> bool {
    let owner_id = row.group_id.as_deref().or(row.connection_id.as_deref());
    owners.owns(row.scope, owner_id)
}

pub fn effective_instructions(
    stored: &[StoredInstructions],
    owners: &ConnectionOwners,
) -> Vec<InstructionEntry> {
    let applicable: Vec<&StoredInstructions> = stored
        .iter()
        .filter(|row| belongs_to(row, owners))
        .collect();
    owners
        .applicable_scopes()
        .into_iter()
        .filter_map(|scope| {
            let row = applicable
                .iter()
                .find(|candidate| candidate.scope == scope)?;
            Some(InstructionEntry {
                scope,
                owner_label: owners.owner_label(scope).unwrap_or_default(),
                content: row.content.clone(),
            })
        })
        .collect()
}

fn content_digest(content: &str) -> String {
    hex::encode(Sha256::digest(content.as_bytes()))
}

fn fingerprint(entries: &[InstructionEntry], owners: &ConnectionOwners) -> InstructionsFingerprint {
    let scopes = owners
        .applicable_scopes()
        .into_iter()
        .map(|scope| {
            let entry = entries.iter().find(|candidate| candidate.scope == scope);
            ScopeFingerprint {
                label: ScopeLabel {
                    scope,
                    owner_label: owners.owner_label(scope).unwrap_or_default(),
                },
                digest: entry.map(|found| content_digest(&found.content)),
            }
        })
        .collect();
    InstructionsFingerprint { scopes }
}

pub fn instruction_set(entries: &[InstructionEntry], owners: &ConnectionOwners) -> InstructionSet {
    InstructionSet {
        composed: compose_instructions_block(entries),
        fingerprint: fingerprint(entries, owners),
    }
}
