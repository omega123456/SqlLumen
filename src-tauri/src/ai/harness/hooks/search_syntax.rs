use super::{CandidateCall, HarnessHook, PreToolContext, PreToolDecision};

const BOOLEAN_OPERATORS: [&str; 4] = ["OR", "AND", "NOT", "||"];
const WILDCARD_CHARACTERS: [char; 3] = ['%', '*', '?'];
const OPERATOR_MESSAGE: &str = "This search matches literal text, so OR, AND and NOT would be searched as text. Search one name part per call.";
const WILDCARD_MESSAGE: &str = "This search matches literal text, not SQL LIKE or glob patterns. Remove the wildcard characters.";
const EMPTY_MESSAGE: &str = "The search query is empty. Search for a key name part or concept.";

pub struct SearchSyntaxHook;

impl HarnessHook for SearchSyntaxHook {
    fn reason_code(&self) -> &'static str {
        "search_syntax"
    }

    fn before_call(
        &self,
        call: &CandidateCall<'_>,
        _context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        let Some(search) = &call.input.search else {
            return PreToolDecision::Allow;
        };
        let words: Vec<&str> = search.query.split_whitespace().collect();
        if words.is_empty() {
            return PreToolDecision::Deny(EMPTY_MESSAGE.to_string());
        }
        if !search.matching.is_literal() {
            return PreToolDecision::Allow;
        }
        let uses_operator = words.iter().any(|word| BOOLEAN_OPERATORS.contains(word));
        if uses_operator {
            return PreToolDecision::Deny(OPERATOR_MESSAGE.to_string());
        }
        let uses_wildcard = search.query.contains(WILDCARD_CHARACTERS);
        if uses_wildcard {
            return PreToolDecision::Deny(WILDCARD_MESSAGE.to_string());
        }
        PreToolDecision::Allow
    }
}
