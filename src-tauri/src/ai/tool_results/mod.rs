pub mod inspect;
pub mod preview;
pub mod storage;

use std::sync::Arc;

use serde::{Deserialize, Serialize};

pub use preview::ResultFormat;
pub use storage::{
    ChatStore, CleanupReport, ResultRoot, StagedWrite, StorageError, StoredEntry,
    longest_utf8_prefix,
};

pub const KIB: usize = 1024;
pub const MIB: u64 = 1024 * 1024;
pub const INLINE_LIMIT_BYTES: usize = 8 * KIB;
pub const INSPECTION_LIMIT_BYTES: usize = 8 * KIB;
pub const PREVIEW_LIMIT_BYTES: usize = KIB;
pub const SHAPE_PARSE_LIMIT_BYTES: u64 = 4 * MIB;
pub const RESPONSE_LIMIT_BYTES: u64 = 16 * MIB;
pub const CHAT_LIMIT_BYTES: u64 = 64 * MIB;

const REFERENCE_PREFIX: &str = "res_";
const REFERENCE_TOKEN_LENGTH: usize = 32;
const STORAGE_UNAVAILABLE_MESSAGE: &str =
    "Private temporary storage is unavailable, so this large result was not kept.";

#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct ResultReference(String);

impl ResultReference {
    pub fn generate() -> Self {
        Self(format!(
            "{REFERENCE_PREFIX}{}",
            uuid::Uuid::new_v4().simple()
        ))
    }

    pub fn parse(text: &str) -> Option<Self> {
        let token = text.trim().strip_prefix(REFERENCE_PREFIX)?;
        let is_token = token.len() == REFERENCE_TOKEN_LENGTH
            && token.chars().all(|character| character.is_ascii_hexdigit());
        is_token.then(|| Self(text.trim().to_string()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultSource {
    pub tool: String,
    pub label: Option<String>,
}

impl ResultSource {
    pub fn tool(tool: &str) -> Self {
        Self {
            tool: tool.to_string(),
            label: None,
        }
    }

    pub fn describe(&self) -> String {
        match &self.label {
            Some(label) => format!("{} ({label})", self.tool),
            None => self.tool.clone(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Completeness {
    Complete,
    Incomplete,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RetainedForm {
    Inline,
    Stored,
    StorageFull,
    Unavailable,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedResult {
    pub source: ResultSource,
    pub form: RetainedForm,
    pub reference: Option<ResultReference>,
    pub inline_text: Option<String>,
    pub preview: String,
    pub observed_bytes: Option<u64>,
    pub retained_bytes: u64,
    pub completeness: Completeness,
    pub truncated: bool,
    pub message: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Retention {
    StoreWhenLarge,
    Inline,
}

pub struct StoreText<'a> {
    pub source: ResultSource,
    pub text: &'a str,
    pub completeness: Completeness,
    pub retention: Retention,
}

#[derive(Clone)]
pub struct ChatResults {
    store: Option<Arc<ChatStore>>,
}

impl ChatResults {
    pub fn new(store: Arc<ChatStore>) -> Self {
        Self { store: Some(store) }
    }

    pub fn unavailable() -> Self {
        Self { store: None }
    }

    pub fn store(&self) -> Option<&Arc<ChatStore>> {
        self.store.as_ref()
    }

    pub fn references(&self) -> Vec<ResultReference> {
        self.store
            .iter()
            .flat_map(|store| store.entries())
            .map(|entry| entry.reference)
            .collect()
    }

    pub fn store_text(&self, request: StoreText<'_>) -> RecordedResult {
        let fits_inline = request.text.len() <= INLINE_LIMIT_BYTES;
        let stays_inline = fits_inline || request.retention == Retention::Inline;
        if stays_inline {
            return inline_result(request);
        }
        let mut staged = self.begin(request.source);
        staged.append(request.text);
        staged.finish(request.completeness)
    }

    pub fn begin(&self, source: ResultSource) -> StagedWrite {
        match &self.store {
            Some(store) => StagedWrite::begin(Arc::clone(store), source),
            None => StagedWrite::unavailable(source, STORAGE_UNAVAILABLE_MESSAGE),
        }
    }

    pub fn close(&self) {
        if let Some(store) = &self.store {
            store.close();
        }
    }
}

fn inline_result(request: StoreText<'_>) -> RecordedResult {
    let byte_count = u64::try_from(request.text.len()).unwrap_or(u64::MAX);
    RecordedResult {
        source: request.source,
        form: RetainedForm::Inline,
        reference: None,
        inline_text: Some(request.text.to_string()),
        preview: longest_utf8_prefix(request.text, PREVIEW_LIMIT_BYTES).to_string(),
        observed_bytes: Some(byte_count),
        retained_bytes: byte_count,
        completeness: request.completeness,
        truncated: false,
        message: None,
    }
}
