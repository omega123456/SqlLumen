use futures::future::BoxFuture;
use serde_json::{Value, json};

use super::session::ExecutionPoolGeneration;
use super::transcript::ContextReading;
use crate::ai::provider::ToolDefinition;
use crate::ai::tools::contracts::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, ToolInvocation, ToolKind, ToolOutcome,
    ToolSpec, ToolStatus, ValidatedInput, ValidationRequest,
};

pub const CURRENT_CONTEXT_TOOL: &str = "current_context";
const CURRENT_CONTEXT_DESCRIPTION: &str = "Return the database clock, date bounds and access captured when the user sent this message. It is already in the conversation; call it only to see it again.";
const CLOCK_UNAVAILABLE: &str = "unavailable";
const SNAPSHOT_UNAVAILABLE: &str = "The database context for this message is unavailable.";
const READS_ALLOWED: &str = "allowed";
const READS_OFF: &str = "off";
const MARKUP_OPEN_ESCAPE: &str = "\\u003c";
const MARKUP_CLOSE_ESCAPE: &str = "\\u003e";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DatabaseClock {
    pub zone: String,
    pub text: String,
}

pub struct ClockRequest {
    pub connection_id: String,
    pub pool_generation: Option<ExecutionPoolGeneration>,
}

pub trait ClockSource: Send + Sync {
    fn capture(&self, request: ClockRequest) -> BoxFuture<'static, Option<DatabaseClock>>;
}

pub struct EnvironmentModes {
    pub data_reads: bool,
    pub schema_search: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TurnEnvironment {
    pub zone: Option<String>,
    pub reading: ContextReading,
}

pub struct EnvironmentCapture<'a> {
    pub clock: Option<&'a DatabaseClock>,
    pub modes: &'a EnvironmentModes,
    pub call_id: String,
}

impl TurnEnvironment {
    pub fn capture(capture: &EnvironmentCapture<'_>) -> Self {
        Self {
            zone: capture.clock.map(|clock| clock.zone.clone()),
            reading: ContextReading {
                call_id: capture.call_id.clone(),
                content: render_environment(capture.clock, capture.modes),
            },
        }
    }
}

fn render_environment(clock: Option<&DatabaseClock>, modes: &EnvironmentModes) -> String {
    let data_reads = match modes.data_reads {
        true => READS_ALLOWED,
        false => READS_OFF,
    };
    let environment = json!({
        "databaseClock": clock_value(clock),
        "dataReads": data_reads,
        "schemaSearch": modes.schema_search,
    });
    escape_markup(&environment.to_string())
}

fn clock_value(clock: Option<&DatabaseClock>) -> Value {
    let parsed = clock.and_then(|captured| serde_json::from_str(&captured.text).ok());
    parsed.unwrap_or_else(|| json!(CLOCK_UNAVAILABLE))
}

pub(super) fn escape_markup(text: &str) -> String {
    text.replace('<', MARKUP_OPEN_ESCAPE)
        .replace('>', MARKUP_CLOSE_ESCAPE)
}

pub fn current_context_definition() -> ToolDefinition {
    ToolDefinition {
        name: CURRENT_CONTEXT_TOOL.to_string(),
        description: CURRENT_CONTEXT_DESCRIPTION.to_string(),
        parameters: json!({"type": "object", "properties": {}, "additionalProperties": false}),
    }
}

pub struct CurrentContextProvider;

impl CapabilityProvider for CurrentContextProvider {
    fn origin(&self) -> ProviderOrigin {
        ProviderOrigin::BuiltIn
    }

    fn tools(&self, _scope: &AvailabilityScope<'_>) -> Vec<ToolSpec> {
        vec![ToolSpec {
            definition: current_context_definition(),
            kind: ToolKind::SessionContext,
        }]
    }

    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        let has_arguments = request
            .arguments
            .as_object()
            .is_none_or(|arguments| !arguments.is_empty());
        if has_arguments {
            return Err("current_context takes no arguments.".to_string());
        }
        Ok(ValidatedInput::new(json!({})))
    }

    fn execute(&self, invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome> {
        let snapshot = invocation
            .events
            .environment()
            .map(|environment| environment.reading.content.clone());
        Box::pin(async move {
            match snapshot {
                Some(content) => ToolOutcome::completed_text(content),
                None => ToolOutcome::ended(ToolStatus::Unavailable, SNAPSHOT_UNAVAILABLE),
            }
        })
    }
}
