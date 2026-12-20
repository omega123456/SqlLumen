use super::{
    BatchResult, CandidateCall, HarnessHook, Observation, PostRoundDecision, PreToolContext,
    PreToolDecision, search_terms,
};
use crate::ai::tools::contracts::{SearchMatching, SearchRequest};

#[derive(Default)]
pub struct ZeroResultNarrowingHook {
    empty_searches: Vec<SearchRequest>,
}

impl HarnessHook for ZeroResultNarrowingHook {
    fn reason_code(&self) -> &'static str {
        "zero_result_narrowing"
    }

    fn before_call(
        &self,
        call: &CandidateCall<'_>,
        _context: &PreToolContext<'_>,
    ) -> PreToolDecision {
        let Some(candidate) = &call.input.search else {
            return PreToolDecision::Allow;
        };
        let narrowed = self
            .empty_searches
            .iter()
            .find(|earlier| narrows(candidate, earlier));
        let Some(earlier) = narrowed else {
            return PreToolDecision::Allow;
        };
        PreToolDecision::Deny(narrowing_message(&earlier.query))
    }

    fn after_round(&mut self, batch: &mut [BatchResult]) -> PostRoundDecision {
        for result in batch.iter() {
            self.remember_if_empty(&result.observation);
        }
        PostRoundDecision::Continue
    }

    fn on_evidence_replaced(&mut self) {
        self.empty_searches.clear();
    }
}

impl ZeroResultNarrowingHook {
    fn remember_if_empty(&mut self, observation: &Observation) {
        let Observation::Search {
            request,
            result_count,
            ..
        } = observation
        else {
            return;
        };
        let is_new_empty_search = *result_count == 0 && !self.empty_searches.contains(request);
        if is_new_empty_search {
            self.empty_searches.push(request.clone());
        }
    }
}

fn narrows(candidate: &SearchRequest, earlier: &SearchRequest) -> bool {
    let comparable = candidate.scope == earlier.scope && candidate.matching == earlier.matching;
    if !comparable {
        return false;
    }
    match candidate.matching {
        SearchMatching::Substring => candidate.query.contains(&earlier.query),
        SearchMatching::AllTerms => keeps_all_terms(candidate, earlier),
        SearchMatching::Pattern | SearchMatching::Concept => false,
    }
}

fn keeps_all_terms(candidate: &SearchRequest, earlier: &SearchRequest) -> bool {
    let candidate_terms = search_terms(&candidate.query);
    search_terms(&earlier.query)
        .iter()
        .all(|term| candidate_terms.contains(term))
}

fn narrowing_message(earlier_query: &str) -> String {
    let quoted = serde_json::Value::from(earlier_query);
    format!(
        "The search {quoted} found nothing, and this search can only match a subset of it. Use a different or shorter name part, or tell the user nothing matched."
    )
}
