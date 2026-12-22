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
mod extension;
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
mod server_support;
#[cfg(feature = "test-utils")]
pub mod server_support;
#[cfg(not(feature = "test-utils"))]
mod statement;
#[cfg(feature = "test-utils")]
pub mod statement;

use crate::ai::harness::environment::{ClockRequest, ClockSource, DatabaseClock};
use crate::ai::provider::ToolDefinition;
use crate::ai::tools::contracts::*;
use crate::ai::tools::state_source::StateSource;
use crate::mysql::registry::PoolLease;
use crate::state::AppState;
use coordinator::{Context, Coordinator, Failure};
use execution::{DEFAULT_READ_LIMIT_SETTING, LONGEST_READ_LIMIT_SETTING, ReadLimits};
use futures::future::BoxFuture;
use read_request::ReadRequest;
use serde_json::Value;
use server_support::{UNSUPPORTED_SERVER, is_known_to_refuse_reads};
use std::sync::Arc;
use tauri::Manager;

const DIRECT: &str = "search_schema";
const SEMANTIC: &str = "search_schema_semantic";
const DETAILS: &str = "inspect_table";
const READ: &str = "read_data";
const SEARCH_LIMIT: usize = 100;
const DETAILS_DESCRIPTION: &str = "Check live fields and visible foreign keys for exact database and table. Optionally filter by column substring. Up to 20 records per page. Send cursor alone for more. Verify keys, time types and selectability before reading.";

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
            state: StateSource::shared(state),
            coordinator: Arc::default(),
        }
    }

    fn semantic_available(&self, scope: &AvailabilityScope<'_>) -> bool {
        self.state
            .read(|state| semantic_search::available(state, scope))
            .unwrap_or(false)
    }

    fn server_refuses_reads(&self, scope: &AvailabilityScope<'_>) -> bool {
        self.state
            .read(|state| reported_server_version(state, scope))
            .flatten()
            .is_some_and(|version| is_known_to_refuse_reads(&version))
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
                limits: self.resolve_read_limits(state),
            };
            return self.run_read(context, request.arguments).await;
        }
        tokio::select! {
            biased;
            ()=call.cancellation.cancelled()=>Err(Failure::Cancelled),
            ()=lease.retired.cancelled()=>Err(Failure::Invalidated),
            result=lookup(state,&lease,call)=>result.map_err(Failure::lookup),
        }
    }

    async fn run_read(
        &self,
        context: Context<'_>,
        arguments: &Value,
    ) -> Result<ToolOutcome, Failure> {
        let read = ReadRequest::parse(arguments).map_err(|_| Failure::Denied)?;
        let warning = read.grouping_warning();
        let mut outcome = self.coordinator.run(context, read).await?;
        outcome.message = outcome.message.or(warning);
        Ok(outcome)
    }
}

fn reported_server_version(state: &AppState, scope: &AvailabilityScope<'_>) -> Option<String> {
    let session = state.assistant.session_info(scope.session)?;
    state.registry.server_version(&session.connection_id)
}

fn details_description(server_refuses_reads: bool) -> String {
    if server_refuses_reads {
        return format!("{DETAILS_DESCRIPTION} {UNSUPPORTED_SERVER}");
    }
    DETAILS_DESCRIPTION.into()
}

fn kind(tool: &str) -> Option<ToolKind> {
    match tool {
        DIRECT | SEMANTIC => Some(ToolKind::SchemaSearch),
        DETAILS => Some(ToolKind::SchemaMetadata),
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

    fn resolve_read_limits(&self, state: &AppState) -> ReadLimits {
        #[cfg(feature = "test-utils")]
        if let Some(limits) = *self
            .coordinator
            .limits_override
            .lock()
            .expect("limits override")
        {
            return limits;
        }
        read_limits(state)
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
        let server_refuses_reads = self.server_refuses_reads(scope);
        let mut tools = vec![
            spec(
                DIRECT,
                "Find visible tables by literal query substring in database, table or column names, not a phrase. Optional exact database/table and column substring filters. Up to 100 tables, 20 per page. Inspect a candidate or send cursor alone.",
                discovery_request::schema(DIRECT),
            ),
            spec(
                DETAILS,
                &details_description(server_refuses_reads),
                discovery_request::schema(DETAILS),
            ),
        ];
        if self.semantic_available(scope) {
            tools.push(spec(
                SEMANTIC,
                "Find live tables by natural-language query using index similarity and relationships. Up to 20 verified candidates per page, not exhaustive. Inspect a candidate or send cursor alone.",
                discovery_request::schema(SEMANTIC),
            ));
        }
        let offers_reads = scope.permissions.allow_select && !server_refuses_reads;
        if offers_reads {
            let description = include_str!("../../../../prompts/read-data-v1.md")
                .trim()
                .replace("{{row_limit}}", &read_request::ROW_LIMIT.to_string());
            tools.push(spec(READ, &description, read_request::schema()));
        }
        tools
    }
    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        let input = ValidatedInput::new(request.arguments.clone());
        match request.tool {
            READ if self.server_refuses_reads(request.scope) => Err(UNSUPPORTED_SERVER.into()),
            READ if request.scope.permissions.allow_select => {
                Ok(input.with_target(ReadRequest::parse(request.arguments)?.target()?))
            }
            DETAILS | DIRECT | SEMANTIC => self.validate_search(request, input),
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

fn read_limits(state: &AppState) -> ReadLimits {
    let Ok(connection) = state.db.lock() else {
        tracing::warn!("assistant read limits fall back to defaults; DB lock poisoned");
        return ReadLimits::default();
    };
    let default = read_limit_setting(&connection, DEFAULT_READ_LIMIT_SETTING);
    let longest = read_limit_setting(&connection, LONGEST_READ_LIMIT_SETTING);
    execution::parse_read_limits(default.as_deref(), longest.as_deref())
}

fn read_limit_setting(connection: &rusqlite::Connection, key: &str) -> Option<String> {
    match crate::db::settings::get_setting(connection, key) {
        Ok(value) => value,
        Err(error) => {
            tracing::warn!(setting = key, %error, "failed to read assistant read limit; using default");
            None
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

    pub fn override_read_limits(&self, limits: ReadLimits) {
        *self
            .coordinator
            .limits_override
            .lock()
            .expect("limits override") = Some(limits);
    }

    pub fn resolved_read_limits(&self, state: &AppState) -> ReadLimits {
        self.resolve_read_limits(state)
    }
}
