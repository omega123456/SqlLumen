use std::sync::{Arc, Mutex};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::ai::harness::access::{
    ALLOW_SELECT_SETTING, AccessDefaults, AccessOverrides, ApprovalDecisionInput,
    ChatAccessSnapshot, REQUIRE_APPROVAL_SETTING, StoredAccessSettings,
};
use crate::ai::harness::budget::{DEFAULT_CONTEXT_WINDOW_TOKENS, MAX_ROUND_LIMIT, MIN_ROUND_LIMIT};
use crate::ai::harness::session::{
    AttachmentOrigin, ChatId, ChatKey, ConnectedSessionId, SessionError, TurnId,
};
use crate::ai::harness::{AssistantRuntime, SessionSnapshot, StartTurnRequest};
use crate::ai::provider::ModelSettings;
use crate::ai::provider::thinking::{
    DEFAULT_REASONING_LEVEL, ReasoningLevel, Thinking, parse_budget_override,
};
use crate::ai_instructions::{PreparationRequest, turn_preparation};
use crate::commands::helpers::{lock_connection, lock_db};
use crate::db::settings::{get_setting, set_setting};
use crate::state::AppState;
#[cfg(not(coverage))]
use tauri::State;

const AI_ENABLED_SETTING: &str = "ai.enabled";
const ENDPOINT_SETTING: &str = "ai.endpoint";
const MODEL_SETTING: &str = "ai.model";
const TEMPERATURE_SETTING: &str = "ai.temperature";
const REASONING_LEVEL_SETTING: &str = "ai.reasoningLevel";
const REASONING_BUDGET_SETTING: &str = "ai.reasoningBudgetTokens";
const CONTEXT_WINDOW_SETTING: &str = "ai.contextWindow";
const STEPS_PER_ANSWER_SETTING: &str = "ai.assistant.stepsPerAnswer";
const TRUE_SETTING: &str = "true";
const FALSE_SETTING: &str = "false";
const DEFAULT_TEMPERATURE: f64 = 0.3;
const ASSISTANT_DISABLED_MESSAGE: &str = "Turn on the AI assistant in AI settings first.";
const MODEL_MISSING_MESSAGE: &str = "Choose an endpoint and chat model in AI settings first.";
const ATTACHMENT_HEADING: &str = "Attached SQL from the editor (for reference only):";
const SQL_FENCE_OPEN: &str = "```sql";
const SQL_FENCE_CLOSE: &str = "```";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateChatRequest {
    pub session: ConnectedSessionId,
    pub title: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnAttachment {
    pub tab_id: String,
    pub sql: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendTurnRequest {
    pub session: ConnectedSessionId,
    pub chat: ChatId,
    pub question: String,
    pub attachment: Option<TurnAttachment>,
    #[serde(default)]
    pub skill: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAccessRequest {
    pub session: ConnectedSessionId,
    pub chat: ChatId,
    pub overrides: AccessOverrides,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatReasoningRequest {
    pub session: ConnectedSessionId,
    pub chat: ChatId,
    pub reasoning: Option<ReasoningLevel>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentTurn {
    pub turn: TurnId,
    pub snapshot: SessionSnapshot,
}

fn stored_text(connection: &Connection, key: &str) -> Option<String> {
    get_setting(connection, key).ok().flatten()
}

fn stored_flag(connection: &Connection, key: &str) -> Option<bool> {
    let text = stored_text(connection, key)?;
    match text.trim() {
        TRUE_SETTING => Some(true),
        FALSE_SETTING => Some(false),
        _ => None,
    }
}

fn stored_number<Number: std::str::FromStr>(connection: &Connection, key: &str) -> Option<Number> {
    stored_text(connection, key)?.trim().parse().ok()
}

fn require_configured_text(connection: &Connection, key: &str) -> Result<String, String> {
    stored_text(connection, key)
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        .ok_or_else(|| MODEL_MISSING_MESSAGE.to_string())
}

pub fn load_model_settings(connection: &Connection) -> Result<ModelSettings, String> {
    let enabled = stored_flag(connection, AI_ENABLED_SETTING).unwrap_or(false);
    if !enabled {
        return Err(ASSISTANT_DISABLED_MESSAGE.to_string());
    }
    let reasoning_level = stored_text(connection, REASONING_LEVEL_SETTING)
        .as_deref()
        .and_then(ReasoningLevel::from_stored)
        .unwrap_or(DEFAULT_REASONING_LEVEL);
    let reasoning_budget_override = match stored_text(connection, REASONING_BUDGET_SETTING) {
        Some(raw) => parse_budget_override(&raw)?,
        None => None,
    };
    Ok(ModelSettings {
        endpoint: require_configured_text(connection, ENDPOINT_SETTING)?,
        model: require_configured_text(connection, MODEL_SETTING)?,
        thinking: Thinking::from_level(reasoning_level, reasoning_budget_override),
        reasoning_budget_override,
        temperature: stored_number(connection, TEMPERATURE_SETTING).unwrap_or(DEFAULT_TEMPERATURE),
        context_window_tokens: stored_number(connection, CONTEXT_WINDOW_SETTING)
            .unwrap_or(DEFAULT_CONTEXT_WINDOW_TOKENS),
    })
}

pub fn load_access_defaults(connection: &Connection) -> AccessDefaults {
    let allow_select = stored_text(connection, ALLOW_SELECT_SETTING);
    let require_approval = stored_text(connection, REQUIRE_APPROVAL_SETTING);
    AccessDefaults::from_settings(&StoredAccessSettings {
        allow_select: allow_select.as_deref(),
        require_approval: require_approval.as_deref(),
    })
}

pub fn restore_access_defaults(runtime: &AssistantRuntime, database: &Arc<Mutex<Connection>>) {
    let Ok(connection) = lock_connection(database) else {
        tracing::warn!("assistant access defaults fall back to SELECT off and approval on");
        return;
    };
    runtime.set_access_defaults(load_access_defaults(&connection));
}

fn flag_text(value: bool) -> &'static str {
    if value {
        return TRUE_SETTING;
    }
    FALSE_SETTING
}

fn session_error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub fn assistant_session_snapshot_impl(
    state: &AppState,
    connection_id: &str,
) -> Option<SessionSnapshot> {
    let session = state.assistant.session_for_connection(connection_id)?;
    state.assistant.snapshot(&session).ok()
}

pub fn assistant_create_chat_impl(
    state: &AppState,
    request: CreateChatRequest,
) -> Result<SessionSnapshot, String> {
    state
        .assistant
        .create_chat(&request.session, request.title)
        .map_err(session_error)?;
    state
        .assistant
        .snapshot(&request.session)
        .map_err(session_error)
}

pub fn assistant_delete_chat_impl(
    state: &AppState,
    key: &ChatKey,
) -> Result<SessionSnapshot, String> {
    state.assistant.delete_chat(key).map_err(session_error)?;
    if let Some(mcp) = &state.mcp {
        mcp.forget_chat(key);
    }
    state
        .assistant
        .snapshot(&key.session)
        .map_err(session_error)
}

fn attachment_fingerprint(sql: &str) -> String {
    hex::encode(Sha256::digest(sql.as_bytes()))
}

fn compose_question(question: &str, attachment: Option<&TurnAttachment>) -> String {
    let Some(attached) = attachment else {
        return question.to_string();
    };
    format!(
        "{}\n\n{ATTACHMENT_HEADING}\n{SQL_FENCE_OPEN}\n{}\n{SQL_FENCE_CLOSE}",
        question.trim(),
        attached.sql.trim()
    )
}

fn record_attachment(state: &AppState, request: &SendTurnRequest) -> Result<(), String> {
    let key = ChatKey {
        session: request.session.clone(),
        chat: request.chat.clone(),
    };
    let origin = request
        .attachment
        .as_ref()
        .map(|attached| AttachmentOrigin {
            tab_id: attached.tab_id.clone(),
            text_fingerprint: attachment_fingerprint(&attached.sql),
        });
    state
        .assistant
        .set_attachment(&key, origin)
        .map_err(session_error)
}

fn session_profile_id(state: &AppState, session: &ConnectedSessionId) -> Result<String, String> {
    state
        .assistant
        .session_info(session)
        .map(|info| info.profile_id)
        .ok_or_else(|| session_error(SessionError::UnknownSession))
}

pub fn load_round_limit(connection: &Connection) -> Option<usize> {
    let value = match get_setting(connection, STEPS_PER_ANSWER_SETTING) {
        Ok(value) => value?,
        Err(error) => {
            tracing::warn!(
                ?error,
                "failed to read the assistant step limit; using default"
            );
            return None;
        }
    };
    match value.trim().parse::<usize>() {
        Ok(limit) => Some(limit.clamp(MIN_ROUND_LIMIT, MAX_ROUND_LIMIT)),
        Err(error) => {
            tracing::warn!(?error, "invalid assistant step limit; using default");
            None
        }
    }
}

pub fn assistant_send_turn_impl(
    state: &AppState,
    request: SendTurnRequest,
) -> Result<SentTurn, String> {
    let profile_id = session_profile_id(state, &request.session)?;
    let connection = lock_db(state)?;
    let model = load_model_settings(&connection)?;
    let round_limit = load_round_limit(&connection);
    let preparation = turn_preparation(
        &connection,
        &PreparationRequest {
            profile_id: &profile_id,
            skill: request.skill.as_deref(),
        },
    )?;
    drop(connection);
    record_attachment(state, &request)?;
    let started = state.assistant.start_turn(StartTurnRequest {
        key: ChatKey {
            session: request.session.clone(),
            chat: request.chat.clone(),
        },
        question: compose_question(&request.question, request.attachment.as_ref()),
        model,
        preparation,
        round_limit,
    })?;
    drop(started.completion);
    let snapshot = state
        .assistant
        .snapshot(&request.session)
        .map_err(session_error)?;
    Ok(SentTurn {
        turn: started.turn,
        snapshot,
    })
}

pub fn assistant_stop_turn_impl(state: &AppState, key: &ChatKey) -> Result<bool, String> {
    state.assistant.stop_turn(key).map_err(session_error)
}

pub fn assistant_set_chat_access_impl(
    state: &AppState,
    request: ChatAccessRequest,
) -> Result<ChatAccessSnapshot, String> {
    let key = ChatKey {
        session: request.session,
        chat: request.chat,
    };
    state
        .assistant
        .set_chat_access(&key, request.overrides)
        .map_err(session_error)
}

pub fn assistant_set_chat_reasoning_impl(
    state: &AppState,
    request: ChatReasoningRequest,
) -> Result<Option<ReasoningLevel>, String> {
    let key = ChatKey {
        session: request.session,
        chat: request.chat,
    };
    state
        .assistant
        .set_chat_reasoning(&key, request.reasoning)
        .map_err(session_error)
}

pub fn assistant_decide_approval_impl(
    state: &AppState,
    decision: &ApprovalDecisionInput,
) -> Result<(), String> {
    state
        .assistant
        .decide_approval(decision)
        .map_err(session_error)
}

pub fn assistant_access_defaults_impl(state: &AppState) -> AccessDefaults {
    state.assistant.access_board().defaults()
}

pub fn assistant_set_access_defaults_impl(
    state: &AppState,
    defaults: AccessDefaults,
) -> Result<AccessDefaults, String> {
    {
        let connection = lock_db(state)?;
        set_setting(
            &connection,
            ALLOW_SELECT_SETTING,
            flag_text(defaults.allow_select),
        )
        .map_err(session_error)?;
        set_setting(
            &connection,
            REQUIRE_APPROVAL_SETTING,
            flag_text(defaults.require_approval),
        )
        .map_err(session_error)?;
    }
    state.assistant.set_access_defaults(defaults);
    Ok(defaults)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_session_snapshot(
    connection_id: String,
    state: State<'_, AppState>,
) -> Option<SessionSnapshot> {
    assistant_session_snapshot_impl(&state, &connection_id)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_create_chat(
    payload: CreateChatRequest,
    state: State<'_, AppState>,
) -> Result<SessionSnapshot, String> {
    assistant_create_chat_impl(&state, payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_delete_chat(
    payload: ChatKey,
    state: State<'_, AppState>,
) -> Result<SessionSnapshot, String> {
    assistant_delete_chat_impl(&state, &payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub async fn assistant_send_turn(
    payload: SendTurnRequest,
    state: State<'_, AppState>,
) -> Result<SentTurn, String> {
    assistant_send_turn_impl(&state, payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_stop_turn(payload: ChatKey, state: State<'_, AppState>) -> Result<bool, String> {
    assistant_stop_turn_impl(&state, &payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_set_chat_access(
    payload: ChatAccessRequest,
    state: State<'_, AppState>,
) -> Result<ChatAccessSnapshot, String> {
    assistant_set_chat_access_impl(&state, payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_set_chat_reasoning(
    payload: ChatReasoningRequest,
    state: State<'_, AppState>,
) -> Result<Option<ReasoningLevel>, String> {
    assistant_set_chat_reasoning_impl(&state, payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_decide_approval(
    payload: ApprovalDecisionInput,
    state: State<'_, AppState>,
) -> Result<(), String> {
    assistant_decide_approval_impl(&state, &payload)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_access_defaults(state: State<'_, AppState>) -> AccessDefaults {
    assistant_access_defaults_impl(&state)
}

#[cfg(not(coverage))]
#[tauri::command]
pub fn assistant_set_access_defaults(
    payload: AccessDefaults,
    state: State<'_, AppState>,
) -> Result<AccessDefaults, String> {
    assistant_set_access_defaults_impl(&state, payload)
}
