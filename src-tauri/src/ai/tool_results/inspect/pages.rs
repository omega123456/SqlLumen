use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use super::{
    ChatStore, Completeness, InspectError, InspectTarget, Inspection, ResultMetadata,
    ResultReference, StoredEntry, evidence_id, read_error, source_note,
};
use crate::ai::tool_results::{INSPECTION_LIMIT_BYTES, KIB, longest_utf8_prefix};

const CHUNK_BYTES: usize = 4 * KIB - 256;
const UTF8_MAX_BYTES: usize = 4;
const UTF8_CONTINUATION_MASK: u8 = 0b1100_0000;
const UTF8_CONTINUATION_BITS: u8 = 0b1000_0000;

pub fn chunk_count(retained_bytes: u64, chunk_bytes: usize) -> u64 {
    let chunk_size = u64::try_from(chunk_bytes.max(1)).unwrap_or(u64::MAX);
    retained_bytes.div_ceil(chunk_size)
}

pub fn metadata(
    store: &ChatStore,
    reference: &ResultReference,
) -> Result<ResultMetadata, InspectError> {
    let target = InspectTarget {
        store,
        reference,
        max_bytes: INSPECTION_LIMIT_BYTES,
    };
    let entry = target.open()?.entry;
    Ok(ResultMetadata {
        reference: entry.reference,
        source: entry.source,
        retained_bytes: entry.retained_bytes,
        observed_bytes: entry.observed_bytes,
        completeness: entry.completeness,
        truncated: entry.truncated,
        line_count: entry.line_count,
        chunk_bytes: CHUNK_BYTES,
        chunk_count: chunk_count(entry.retained_bytes, CHUNK_BYTES),
    })
}

pub(super) fn metadata_inspection(target: &InspectTarget<'_>) -> Result<Inspection, InspectError> {
    let mut found = metadata(target.store, target.reference)?;
    let mut text = serde_json::json!(found).to_string();
    if text.len() > target.limit() {
        found.source.label = None;
        text = serde_json::json!(found).to_string();
    }
    target.bounded(Inspection {
        reference: target.reference.clone(),
        text,
        result_count: 1,
        evidence: Vec::new(),
        completeness: found.completeness,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LineRange {
    pub start_line: u64,
    pub end_line: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ByteRange {
    pub start_byte: u64,
    pub end_byte: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ByteWindow {
    pub text: String,
    pub start_byte: u64,
    pub end_byte: u64,
}

pub fn read_byte_window(
    path: &Path,
    range: ByteRange,
    max_bytes: usize,
) -> Result<ByteWindow, InspectError> {
    let mut file = File::open(path).map_err(read_error)?;
    file.seek(SeekFrom::Start(range.start_byte))
        .map_err(read_error)?;
    let wanted = range.end_byte.saturating_sub(range.start_byte);
    let limit = max_bytes.min(INSPECTION_LIMIT_BYTES);
    let length = wanted.min(u64::try_from(limit).unwrap_or_default());
    let mut buffer = Vec::new();
    file.take(length)
        .read_to_end(&mut buffer)
        .map_err(read_error)?;
    let skipped = buffer
        .iter()
        .take(UTF8_MAX_BYTES)
        .take_while(|byte| **byte & UTF8_CONTINUATION_MASK == UTF8_CONTINUATION_BITS)
        .count();
    let start_byte = range.start_byte + u64::try_from(skipped).unwrap_or_default();
    let bytes = &buffer[skipped..];
    let valid_length = match std::str::from_utf8(bytes) {
        Ok(text) => text.len(),
        Err(error) => error.valid_up_to(),
    };
    let text = String::from_utf8_lossy(&bytes[..valid_length]).into_owned();
    Ok(ByteWindow {
        start_byte,
        end_byte: start_byte + u64::try_from(text.len()).unwrap_or_default(),
        text,
    })
}

struct Page<'a> {
    entry: &'a StoredEntry,
    title: String,
    start: usize,
    end: usize,
    body: &'a str,
}

#[derive(Clone, Copy)]
struct Bounds {
    lower: usize,
    upper: usize,
}

struct Attempt<'a> {
    prefix: &'a str,
    tried: usize,
    fits: bool,
}

impl Bounds {
    fn narrowed(self, attempt: &Attempt<'_>) -> Self {
        if attempt.fits {
            return Self {
                lower: attempt.tried,
                ..self
            };
        }
        let upper = attempt
            .prefix
            .floor_char_boundary(attempt.tried.saturating_sub(1));
        Self { upper, ..self }
    }

    fn midpoint(self) -> usize {
        (self.lower + self.upper).div_ceil(2)
    }
}

impl Page<'_> {
    fn render(&self, visible: &str) -> String {
        let end = self.start + visible.len();
        let mut header = format!(
            "{}bytes {}..{} of {}{}",
            self.title,
            self.start,
            end,
            self.entry.retained_bytes,
            source_note(self.entry)
        );
        if end < self.end {
            header.push_str(&format!(
                "; partial: result_read_bytes start_byte={end} end_byte={}",
                self.end
            ));
        }
        format!("{header}\n{}", serde_json::Value::from(visible))
    }

    fn longest_visible<'a>(&self, prefix: &'a str, limit: usize) -> &'a str {
        let mut bounds = Bounds {
            lower: 0,
            upper: prefix.len(),
        };
        let mut visible = prefix;
        while bounds.lower < bounds.upper {
            let attempt = Attempt {
                prefix,
                tried: visible.len(),
                fits: self.render(visible).len() <= limit,
            };
            bounds = bounds.narrowed(&attempt);
            visible = &prefix[..prefix.ceil_char_boundary(bounds.midpoint())];
        }
        visible
    }

    fn fit(&self, target: &InspectTarget<'_>) -> Result<Inspection, InspectError> {
        let prefix = longest_utf8_prefix(self.body, target.limit());
        let visible = self.longest_visible(prefix, target.limit());
        if visible.is_empty() {
            return Err(InspectError::BudgetTooSmall);
        }
        let text = self.render(visible);
        let completeness = match self.start + visible.len() < self.end {
            true => Completeness::Incomplete,
            false => self.entry.completeness,
        };
        target.bounded(Inspection {
            reference: self.entry.reference.clone(),
            text,
            result_count: visible.split_inclusive('\n').count(),
            evidence: vec![evidence_id(self.start, visible)],
            completeness,
        })
    }
}

pub fn read_lines(
    target: &InspectTarget<'_>,
    range: LineRange,
) -> Result<Inspection, InspectError> {
    let invalid_range = range.start_line == 0 || range.end_line < range.start_line;
    if invalid_range {
        return Err(InspectError::InvalidRange(
            "Line ranges start at 1 and the end must not be before the start.".to_string(),
        ));
    }
    let opened = target.open()?;
    let entry = &opened.entry;
    if range.start_line > entry.line_count {
        return Err(InspectError::InvalidRange(format!(
            "No lines were read; this result has {} lines.",
            entry.line_count
        )));
    }
    let source = std::fs::read_to_string(opened.path).map_err(read_error)?;
    let last_line = range.end_line.min(entry.line_count);
    let mut lines = source.split_inclusive('\n');
    let skipped_lines = usize::try_from(range.start_line - 1).unwrap_or_default();
    let requested_lines = usize::try_from(last_line - range.start_line + 1).unwrap_or_default();
    let start = lines
        .by_ref()
        .take(skipped_lines)
        .map(str::len)
        .sum::<usize>();
    let end = start + lines.take(requested_lines).map(str::len).sum::<usize>();
    Page {
        entry,
        title: format!(
            "Lines {}..={last_line} of {}; ",
            range.start_line, entry.line_count
        ),
        start,
        end,
        body: &source[start..end],
    }
    .fit(target)
}

pub fn read_bytes(
    target: &InspectTarget<'_>,
    range: ByteRange,
) -> Result<Inspection, InspectError> {
    if range.end_byte <= range.start_byte {
        return Err(InspectError::InvalidRange(
            "The end byte must be after the start byte.".to_string(),
        ));
    }
    let opened = target.open()?;
    let window = read_byte_window(&opened.path, range, INSPECTION_LIMIT_BYTES)?;
    if window.text.is_empty() {
        return Err(InspectError::InvalidRange(
            "Choose a range containing a complete character in the retained bytes.".to_string(),
        ));
    }
    let requested_end = range.end_byte.min(opened.entry.retained_bytes);
    let eligible_end = match requested_end - range.start_byte
        <= u64::try_from(INSPECTION_LIMIT_BYTES).unwrap_or_default()
    {
        true => window.end_byte,
        false => requested_end,
    };
    Page {
        entry: &opened.entry,
        title: String::new(),
        start: usize::try_from(window.start_byte).unwrap_or_default(),
        end: usize::try_from(eligible_end).unwrap_or_default(),
        body: &window.text,
    }
    .fit(target)
}

fn chunk_label(chunk: Option<u64>) -> String {
    chunk.map_or_else(|| "none".to_string(), |index| index.to_string())
}

pub fn read_chunk(target: &InspectTarget<'_>, chunk: u64) -> Result<Inspection, InspectError> {
    let opened = target.open()?;
    let entry = &opened.entry;
    let total_chunks = chunk_count(entry.retained_bytes, CHUNK_BYTES);
    if chunk >= total_chunks {
        return Err(InspectError::InvalidRange(format!(
            "Chunk {chunk} does not exist; this result has {total_chunks} chunks numbered from 0."
        )));
    }
    let source = std::fs::read_to_string(opened.path).map_err(read_error)?;
    let nominal_start = usize::try_from(chunk).unwrap_or_default() * CHUNK_BYTES;
    let start = source.floor_char_boundary(nominal_start);
    let end = source.floor_char_boundary(nominal_start + CHUNK_BYTES);
    let previous = chunk_label(chunk.checked_sub(1));
    let next = chunk_label((chunk + 1 < total_chunks).then_some(chunk + 1));
    Page {
        entry,
        title: format!("Chunk {chunk} of {total_chunks}; previous={previous}; next={next}; "),
        start,
        end,
        body: &source[start..end],
    }
    .fit(target)
}
