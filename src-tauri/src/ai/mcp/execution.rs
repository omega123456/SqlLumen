use std::collections::HashSet;
use std::sync::Arc;

use futures::future::BoxFuture;
use rmcp::model::{CallToolRequestParams, CallToolResult};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use super::discovery::{
    CALL, Catalogue, RemoteTarget, SEARCH, SelectedTool, call_spec, search_input, search_spec,
};
use super::transport::{DEADLINE, failure};
use super::{Mcp, McpError, McpResult, State};
use crate::ai::harness::events::{
    OperationDetails, OperationKind, OperationState, OperationTerminal,
};
use crate::ai::harness::session::{ChatKey, ConnectedSessionId, TurnId};
use crate::ai::tool_results::{Completeness, ResultSource, Retention, StoreText};
use crate::ai::tools::contracts::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, ToolInvocation, ToolOutcome,
    ToolPayload, ToolSpec, ToolStatus, ValidatedInput, ValidationRequest, canonical_key,
};

fn chat(scope: &AvailabilityScope<'_>) -> ChatKey {
    ChatKey {
        session: scope.session.clone(),
        chat: scope.chat.clone(),
    }
}

impl CapabilityProvider for Mcp {
    fn origin(&self) -> ProviderOrigin {
        ProviderOrigin::Remote
    }

    fn tools(&self, _scope: &AvailabilityScope<'_>) -> Vec<ToolSpec> {
        let state = self.state();
        state.report_stale_catalogues();
        let connected = state.connected_servers();
        if connected.is_empty() {
            return Vec::new();
        }
        vec![search_spec(&connected), call_spec()]
    }

    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        self.validate_input(request)
            .map_err(|error| error.message().into())
    }

    fn execute(&self, invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome> {
        let owner = self.clone();
        Box::pin(async move { owner.run(invocation).await.unwrap_or_else(ended) })
    }

    fn forget_chat(&self, key: &ChatKey) {
        Mcp::forget_chat(self, key);
    }

    fn forget_session(&self, session: &ConnectedSessionId) {
        Mcp::forget_session(self, session);
    }
}

pub(super) struct DispatchHistory {
    turn: TurnId,
    requests: HashSet<[u8; 32]>,
}

struct ActiveCall<'call> {
    invocation: &'call ToolInvocation,
    operation: &'call crate::ai::harness::events::OperationHandle,
}

struct Pending {
    server: Uuid,
    name: String,
    catalogue: Arc<Catalogue>,
    disabled: CancellationToken,
    key: ChatKey,
}

struct CallArguments<'args> {
    server: &'args str,
    tool: &'args str,
    arguments: &'args Value,
}

fn parse_call_arguments(arguments: &Value) -> McpResult<CallArguments<'_>> {
    let object = arguments.as_object().ok_or(McpError::InvalidArguments)?;
    if object.len() != 3 {
        return Err(McpError::InvalidArguments);
    }
    let server = object
        .get("server")
        .and_then(Value::as_str)
        .filter(|name| !name.is_empty())
        .ok_or(McpError::InvalidArguments)?;
    let tool = object
        .get("tool")
        .and_then(Value::as_str)
        .filter(|name| !name.is_empty())
        .ok_or(McpError::InvalidArguments)?;
    let inner = object
        .get("arguments")
        .filter(|value| value.is_object())
        .ok_or(McpError::InvalidArguments)?;
    Ok(CallArguments {
        server,
        tool,
        arguments: inner,
    })
}

impl State {
    fn pending(&mut self, key: ChatKey, invocation: &ToolInvocation) -> McpResult<Pending> {
        let call = parse_call_arguments(&invocation.input.canonical)?;
        let target = RemoteTarget {
            server: call.server,
            tool: call.tool,
        };
        let (server, catalogue, tool) = self.resolve_selected(&key, target)?;
        let server_id = server.id;
        let tool_name = tool.name.clone();
        let catalogue = catalogue.clone();
        let disabled = self
            .waiters
            .entry((server_id, tool_name.clone()))
            .or_default()
            .clone();
        Ok(Pending {
            server: server_id,
            name: tool_name,
            catalogue,
            disabled,
            key,
        })
    }

    fn dispatch(
        &mut self,
        pending: &Pending,
        invocation: &ToolInvocation,
    ) -> McpResult<CallToolRequestParams> {
        let target = SelectedTool {
            server: pending.server,
            tool: &pending.name,
        };
        let (_, catalogue, tool) = self.selected_by_id(&pending.key, target)?;
        let stale = !Arc::ptr_eq(catalogue, &pending.catalogue)
            || pending.disabled.is_cancelled()
            || invocation.access.current().is_none();
        if stale {
            return Err(McpError::Invalidated);
        }
        let call = parse_call_arguments(&invocation.input.canonical)?;
        validate(&tool.parameters, call.arguments)?;
        let object = call
            .arguments
            .as_object()
            .ok_or(McpError::InvalidArguments)?;
        let turn = &invocation.identity.turn;
        let history = self
            .dispatched
            .entry(pending.key.clone())
            .or_insert_with(|| DispatchHistory::new(turn));
        if history.turn != *turn {
            *history = DispatchHistory::new(turn);
        }
        let fingerprint = Sha256::new()
            .chain_update(pending.server.as_bytes())
            .chain_update(&pending.name)
            .chain_update([0])
            .chain_update(canonical_key(call.arguments))
            .finalize();
        if !history.requests.insert(fingerprint.into()) {
            return Err(McpError::Invalidated);
        }
        Ok(CallToolRequestParams::new(pending.name.clone()).with_arguments(object.clone()))
    }
}

impl DispatchHistory {
    fn new(turn: &TurnId) -> Self {
        Self {
            turn: turn.clone(),
            requests: HashSet::new(),
        }
    }
}

impl Mcp {
    fn validate_input(&self, request: &ValidationRequest<'_>) -> McpResult<ValidatedInput> {
        if request.tool == SEARCH {
            return search_input(request.arguments);
        }
        if request.tool != CALL {
            return Err(McpError::Invalidated);
        }
        let call = parse_call_arguments(request.arguments)?;
        let state = self.state();
        let target = RemoteTarget {
            server: call.server,
            tool: call.tool,
        };
        let (server, _, tool) = state.resolve_selected(&chat(request.scope), target)?;
        validate(&tool.parameters, call.arguments)?;
        Ok(ValidatedInput::new(json!({
            "server": server.destination.name,
            "tool": tool.name,
            "arguments": call.arguments,
        }))
        .with_target(server.destination.name.clone())
        .with_label(tool.name.clone()))
    }

    async fn run(&self, invocation: ToolInvocation) -> McpResult<ToolOutcome> {
        if invocation.cancellation.is_cancelled() {
            return Err(McpError::Cancelled);
        }
        let key = ChatKey {
            session: invocation.identity.session.clone(),
            chat: invocation.identity.chat.clone(),
        };
        if invocation.tool == SEARCH {
            return super::discovery::search(&mut self.state(), key, &invocation);
        }
        if invocation.tool != CALL {
            return Err(McpError::Invalidated);
        }
        let pending = self.state().pending(key, &invocation)?;
        let operation = invocation.events.begin_operation(OperationDetails {
            kind: OperationKind::RemoteCall,
            label: pending.name.clone(),
            target: invocation.input.target.clone(),
            statement: None,
            bound_values: Vec::new(),
            time_limit_seconds: None,
        });
        let stop = operation.stop_signal();
        operation.update(OperationState::Queued { position: 1 });
        let active = ActiveCall {
            invocation: &invocation,
            operation: &operation,
        };
        let result = tokio::select! {
            biased;
            _ = invocation.cancellation.cancelled() => Err(McpError::Cancelled),
            _ = stop.cancelled() => Err(McpError::Cancelled),
            result = self.invoke(&pending, active) => result,
        };
        operation.finish(terminal(&result));
        result
    }

    async fn invoke(&self, pending: &Pending, active: ActiveCall<'_>) -> McpResult<ToolOutcome> {
        let ActiveCall {
            invocation,
            operation,
        } = active;
        let catalogue = &pending.catalogue;
        let _permit = tokio::select! {
            biased;
            _ = pending.disabled.cancelled() => return Err(McpError::Invalidated),
            permit = catalogue.slot.acquire() => permit.map_err(|_| McpError::Invalidated)?,
        };
        let params = self.state().dispatch(pending, invocation)?;
        operation.update(OperationState::Running);
        let call = catalogue.service.peer().call_tool(params);
        let result = tokio::time::timeout(DEADLINE, call)
            .await
            .map_err(|_| McpError::TimedOut)
            .and_then(|reply| reply.map_err(failure));
        let response = result.inspect_err(|error| self.failed_call(pending, *error))?;
        record(response, invocation, pending)
    }

    fn failed_call(&self, pending: &Pending, error: McpError) {
        let mut state = self.state();
        let current = state
            .catalogues
            .get(&pending.server)
            .is_some_and(|entry| Arc::ptr_eq(entry, &pending.catalogue));
        if !current || error == McpError::Remote {
            return;
        }
        state.invalidate(pending.server);
        state.failures.insert(pending.server, error);
    }
}

fn record(
    response: CallToolResult,
    invocation: &ToolInvocation,
    pending: &Pending,
) -> McpResult<ToolOutcome> {
    if response.is_error == Some(true) {
        return Err(McpError::Remote);
    }
    let mut text = String::new();
    let mut completeness = Completeness::Complete;
    for block in response.content {
        let Some(content) = block.as_text() else {
            completeness = Completeness::Incomplete;
            continue;
        };
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&content.text);
    }
    if text.is_empty()
        && let Some(structured) = response.structured_content
    {
        if pending.catalogue.access.exposed(&structured) {
            return Err(McpError::Remote);
        }
        text = structured.to_string();
    }
    if text.contains(&pending.catalogue.access.token) {
        return Err(McpError::Remote);
    }
    let source = ResultSource {
        tool: pending.name.clone(),
        label: invocation.input.target.clone(),
    };
    let recorded = invocation.results.store_text(StoreText {
        source,
        text: &text,
        completeness,
        retention: Retention::StoreWhenLarge,
    });
    let mut outcome = ToolOutcome::completed(ToolPayload::Recorded(recorded));
    if completeness == Completeness::Incomplete {
        outcome.message = Some("Non-text MCP content was omitted.".into());
    }
    Ok(outcome)
}

fn terminal(result: &McpResult<ToolOutcome>) -> OperationTerminal {
    match result {
        Ok(_) => OperationTerminal::Completed,
        Err(McpError::TimedOut) => OperationTerminal::TimedOut,
        Err(McpError::Cancelled) => OperationTerminal::Cancelled,
        Err(McpError::Invalidated) => OperationTerminal::Invalidated {
            reason: McpError::Invalidated.message().into(),
        },
        Err(error) => OperationTerminal::Failed {
            message: error.message().into(),
        },
    }
}

fn ended(error: McpError) -> ToolOutcome {
    let status = match error.report() {
        McpError::TimedOut => ToolStatus::TimedOut,
        McpError::Cancelled => ToolStatus::Cancelled,
        McpError::Invalidated => ToolStatus::Invalidated,
        McpError::InvalidArguments => ToolStatus::Denied,
        McpError::Unavailable | McpError::Authentication => ToolStatus::Unavailable,
        _ => ToolStatus::Failed,
    };
    ToolOutcome::ended(status, error.message())
}

#[cfg(feature = "test-utils")]
pub fn validate_arguments(schema: &Value, value: &Value) -> McpResult<()> {
    validate(schema, value)
}

fn validate(schema: &Value, value: &Value) -> McpResult<()> {
    let rules = schema.as_object().ok_or(McpError::InvalidArguments)?;
    for (keyword, constraint) in rules {
        let valid = match keyword.as_str() {
            "type" => matches_type(constraint, value),
            "properties" => properties(constraint, value),
            "required" => constraint.as_array().is_some_and(|keys| {
                keys.iter()
                    .all(|key| key.as_str().is_some_and(|key| value.get(key).is_some()))
            }),
            "additionalProperties" => additional(schema, value),
            "items" => value
                .as_array()
                .is_some_and(|items| items.iter().all(|item| validate(constraint, item).is_ok())),
            "enum" => constraint
                .as_array()
                .is_some_and(|choices| choices.contains(value)),
            "const" => constraint == value,
            "minLength" | "maxLength" => value
                .as_str()
                .is_some_and(|text| size_matches(keyword, text.chars().count(), constraint)),
            "minItems" | "maxItems" => value
                .as_array()
                .is_some_and(|items| size_matches(keyword, items.len(), constraint)),
            "minimum" | "maximum" => numeric_limit(keyword, value, constraint),
            "title" | "description" | "default" | "examples" | "$schema" => true,
            _ => false,
        };
        if !valid {
            return Err(McpError::InvalidArguments);
        }
    }
    Ok(())
}

fn matches_type(constraint: &Value, value: &Value) -> bool {
    match constraint.as_str() {
        Some("object") => value.is_object(),
        Some("array") => value.is_array(),
        Some("integer") => value.is_i64() || value.is_u64(),
        Some("number") => value.is_number(),
        Some("boolean") => value.is_boolean(),
        Some("string") => value.is_string(),
        Some("null") => value.is_null(),
        _ => false,
    }
}

fn properties(constraint: &Value, value: &Value) -> bool {
    let Some(fields) = constraint.as_object() else {
        return false;
    };
    fields.iter().all(|(name, schema)| {
        value
            .get(name)
            .is_none_or(|field| validate(schema, field).is_ok())
    })
}

fn additional(schema: &Value, value: &Value) -> bool {
    let Some(allow) = schema["additionalProperties"].as_bool() else {
        return false;
    };
    allow
        || value.as_object().is_some_and(|fields| {
            fields
                .keys()
                .all(|key| schema["properties"].get(key).is_some())
        })
}

fn size_matches(keyword: &str, size: usize, constraint: &Value) -> bool {
    let Some(limit) = constraint
        .as_u64()
        .and_then(|limit| usize::try_from(limit).ok())
    else {
        return false;
    };
    if keyword.starts_with("min") {
        return size >= limit;
    }
    size <= limit
}

fn numeric_limit(keyword: &str, value: &Value, constraint: &Value) -> bool {
    let Some(number) = value.as_f64() else {
        return false;
    };
    let Some(limit) = constraint.as_f64() else {
        return false;
    };
    if keyword == "minimum" {
        return number >= limit;
    }
    number <= limit
}
