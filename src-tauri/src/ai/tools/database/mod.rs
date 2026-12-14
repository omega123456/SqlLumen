#[cfg(not(feature = "test-utils"))]
mod cancellation;
#[cfg(feature = "test-utils")]
pub mod cancellation;
#[cfg(not(feature = "test-utils"))]
mod continuation;
#[cfg(feature = "test-utils")]
pub mod continuation;
#[cfg(not(feature = "test-utils"))]
mod coordinator;
#[cfg(feature = "test-utils")]
pub mod coordinator;
#[cfg(not(feature = "test-utils"))]
pub(crate) mod current_context;
#[cfg(feature = "test-utils")]
pub mod current_context;
#[cfg(not(feature = "test-utils"))]
mod direct_search;
#[cfg(feature = "test-utils")]
pub mod direct_search;
#[cfg(not(feature = "test-utils"))]
mod discovery;
#[cfg(feature = "test-utils")]
pub mod discovery;
mod discovery_request;
#[cfg(not(feature = "test-utils"))]
mod execution;
#[cfg(feature = "test-utils")]
pub mod execution;
#[cfg(not(feature = "test-utils"))]
mod memory;
#[cfg(feature = "test-utils")]
pub mod memory;
#[cfg(not(feature = "test-utils"))]
mod metadata;
#[cfg(feature = "test-utils")]
pub mod metadata;
#[cfg(not(feature = "test-utils"))]
mod read_policy;
#[cfg(feature = "test-utils")]
pub mod read_policy;
#[cfg(not(feature = "test-utils"))]
mod read_request;
#[cfg(feature = "test-utils")]
pub mod read_request;
pub(crate) mod semantic_search;
#[cfg(not(feature = "test-utils"))]
mod statement;
#[cfg(feature = "test-utils")]
pub mod statement;

use crate::ai::harness::environment::{ClockRequest, ClockSource, DatabaseClock};
use crate::ai::provider::ToolDefinition;
use crate::ai::tools::contracts::*;
use crate::mysql::registry::PoolLease;
use crate::state::AppState;
use coordinator::{Context, Coordinator, Failure};
use futures::future::BoxFuture;
use read_request::ReadRequest;
use serde_json::Value;
use std::sync::{Arc, Weak};
use tauri::Manager;

const DIRECT: &str = "search_schema";
const SEMANTIC: &str = "search_schema_semantic";
const DETAILS: &str = "inspect_table";
const MEMORY: &str = "search_memories";
const READ: &str = "read_data";
const SEARCH_LIMIT: usize = 100;

#[derive(Clone)]
enum StateSource {
    Desktop(tauri::AppHandle),
    Shared(Weak<AppState>),
}

#[derive(Clone)]
pub struct DatabaseProvider {
    state: StateSource,
    coordinator: Arc<Coordinator>,
}

impl DatabaseProvider {
    pub fn desktop(app: tauri::AppHandle) -> Self {
        Self {
            state: StateSource::Desktop(app),
            coordinator: Arc::default(),
        }
    }

    pub fn shared(state: &Arc<AppState>) -> Self {
        Self {
            state: StateSource::Shared(Arc::downgrade(state)),
            coordinator: Arc::default(),
        }
    }

    fn semantic_available(&self, scope: &AvailabilityScope<'_>) -> bool {
        match &self.state {
            StateSource::Desktop(app) => {
                semantic_search::available(&app.state::<AppState>(), scope)
            }
            StateSource::Shared(state) => state
                .upgrade()
                .is_some_and(|state| semantic_search::available(&state, scope)),
        }
    }

    async fn dispatch(
        &self,
        state: &AppState,
        call: &mut ToolInvocation,
    ) -> Result<ToolOutcome, Failure> {
        let identity = &call.identity;
        let lease = state
            .registry
            .lease(&identity.connection_id)
            .ok_or(Failure::Invalidated)?;
        let current = identity.pool_generation == Some(lease.generation)
            && !lease.retired.is_cancelled()
            && call.events.identity() == identity;
        if !current {
            return Err(Failure::Invalidated);
        }
        let session = state
            .assistant
            .snapshot(&identity.session)
            .map_err(|_| Failure::Invalidated)?;
        let owned = session.info.connection_id == identity.connection_id
            && session.info.profile_id == lease.params.profile_id
            && session.chats.iter().any(|chat| chat.chat == identity.chat);
        if !owned {
            return Err(Failure::Invalidated);
        }
        let scope = AvailabilityScope {
            session: &identity.session,
            chat: &identity.chat,
            permissions: &call.permissions.effective,
        };
        let request = ValidationRequest {
            tool: &call.tool,
            arguments: &call.input.canonical,
            scope: &scope,
        };
        let input = self.validate(&request).map_err(|_| Failure::Denied)?;
        let valid = input == call.input && kind(&call.tool) == Some(call.kind);
        if !valid {
            return Err(Failure::Denied);
        }
        if call.kind == ToolKind::DatabaseRead {
            call.access = crate::ai::harness::access::AccessWatch::new(
                state.assistant.access_board().clone(),
                identity.chat.clone(),
            );
            call.approvals = state.assistant.approvals().clone();
            let context = Context {
                registry: &state.registry,
                lease: &lease,
                invocation: call,
                deadline: self.resolve_read_deadline(state),
            };
            let read = ReadRequest::parse(request.arguments).map_err(|_| Failure::Denied)?;
            return self.coordinator.run(context, read).await;
        }
        tokio::select! {
            biased;
            ()=call.cancellation.cancelled()=>Err(Failure::Cancelled),
            ()=lease.retired.cancelled()=>Err(Failure::Invalidated),
            result=lookup(state,&lease,call)=>result.map_err(Failure::lookup),
        }
    }
}

fn kind(tool: &str) -> Option<ToolKind> {
    match tool {
        DIRECT | SEMANTIC => Some(ToolKind::SchemaSearch),
        DETAILS => Some(ToolKind::SchemaMetadata),
        MEMORY => Some(ToolKind::MemorySearch),
        READ => Some(ToolKind::DatabaseRead),
        _ => None,
    }
}

fn spec(name: &str, description: &str, parameters: Value) -> ToolSpec {
    ToolSpec {
        definition: ToolDefinition {
            name: name.into(),
            description: description.into(),
            parameters,
        },
        kind: kind(name).expect("known built-in"),
    }
}

impl DatabaseProvider {
    fn validate_search(
        &self,
        request: &ValidationRequest<'_>,
        input: ValidatedInput,
    ) -> Result<ValidatedInput, String> {
        let unavailable = request.tool == SEMANTIC && !self.semantic_available(request.scope);
        if unavailable {
            return Err("Schema index unavailable".into());
        }
        discovery_request::validate(request.tool, input)
    }

    fn resolve_read_deadline(&self, state: &AppState) -> std::time::Duration {
        #[cfg(feature = "test-utils")]
        if let Some(deadline) = *self
            .coordinator
            .deadline_override
            .lock()
            .expect("deadline override")
        {
            return deadline;
        }
        read_deadline(state)
    }

    async fn invoke(&self, call: &mut ToolInvocation) -> Result<ToolOutcome, Failure> {
        match &self.state {
            StateSource::Desktop(app) => self.dispatch(&app.state::<AppState>(), call).await,
            StateSource::Shared(state) => {
                self.dispatch(state.upgrade().ok_or(Failure::Invalidated)?.as_ref(), call)
                    .await
            }
        }
    }
}

impl CapabilityProvider for DatabaseProvider {
    fn origin(&self) -> ProviderOrigin {
        ProviderOrigin::BuiltIn
    }
    fn tools(&self, scope: &AvailabilityScope<'_>) -> Vec<ToolSpec> {
        let mut tools = vec![
            spec(
                DIRECT,
                "Find visible tables by literal query substring in database, table or column names, not a phrase. Optional exact database/table and column substring filters. Up to 100 tables, 20 per page. Inspect a candidate or send cursor alone.",
                discovery_request::schema(DIRECT),
            ),
            spec(
                DETAILS,
                "Check live fields and visible foreign keys for exact database and table. Optionally filter by column substring. Up to 20 records per page. Send cursor alone for more. Verify keys, time types and selectability before reading.",
                discovery_request::schema(DETAILS),
            ),
            spec(
                MEMORY,
                "Search global, group and connection memories by key concept in query. Uses similarity when available, then literal substring if empty. Up to 100 bounded hints. Verify definitions against live metadata.",
                discovery_request::schema(MEMORY),
            ),
        ];
        if self.semantic_available(scope) {
            tools.push(spec(
                SEMANTIC,
                "Find live tables by natural-language query using index similarity and relationships. Up to 20 verified candidates per page, not exhaustive. Inspect a candidate or send cursor alone.",
                discovery_request::schema(SEMANTIC),
            ));
        }
        if scope.permissions.allow_select {
            tools.push(spec(
                READ,
                include_str!("../../../../prompts/read-data-v1.md").trim(),
                read_request::schema(),
            ));
        }
        tools
    }
    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        let input = ValidatedInput::new(request.arguments.clone());
        match request.tool {
            READ if request.scope.permissions.allow_select => {
                Ok(input.with_target(ReadRequest::parse(request.arguments)?.target()?))
            }
            DETAILS | DIRECT | MEMORY | SEMANTIC => self.validate_search(request, input),
            _ => Err("Database tool unavailable".into()),
        }
    }
    fn execute(&self, mut invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome> {
        let provider = self.clone();
        Box::pin(async move {
            let result = provider.invoke(&mut invocation).await;
            result.unwrap_or_else(Failure::outcome)
        })
    }
}

impl DatabaseProvider {
    async fn capture_clock(&self, request: ClockRequest) -> Option<DatabaseClock> {
        match &self.state {
            StateSource::Desktop(app) => clock_from_state(&app.state::<AppState>(), &request).await,
            StateSource::Shared(state) => {
                clock_from_state(state.upgrade()?.as_ref(), &request).await
            }
        }
    }
}

impl ClockSource for DatabaseProvider {
    fn capture(&self, request: ClockRequest) -> BoxFuture<'static, Option<DatabaseClock>> {
        let provider = self.clone();
        Box::pin(async move { provider.capture_clock(request).await })
    }
}

async fn clock_from_state(state: &AppState, request: &ClockRequest) -> Option<DatabaseClock> {
    let lease = state.registry.lease(&request.connection_id)?;
    let is_current_lease =
        request.pool_generation == Some(lease.generation) && !lease.retired.is_cancelled();
    if !is_current_lease {
        return None;
    }
    let clock = current_context::capture(&lease).await.ok()?;
    Some(DatabaseClock {
        zone: clock.zone,
        text: clock.text,
    })
}

async fn lookup(
    state: &AppState,
    lease: &PoolLease,
    call: &ToolInvocation,
) -> Result<ToolOutcome, String> {
    let arguments = &call.input.canonical;
    if let Some(cursor) = arguments["cursor"].as_str() {
        return Ok(discovery::resume(call, cursor));
    }
    let query = arguments["query"].as_str().unwrap_or_default();
    let results = match call.tool.as_str() {
        DIRECT => direct_search::search(lease, arguments).await?,
        SEMANTIC => semantic_search::search(state, lease, query).await?,
        MEMORY => {
            return Ok(memory::render(
                memory::search(state, lease, query).await?,
                call.budget,
            ));
        }
        DETAILS => {
            let table = discovery_request::table(arguments)?;
            let mut connection = lease
                .pool
                .checkout()
                .await
                .map_err(|error| error.to_string())?;
            metadata::details(&mut connection, &table, arguments["column"].as_str()).await?
        }
        _ => return Err("Unknown capability".into()),
    };
    Ok(results.first_page(call))
}

fn read_deadline(state: &AppState) -> std::time::Duration {
    let Ok(connection) = state.db.lock() else {
        tracing::warn!("assistant read timeout falls back to default; DB lock poisoned");
        return execution::DEFAULT_DEADLINE;
    };
    match crate::db::settings::get_setting(&connection, execution::READ_TIMEOUT_SETTING) {
        Ok(Some(raw)) => execution::parse_read_timeout(&raw).unwrap_or_else(|| {
            tracing::warn!(
                value = %raw,
                "ignoring invalid ai.assistant.readTimeoutSeconds; using default"
            );
            execution::DEFAULT_DEADLINE
        }),
        Ok(None) => execution::DEFAULT_DEADLINE,
        Err(error) => {
            tracing::warn!(
                %error,
                "failed to read ai.assistant.readTimeoutSeconds; using default"
            );
            execution::DEFAULT_DEADLINE
        }
    }
}

#[cfg(feature = "test-utils")]
#[derive(Clone, Default)]
pub struct ReadBarrier {
    pub ready: Arc<tokio::sync::Notify>,
    pub release: Arc<tokio::sync::Notify>,
}
#[cfg(feature = "test-utils")]
impl ReadBarrier {
    async fn hold(&self, deadline: tokio::time::Instant) -> Result<(), Failure> {
        self.ready.notify_one();
        tokio::time::timeout_at(deadline, self.release.notified())
            .await
            .map_err(|_| Failure::Timeout)
    }
}
#[cfg(feature = "test-utils")]
impl DatabaseProvider {
    pub fn hold_after_read(&self, barrier: ReadBarrier) {
        *self.coordinator.barrier.lock().expect("read barrier") = Some(barrier);
    }

    pub fn override_read_deadline(&self, deadline: std::time::Duration) {
        *self
            .coordinator
            .deadline_override
            .lock()
            .expect("deadline override") = Some(deadline);
    }

    pub fn resolved_read_deadline(&self, state: &AppState) -> std::time::Duration {
        self.resolve_read_deadline(state)
    }
}
