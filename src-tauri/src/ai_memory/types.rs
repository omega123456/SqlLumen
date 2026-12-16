use serde::{Deserialize, Serialize};

pub use crate::assistant_scope::AssistantScope as MemoryScope;

pub const MEMORY_SUMMARY_MAX_CHARS: usize = 160;
pub const MEMORY_CONTENT_MAX_CHARS: usize = 4_000;
const AUTO_SUMMARY_MAX_CHARS: usize = 120;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MemoryType {
    #[default]
    Domain,
    Schema,
    Gotcha,
    Preference,
}

impl MemoryType {
    pub fn as_str(&self) -> &'static str {
        match self {
            MemoryType::Domain => "domain",
            MemoryType::Schema => "schema",
            MemoryType::Gotcha => "gotcha",
            MemoryType::Preference => "preference",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text.trim().to_ascii_lowercase().as_str() {
            "domain" => Some(MemoryType::Domain),
            "schema" => Some(MemoryType::Schema),
            "gotcha" => Some(MemoryType::Gotcha),
            "preference" => Some(MemoryType::Preference),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MemorySource {
    #[default]
    Manual,
    Assistant,
}

impl MemorySource {
    pub fn as_str(&self) -> &'static str {
        match self {
            MemorySource::Manual => "manual",
            MemorySource::Assistant => "assistant",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text.trim().to_ascii_lowercase().as_str() {
            "manual" => Some(MemorySource::Manual),
            "assistant" => Some(MemorySource::Assistant),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MemoryOwner<'a> {
    pub scope: MemoryScope,
    pub owner_id: Option<&'a str>,
}

impl<'a> MemoryOwner<'a> {
    pub fn global() -> Self {
        Self {
            scope: MemoryScope::Global,
            owner_id: None,
        }
    }

    pub fn group(group_id: &'a str) -> Self {
        Self {
            scope: MemoryScope::Group,
            owner_id: Some(group_id),
        }
    }

    pub fn connection(connection_id: &'a str) -> Self {
        Self {
            scope: MemoryScope::Connection,
            owner_id: Some(connection_id),
        }
    }

    pub fn group_id(&self) -> Option<&'a str> {
        match self.scope {
            MemoryScope::Group => self.owner_id,
            MemoryScope::Connection | MemoryScope::Global => None,
        }
    }

    pub fn connection_id(&self) -> Option<&'a str> {
        match self.scope {
            MemoryScope::Connection => self.owner_id,
            MemoryScope::Group | MemoryScope::Global => None,
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        match self.scope {
            MemoryScope::Global => Ok(()),
            MemoryScope::Group => self
                .owner_id
                .filter(|id| !id.trim().is_empty())
                .map(drop)
                .ok_or_else(|| "group scope requires a group id".to_string()),
            MemoryScope::Connection => self
                .owner_id
                .filter(|id| !id.trim().is_empty())
                .map(drop)
                .ok_or_else(|| "connection scope requires a connection id".to_string()),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct MemoryWrite<'a> {
    pub owner: MemoryOwner<'a>,
    pub memory_type: MemoryType,
    pub summary: &'a str,
    pub content: &'a str,
    pub source: MemorySource,
}

#[derive(Debug, Clone, Copy)]
pub struct MemoryUpdate<'a> {
    pub id: i64,
    pub owner: Option<MemoryOwner<'a>>,
    pub memory_type: Option<MemoryType>,
    pub summary: Option<&'a str>,
    pub content: Option<&'a str>,
}

#[derive(Debug, Clone, Copy)]
pub struct MemoryVector<'a> {
    pub memory_id: i64,
    pub embedding: &'a [f32],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMemory {
    pub id: i64,
    pub scope: MemoryScope,
    pub connection_id: Option<String>,
    pub group_id: Option<String>,
    pub memory_type: MemoryType,
    pub summary: String,
    pub content: String,
    pub source: MemorySource,
    pub created_at: i64,
    pub updated_at: i64,
}

impl AiMemory {
    pub fn owner_id(&self) -> Option<&str> {
        match self.scope {
            MemoryScope::Connection => self.connection_id.as_deref(),
            MemoryScope::Group => self.group_id.as_deref(),
            MemoryScope::Global => None,
        }
    }

    pub fn owner(&self) -> MemoryOwner<'_> {
        MemoryOwner {
            scope: self.scope,
            owner_id: self.owner_id(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryReembedProgress {
    pub owner_key: String,
    pub phase: String,
    pub done: usize,
    pub total: usize,
    pub error: Option<String>,
}

pub fn derive_summary(content: &str) -> String {
    let first_line = content
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or_default();
    let collapsed = first_line.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(AUTO_SUMMARY_MAX_CHARS).collect()
}

pub fn normalize_summary(summary: &str) -> Result<String, String> {
    let collapsed = summary.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return Err("Memory summary cannot be empty".to_string());
    }
    if collapsed.chars().count() > MEMORY_SUMMARY_MAX_CHARS {
        return Err(format!(
            "Memory summary must be at most {MEMORY_SUMMARY_MAX_CHARS} characters"
        ));
    }
    Ok(collapsed)
}

pub fn normalize_content(content: &str) -> Result<String, String> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err("Memory content cannot be empty".to_string());
    }
    if trimmed.chars().count() > MEMORY_CONTENT_MAX_CHARS {
        return Err(format!(
            "Memory content must be at most {MEMORY_CONTENT_MAX_CHARS} characters"
        ));
    }
    Ok(trimmed.to_string())
}

pub fn resolve_summary(summary: Option<&str>, content: &str) -> Result<String, String> {
    let explicit = summary.map(str::trim).filter(|text| !text.is_empty());
    match explicit {
        Some(text) => normalize_summary(text),
        None => normalize_summary(&derive_summary(content)),
    }
}

pub fn embedding_text(summary: &str, content: &str) -> String {
    let summary_trimmed = summary.trim();
    let content_trimmed = content.trim();
    if summary_trimmed.is_empty() || summary_trimmed == content_trimmed {
        return content_trimmed.to_string();
    }
    format!("{summary_trimmed}\n{content_trimmed}")
}
