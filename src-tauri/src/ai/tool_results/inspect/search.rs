use std::ops::Range;

use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

use super::{
    Completeness, InspectError, InspectTarget, Inspection, MAX_CONTEXT_LINES, MAX_MATCHES,
    MAX_QUERY_CHARS, StoredEntry, evidence_id, read_error, source_note,
};
use crate::ai::tool_results::KIB;

const CONTEXT_BYTES_PER_SIDE: usize = 256;
pub const MAX_ALL_TERMS: usize = 4;
const REGEX_SIZE_LIMIT_BYTES: usize = 1024 * KIB;
const REGEX_DFA_SIZE_LIMIT_BYTES: usize = 2048 * KIB;
const EMPTY_MATCH_MESSAGE: &str = "The pattern must not match empty text.";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SearchMode {
    #[default]
    Literal,
    Regex,
}

pub struct SearchQuery<'a> {
    pub query: &'a str,
    pub mode: SearchMode,
    pub max_matches: usize,
    pub context_lines: usize,
    pub all_terms: &'a [String],
    pub count_only: bool,
}

pub(super) fn validate_query(query: &str) -> Result<(), String> {
    let invalid = query.trim().is_empty() || query.chars().count() > MAX_QUERY_CHARS;
    if invalid {
        return Err(format!(
            "The query must contain 1 to {MAX_QUERY_CHARS} characters."
        ));
    }
    Ok(())
}

pub(super) fn validate_terms(terms: &[String]) -> Result<(), String> {
    let too_many = terms.len() > MAX_ALL_TERMS;
    if too_many {
        return Err(format!("Give at most {MAX_ALL_TERMS} all_terms."));
    }
    terms.iter().try_for_each(|term| validate_query(term))
}

pub(super) fn build_matcher(query: &str, mode: SearchMode) -> Result<Regex, String> {
    let pattern = match mode {
        SearchMode::Literal => regex::escape(query),
        SearchMode::Regex => query.to_string(),
    };
    let matcher = RegexBuilder::new(&pattern)
        .case_insensitive(true)
        .multi_line(true)
        .size_limit(REGEX_SIZE_LIMIT_BYTES)
        .dfa_size_limit(REGEX_DFA_SIZE_LIMIT_BYTES)
        .build()
        .map_err(|error| format!("The pattern is invalid or too large: {error}"))?;
    if matcher.is_match("") {
        return Err(EMPTY_MATCH_MESSAGE.to_string());
    }
    Ok(matcher)
}

fn enclosing_line(source: &str, hit: &Range<usize>) -> String {
    let start = source[..hit.start].rfind('\n').map_or(0, |index| index + 1);
    let end = source[hit.end..]
        .find('\n')
        .map_or(source.len(), |index| hit.end + index);
    source[start..end].to_lowercase()
}

struct LineTerms {
    terms: Vec<String>,
}

impl LineTerms {
    fn new(terms: &[String]) -> Self {
        Self {
            terms: terms.iter().map(|term| term.to_lowercase()).collect(),
        }
    }

    fn accepts(&self, source: &str, hit: &Range<usize>) -> bool {
        if self.terms.is_empty() {
            return true;
        }
        let line = enclosing_line(source, hit);
        self.terms.iter().all(|term| line.contains(term.as_str()))
    }
}

struct Hits {
    total: usize,
    page: Vec<Range<usize>>,
}

impl Hits {
    fn collect(
        source: &str,
        query: &SearchQuery<'_>,
        start_byte: usize,
    ) -> Result<Self, InspectError> {
        let needle = query.query.trim();
        validate_query(needle).map_err(InspectError::InvalidRange)?;
        let matcher = build_matcher(needle, query.mode).map_err(InspectError::InvalidRange)?;
        let line_terms = LineTerms::new(query.all_terms);
        let page_limit = query.max_matches.clamp(1, MAX_MATCHES);
        let mut page = Vec::new();
        let mut total = 0;
        let accepted_hits = matcher
            .find_iter(source)
            .filter(|hit| line_terms.accepts(source, &hit.range()));
        for hit in accepted_hits {
            total += 1;
            let retain = hit.start() >= start_byte && page.len() <= page_limit;
            page.extend(retain.then(|| hit.range()));
        }
        Ok(Self { total, page })
    }

    fn header(&self, entry: &StoredEntry, shown: usize) -> String {
        let mut header = format!(
            "Matches: {}; shown: {shown}{}",
            self.total,
            source_note(entry)
        );
        if let Some(next) = self.page.get(shown) {
            header.push_str(&format!("; omitted: next start_byte={}", next.start));
        }
        header
    }
}

struct Excerpt<'a> {
    source: &'a str,
    hit: &'a Range<usize>,
    line: usize,
}

impl Excerpt<'_> {
    fn render(&self, context: usize, radius: usize) -> String {
        let left = self
            .source
            .ceil_char_boundary(self.hit.start.saturating_sub(radius));
        let right = self.source.floor_char_boundary(self.hit.end + radius);
        let before = &self.source[left..self.hit.start];
        let after = &self.source[self.hit.end..right];
        let start = before
            .rmatch_indices('\n')
            .nth(context)
            .map_or(left, |(index, _)| left + index + 1);
        let end = after
            .match_indices('\n')
            .nth(context)
            .map_or(right, |(index, _)| self.hit.end + index);
        let text = serde_json::Value::from(&self.source[start..end]);
        format!(
            "\nLine {}; bytes {}..{}: {text}",
            self.line, self.hit.start, self.hit.end
        )
    }

    fn fit(&self, context: usize, available: usize) -> Option<String> {
        shrinking_radii()
            .map(|radius| self.render(context, radius))
            .find(|rendered| rendered.len() <= available)
    }
}

fn shrinking_radii() -> impl Iterator<Item = usize> {
    std::iter::successors(Some(CONTEXT_BYTES_PER_SIDE), |radius| {
        (*radius > 0).then_some(radius / 2)
    })
}

pub fn search(
    target: &InspectTarget<'_>,
    query: &SearchQuery<'_>,
) -> Result<Inspection, InspectError> {
    search_from(target, query, 0)
}

pub fn search_from(
    target: &InspectTarget<'_>,
    query: &SearchQuery<'_>,
    start_byte: usize,
) -> Result<Inspection, InspectError> {
    let opened = target.open()?;
    let source = std::fs::read_to_string(opened.path).map_err(read_error)?;
    let hits = Hits::collect(&source, query, start_byte)?;
    if query.count_only {
        return target.bounded(count_inspection(&opened.entry, hits.total));
    }
    let context = query.context_lines.min(MAX_CONTEXT_LINES);
    let limit = query.max_matches.clamp(1, MAX_MATCHES);
    let mut body = String::new();
    let mut evidence = Vec::new();
    let mut line = 1;
    let mut previous_start = 0;
    for hit in hits.page.iter().take(limit) {
        line += source[previous_start..hit.start].matches('\n').count();
        previous_start = hit.start;
        let excerpt = Excerpt {
            source: &source,
            hit,
            line,
        };
        let header = hits.header(&opened.entry, evidence.len() + 1);
        let available = target.limit().saturating_sub(header.len() + body.len());
        let Some(rendered) = excerpt.fit(context, available) else {
            break;
        };
        body.push_str(&rendered);
        evidence.push(evidence_id(hit.start, &source[hit.clone()]));
    }
    let omitted_every_match = evidence.is_empty() && !hits.page.is_empty();
    if omitted_every_match {
        return Err(InspectError::BudgetTooSmall);
    }
    let mut text = hits.header(&opened.entry, evidence.len());
    text.push_str(&body);
    let completeness = match evidence.len() < hits.page.len() {
        true => Completeness::Incomplete,
        false => opened.entry.completeness,
    };
    target.bounded(Inspection {
        reference: opened.entry.reference,
        text,
        result_count: hits.total,
        evidence,
        completeness,
    })
}

fn count_inspection(entry: &StoredEntry, total: usize) -> Inspection {
    Inspection {
        reference: entry.reference.clone(),
        text: format!("Matches: {total}{}", source_note(entry)),
        result_count: total,
        evidence: Vec::new(),
        completeness: entry.completeness,
    }
}
