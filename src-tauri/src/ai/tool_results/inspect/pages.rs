use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::{
    ChatStore, Completeness, InspectError, InspectTarget, Inspection, ResultMetadata,
    ResultReference, StoredEntry, evidence_id, read_error, source_note,
};
use crate::ai::tool_results::{INSPECTION_LIMIT_BYTES, KIB, longest_utf8_prefix};

const CHUNK_BYTES: usize = 4 * KIB - 256;
const UTF8_MAX_BYTES: usize = 4;
const UTF8_CONTINUATION_MASK: u8 = 0b1100_0000;
const UTF8_CONTINUATION_BITS: u8 = 0b1000_0000;
pub const MAX_RANGES: usize = 8;
const PAGE_SEPARATOR: &str = "\n";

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
        format: entry.format,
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

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LineRange {
    pub start_line: u64,
    pub end_line: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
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

struct FittedPage {
    text: String,
    evidence: String,
    result_count: usize,
    complete: bool,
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
                "; partial: continue with result_read_bytes start_byte={end} end_byte={}",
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

    fn fit(&self, limit: usize) -> Option<FittedPage> {
        let prefix = longest_utf8_prefix(self.body, limit);
        let visible = self.longest_visible(prefix, limit);
        if visible.is_empty() {
            return None;
        }
        Some(FittedPage {
            text: self.render(visible),
            evidence: evidence_id(self.start, visible),
            result_count: visible.split_inclusive('\n').count(),
            complete: self.start + visible.len() >= self.end,
        })
    }
}

struct RangedPage<'a> {
    page: Page<'a>,
    label: String,
}

struct PageBatch<'a> {
    entry: &'a StoredEntry,
    texts: Vec<String>,
    evidence: Vec<String>,
    result_count: usize,
    partial: bool,
}

impl<'a> PageBatch<'a> {
    fn new(entry: &'a StoredEntry) -> Self {
        Self {
            entry,
            texts: Vec::new(),
            evidence: Vec::new(),
            result_count: 0,
            partial: false,
        }
    }

    fn used_bytes(&self) -> usize {
        self.texts
            .iter()
            .map(|text| text.len() + PAGE_SEPARATOR.len())
            .sum()
    }

    fn add(&mut self, fitted: FittedPage) {
        self.texts.push(fitted.text);
        self.evidence.push(fitted.evidence);
        self.result_count += fitted.result_count;
        self.partial |= !fitted.complete;
    }

    fn finish(
        self,
        target: &InspectTarget<'_>,
        unshown: &[RangedPage<'_>],
    ) -> Result<Inspection, InspectError> {
        if self.texts.is_empty() {
            return Err(InspectError::BudgetTooSmall);
        }
        let mut text = self.texts.join(PAGE_SEPARATOR);
        text.push_str(&unshown_note(unshown));
        let complete = !self.partial && unshown.is_empty();
        let completeness = match complete {
            true => self.entry.completeness,
            false => Completeness::Incomplete,
        };
        target.bounded(Inspection {
            reference: self.entry.reference.clone(),
            text,
            result_count: self.result_count,
            evidence: self.evidence,
            completeness,
        })
    }
}

fn unshown_note(unshown: &[RangedPage<'_>]) -> String {
    if unshown.is_empty() {
        return String::new();
    }
    let labels: Vec<&str> = unshown.iter().map(|ranged| ranged.label.as_str()).collect();
    format!(
        "\nNot shown for lack of room: {}. Request them in another call.",
        labels.join("; ")
    )
}

fn fit_batch(
    target: &InspectTarget<'_>,
    entry: &StoredEntry,
    pages: &[RangedPage<'_>],
) -> Result<Inspection, InspectError> {
    let mut batch = PageBatch::new(entry);
    for (index, ranged) in pages.iter().enumerate() {
        let possibly_unshown = &pages[index.max(1)..];
        let reserved = batch.used_bytes() + unshown_note(possibly_unshown).len();
        let available = target.limit().saturating_sub(reserved);
        let Some(fitted) = ranged.page.fit(available) else {
            return batch.finish(target, &pages[index..]);
        };
        let complete = fitted.complete;
        batch.add(fitted);
        if !complete {
            return batch.finish(target, &pages[index + 1..]);
        }
    }
    batch.finish(target, &[])
}

fn validate_range_count(count: usize) -> Result<(), InspectError> {
    let allowed = (1..=MAX_RANGES).contains(&count);
    if allowed {
        return Ok(());
    }
    Err(InspectError::InvalidRange(format!(
        "Give 1 to {MAX_RANGES} ranges."
    )))
}

fn validate_line_range(range: &LineRange, line_count: u64) -> Result<(), InspectError> {
    let reversed = range.start_line == 0 || range.end_line < range.start_line;
    if reversed {
        return Err(InspectError::InvalidRange(
            "Line ranges start at 1 and the end must not be before the start.".to_string(),
        ));
    }
    if range.start_line > line_count {
        return Err(InspectError::InvalidRange(format!(
            "No lines were read; this result has {line_count} lines."
        )));
    }
    Ok(())
}

fn line_page<'a>(entry: &'a StoredEntry, source: &'a str, range: LineRange) -> RangedPage<'a> {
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
    RangedPage {
        page: Page {
            entry,
            title: format!(
                "Lines {}..={last_line} of {}; ",
                range.start_line, entry.line_count
            ),
            start,
            end,
            body: &source[start..end],
        },
        label: format!("lines {}..={}", range.start_line, range.end_line),
    }
}

pub fn read_lines(
    target: &InspectTarget<'_>,
    ranges: &[LineRange],
) -> Result<Inspection, InspectError> {
    validate_range_count(ranges.len())?;
    let opened = target.open()?;
    let entry = &opened.entry;
    ranges
        .iter()
        .try_for_each(|range| validate_line_range(range, entry.line_count))?;
    let source = std::fs::read_to_string(opened.path).map_err(read_error)?;
    let pages: Vec<RangedPage<'_>> = ranges
        .iter()
        .map(|range| line_page(entry, &source, *range))
        .collect();
    fit_batch(target, entry, &pages)
}

fn validate_byte_range(range: &ByteRange) -> Result<(), InspectError> {
    if range.end_byte <= range.start_byte {
        return Err(InspectError::InvalidRange(
            "The end byte must be after the start byte.".to_string(),
        ));
    }
    Ok(())
}

fn read_window(path: &Path, range: ByteRange) -> Result<ByteWindow, InspectError> {
    let window = read_byte_window(path, range, INSPECTION_LIMIT_BYTES)?;
    if window.text.is_empty() {
        return Err(InspectError::InvalidRange(
            "Choose a range containing a complete character in the retained bytes.".to_string(),
        ));
    }
    Ok(window)
}

fn byte_page<'a>(
    entry: &'a StoredEntry,
    range: ByteRange,
    window: &'a ByteWindow,
) -> RangedPage<'a> {
    let requested_end = range.end_byte.min(entry.retained_bytes);
    let window_holds_request = requested_end - range.start_byte
        <= u64::try_from(INSPECTION_LIMIT_BYTES).unwrap_or_default();
    let eligible_end = match window_holds_request {
        true => window.end_byte,
        false => requested_end,
    };
    RangedPage {
        page: Page {
            entry,
            title: String::new(),
            start: usize::try_from(window.start_byte).unwrap_or_default(),
            end: usize::try_from(eligible_end).unwrap_or_default(),
            body: &window.text,
        },
        label: format!("bytes {}..{}", range.start_byte, range.end_byte),
    }
}

pub fn read_bytes(
    target: &InspectTarget<'_>,
    ranges: &[ByteRange],
) -> Result<Inspection, InspectError> {
    validate_range_count(ranges.len())?;
    ranges.iter().try_for_each(validate_byte_range)?;
    let opened = target.open()?;
    let windows = ranges
        .iter()
        .map(|range| read_window(&opened.path, *range))
        .collect::<Result<Vec<ByteWindow>, InspectError>>()?;
    let pages: Vec<RangedPage<'_>> = ranges
        .iter()
        .zip(&windows)
        .map(|(range, window)| byte_page(&opened.entry, *range, window))
        .collect();
    fit_batch(target, &opened.entry, &pages)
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
    let chunk_page = RangedPage {
        page: Page {
            entry,
            title: format!("Chunk {chunk} of {total_chunks}; previous={previous}; next={next}; "),
            start,
            end,
            body: &source[start..end],
        },
        label: format!("chunk {chunk}"),
    };
    fit_batch(target, entry, &[chunk_page])
}
