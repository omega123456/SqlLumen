use super::{CandidateCall, HarnessHook, PreToolContext, PreToolDecision, search_terms};

pub const MAX_SEARCH_TERMS: usize = 8;
pub const MAX_SEARCH_QUERY_CHARS: usize = 200;
const TOO_MANY_WORDS_MESSAGE: &str =
    "This literal search has too many words, so it is unlikely to match. Use one to three words.";
const TOO_LONG_MESSAGE: &str =
    "This search is longer than 200 characters. Describe the concept more briefly.";

pub struct QuerySizeHook;

impl HarnessHook for QuerySizeHook {
    fn reason_code(&self) -> &'static str {
        "query_size"
    }

    fn before_call(
        &self,
        call: &CandidateCall<'_>,
        _context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        let Some(search) = &call.input.search else {
            return PreToolDecision::Allow;
        };
        let too_long = search.query.chars().count() > MAX_SEARCH_QUERY_CHARS;
        if too_long {
            return PreToolDecision::Deny(TOO_LONG_MESSAGE.to_string());
        }
        let too_many_literal_terms =
            search.matching.is_literal() && search_terms(&search.query).len() > MAX_SEARCH_TERMS;
        if too_many_literal_terms {
            return PreToolDecision::Deny(TOO_MANY_WORDS_MESSAGE.to_string());
        }
        PreToolDecision::Allow
    }
}
