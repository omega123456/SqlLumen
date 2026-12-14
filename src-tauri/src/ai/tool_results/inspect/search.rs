use std::ops::Range;

use regex::RegexBuilder;

use super::{
    Completeness, InspectError, InspectTarget, Inspection, MAX_CONTEXT_LINES, MAX_MATCHES,
    MAX_QUERY_CHARS, StoredEntry, evidence_id, read_error, source_note,
};

const CONTEXT_BYTES_PER_SIDE: usize = 256;

pub struct SearchQuery<'a> {
    pub query: &'a str,
    pub max_matches: usize,
    pub context_lines: usize,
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
        let literal = RegexBuilder::new(&regex::escape(needle))
            .case_insensitive(true)
            .build()
            .map_err(|_| {
                tracing::warn!("could not build a stored result literal search");
                InspectError::InvalidRange("Use a shorter literal.".to_string())
            })?;
        let page_limit = query.max_matches.clamp(1, MAX_MATCHES);
        let mut page = Vec::new();
        let mut total = 0;
        for hit in literal.find_iter(source) {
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
