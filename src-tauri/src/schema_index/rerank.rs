use std::collections::HashMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::builder::{parse_columns_from_ddl, parse_pk_from_ddl};
use super::search::SearchResult;
use crate::ai::provider::reasoning::apply_reasoning_off_compatibility;
use crate::export::sql_dump::escape_identifier;

const MAX_FIELDS: usize = 6;
const RERANK_TIMEOUT: Duration = Duration::from_secs(6);
const RERANK_MAX_TOKENS: u32 = 512;
const RERANK_SYSTEM_PROMPT: &str = include_str!("../../prompts/schema-rerank-v1.md");

#[derive(Debug, Clone, Copy)]
pub struct RerankBackend<'a> {
    pub endpoint: &'a str,
    pub model: &'a str,
}

pub struct RerankInput<'a> {
    pub candidates: Vec<SearchResult>,
    pub question: &'a str,
}

#[derive(Serialize)]
struct RerankCandidate {
    id: i64,
    name: String,
    fields: Vec<Field>,
}

#[derive(Deserialize)]
struct LiveMetadata {
    columns: Vec<Field>,
}

#[derive(Deserialize, Serialize)]
struct Field {
    name: String,
    kind: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    key: String,
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum FieldPriority {
    QuestionMatch,
    Temporal,
    Key,
    Other,
}

impl Field {
    fn priority(&self, terms: &[String]) -> FieldPriority {
        let name = self.name.to_lowercase();
        let matches_question = terms.iter().any(|term| name.contains(term));
        if matches_question {
            return FieldPriority::QuestionMatch;
        }
        let temporal = matches!(
            self.kind.to_ascii_lowercase().as_str(),
            "date" | "datetime" | "timestamp" | "time" | "year"
        );
        if temporal {
            return FieldPriority::Temporal;
        }
        if !self.key.is_empty() {
            return FieldPriority::Key;
        }
        FieldPriority::Other
    }
}

fn candidate_fields(metadata: &str) -> Vec<Field> {
    if let Ok(live) = serde_json::from_str::<LiveMetadata>(metadata) {
        return live.columns;
    }
    let primary = parse_pk_from_ddl(metadata);
    parse_columns_from_ddl(metadata)
        .into_iter()
        .map(|(name, kind, _)| {
            let key = match primary.contains(&name) {
                true => "PRI".to_owned(),
                false => String::new(),
            };
            Field { name, kind, key }
        })
        .collect()
}

fn summarize(candidate: &SearchResult, terms: &[String]) -> RerankCandidate {
    let database = escape_identifier(&candidate.db_name);
    let table = escape_identifier(&candidate.table_name);
    let mut fields = candidate_fields(&candidate.ddl_text);
    fields.sort_by_cached_key(|field| field.priority(terms));
    fields.truncate(MAX_FIELDS);
    RerankCandidate {
        id: candidate.chunk_id,
        name: format!("`{database}`.`{table}`"),
        fields,
    }
}

fn rerank_request_body(model: &str, input: &RerankInput<'_>) -> Value {
    let terms: Vec<_> = input
        .question
        .split(|character: char| !character.is_alphanumeric())
        .filter(|term| term.len() > 1)
        .map(str::to_lowercase)
        .collect();
    let candidates: Vec<_> = input
        .candidates
        .iter()
        .map(|candidate| summarize(candidate, &terms))
        .collect();
    let user_prompt = format!(
        include_str!("../../prompts/schema-rerank-request-v1.md"),
        question = json!(input.question),
        candidates = json!(candidates),
    );
    let mut body = json!({
        "model": model,
        "messages": [
            {"role": "system", "content": RERANK_SYSTEM_PROMPT.trim()},
            {"role": "user", "content": user_prompt.trim_end()}
        ],
        "temperature": 0.0,
        "max_tokens": RERANK_MAX_TOKENS
    });
    if let Some(object) = body.as_object_mut() {
        apply_reasoning_off_compatibility(object);
    }
    body
}

async fn fetch_rerank_body(
    client: &reqwest::Client,
    url: &str,
    request_body: &Value,
) -> Option<String> {
    let result = client.post(url).json(request_body).send().await;
    let Ok(response) = result else {
        tracing::warn!("Schema ranking request failed; keeping original order");
        return None;
    };
    let status = response.status();
    if !status.is_success() {
        tracing::warn!(%status, "Schema ranking request rejected; keeping original order");
        return None;
    }
    response
        .text()
        .await
        .inspect_err(|_| {
            tracing::warn!("Schema ranking response unavailable; keeping original order");
        })
        .ok()
}

pub async fn rerank_with_llm(
    client: &reqwest::Client,
    backend: RerankBackend<'_>,
    input: RerankInput<'_>,
) -> Vec<SearchResult> {
    if input.candidates.is_empty() {
        return input.candidates;
    }
    let request = rerank_request_body(backend.model, &input);
    let url = format!(
        "{}/chat/completions",
        backend.endpoint.trim_end_matches('/')
    );
    let fetch = fetch_rerank_body(client, &url, &request);
    let body = match tokio::time::timeout(RERANK_TIMEOUT, fetch).await {
        Ok(Some(body)) => body,
        Ok(None) => return input.candidates,
        Err(_) => {
            tracing::warn!("Schema ranking timed out; keeping original order");
            return input.candidates;
        }
    };
    let Some(ids) = parse_rerank_response(&body) else {
        tracing::warn!("Invalid schema ranking response; keeping original order");
        return input.candidates;
    };
    if ids.is_empty() {
        return input.candidates;
    }
    reorder_by_ids(input.candidates, &ids)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RerankOutput {
    ranked: Vec<i64>,
}

pub fn parse_rerank_response(response_body: &str) -> Option<Vec<i64>> {
    #[derive(Deserialize)]
    struct ChatCompletion {
        choices: Vec<ChatChoice>,
    }
    #[derive(Deserialize)]
    struct ChatChoice {
        message: ChatMessage,
    }
    #[derive(Deserialize)]
    struct ChatMessage {
        content: String,
    }

    let output: RerankOutput = match serde_json::from_str::<ChatCompletion>(response_body) {
        Ok(completion) => {
            serde_json::from_str(&completion.choices.first()?.message.content).ok()?
        }
        Err(_) => serde_json::from_str(response_body).ok()?,
    };
    Some(output.ranked)
}

pub fn reorder_by_ids(mut candidates: Vec<SearchResult>, ranked_ids: &[i64]) -> Vec<SearchResult> {
    let mut ranks = HashMap::new();
    for (position, id) in ranked_ids.iter().enumerate() {
        let known = candidates.iter().any(|candidate| candidate.chunk_id == *id);
        let invalid = !known || ranks.insert(*id, position).is_some();
        if invalid {
            tracing::warn!("Invalid schema ranking IDs; keeping original order");
            return candidates;
        }
    }
    candidates.sort_by_key(|candidate| {
        ranks
            .get(&candidate.chunk_id)
            .copied()
            .unwrap_or(usize::MAX)
    });
    candidates
}
