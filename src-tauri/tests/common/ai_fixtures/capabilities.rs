use std::sync::{Arc, Mutex};

use futures::future::BoxFuture;
use serde_json::{Value, json};
use sqllumen_lib::ai::harness::access::{
    ApprovalOutcome, ApprovalRequest, ApprovalWait, GrantCheck, PermissionSnapshot,
};
use sqllumen_lib::ai::harness::events::{
    OperationDetails, OperationKind, OperationState, OperationTerminal,
};
use sqllumen_lib::ai::harness::session::CallIdentity;
use sqllumen_lib::ai::provider::ToolDefinition;
use sqllumen_lib::ai::tools::{
    AvailabilityScope, CapabilityProvider, ProviderOrigin, RemainingBudget, SearchMatching,
    SearchRequest, ToolInvocation, ToolKind, ToolOutcome, ToolSpec, ToolStatus, ValidatedInput,
    ValidationRequest,
};

const INVALID_FLAG: &str = "invalid";
const QUERY_FIELD: &str = "query";
const APPROVAL_TARGET: &str = "shop.deliveries";
const APPROVAL_STATEMENT: &str = "SELECT `status` FROM `shop`.`deliveries` LIMIT 100";
const APPROVAL_LIMITS: &str = "100 rows · 64 KiB · 1 min";
const APPROVAL_TIME_LIMIT_SECONDS: u64 = 60;
pub const APPROVED_TEXT: &str = "approved read finished";

#[derive(Clone, Debug)]
pub enum FakeBehaviour {
    Reply(Box<ToolOutcome>),
    Text(String),
    WaitForCancel,
    RequestApproval,
}

#[derive(Clone, Debug)]
pub struct FakeTool {
    pub name: String,
    pub kind: ToolKind,
    pub behaviour: FakeBehaviour,
}

impl FakeTool {
    pub fn new(name: &str, kind: ToolKind, behaviour: FakeBehaviour) -> Self {
        Self {
            name: name.to_string(),
            kind,
            behaviour,
        }
    }
}

#[derive(Clone, Debug)]
pub struct RecordedInvocation {
    pub tool: String,
    pub canonical: Value,
    pub identity: CallIdentity,
    pub permissions: PermissionSnapshot,
    pub budget: RemainingBudget,
    pub expected_zone: Option<String>,
}

pub struct FakeCapabilityProvider {
    origin: ProviderOrigin,
    tools: Vec<FakeTool>,
    invocations: Arc<Mutex<Vec<RecordedInvocation>>>,
}

impl FakeCapabilityProvider {
    pub fn new(origin: ProviderOrigin, tools: Vec<FakeTool>) -> Arc<Self> {
        Arc::new(Self {
            origin,
            tools,
            invocations: Arc::new(Mutex::new(Vec::new())),
        })
    }

    pub fn invocations(&self) -> Vec<RecordedInvocation> {
        self.invocations.lock().expect("invocation lock").clone()
    }

    pub fn invoked_tools(&self) -> Vec<String> {
        self.invocations()
            .into_iter()
            .map(|invocation| invocation.tool)
            .collect()
    }

    fn tool(&self, name: &str) -> Option<&FakeTool> {
        self.tools.iter().find(|tool| tool.name == name)
    }
}

pub fn fake_definition(name: &str) -> ToolDefinition {
    ToolDefinition {
        name: name.to_string(),
        description: format!("Fake tool {name}"),
        parameters: json!({ "type": "object" }),
    }
}

impl CapabilityProvider for FakeCapabilityProvider {
    fn origin(&self) -> ProviderOrigin {
        self.origin
    }

    fn tools(&self, _scope: &AvailabilityScope<'_>) -> Vec<ToolSpec> {
        self.tools
            .iter()
            .map(|tool| ToolSpec {
                definition: fake_definition(&tool.name),
                kind: tool.kind,
            })
            .collect()
    }

    fn validate(&self, request: &ValidationRequest<'_>) -> Result<ValidatedInput, String> {
        if request.arguments.get(INVALID_FLAG).is_some() {
            return Err("The fake tool rejected its arguments".to_string());
        }
        let tool = self.tool(request.tool).ok_or("Unknown fake tool")?;
        let input = ValidatedInput::new(request.arguments.clone());
        let query = request.arguments.get(QUERY_FIELD).and_then(Value::as_str);
        let searchable = query.filter(|_| tool.kind.is_search());
        let Some(text) = searchable else {
            return Ok(input);
        };
        Ok(input.with_search(SearchRequest {
            scope: tool.name.clone(),
            query: text.to_string(),
            matching: SearchMatching::AllTerms,
        }))
    }

    fn execute(&self, invocation: ToolInvocation) -> BoxFuture<'static, ToolOutcome> {
        let behaviour = self
            .tool(&invocation.tool)
            .map(|tool| tool.behaviour.clone());
        self.invocations
            .lock()
            .expect("invocation lock")
            .push(RecordedInvocation {
                tool: invocation.tool.clone(),
                canonical: invocation.input.canonical.clone(),
                identity: invocation.identity.clone(),
                permissions: invocation.permissions,
                budget: invocation.budget,
                expected_zone: invocation.events.expected_zone().map(str::to_string),
            });
        Box::pin(run_behaviour(behaviour, invocation))
    }
}

async fn run_behaviour(
    behaviour: Option<FakeBehaviour>,
    invocation: ToolInvocation,
) -> ToolOutcome {
    match behaviour {
        None => ToolOutcome::ended(ToolStatus::Failed, "missing fake behaviour"),
        Some(FakeBehaviour::Reply(outcome)) => *outcome,
        Some(FakeBehaviour::Text(text)) => ToolOutcome::completed_text(text),
        Some(FakeBehaviour::WaitForCancel) => {
            invocation.cancellation.cancelled().await;
            ToolOutcome::ended(ToolStatus::Cancelled, "stopped")
        }
        Some(FakeBehaviour::RequestApproval) => run_approved_read(invocation).await,
    }
}

pub fn approval_request(identity: &CallIdentity) -> ApprovalRequest {
    ApprovalRequest {
        identity: identity.clone(),
        target: APPROVAL_TARGET.to_string(),
        statement: APPROVAL_STATEMENT.to_string(),
        bound_values: Vec::new(),
        limits: APPROVAL_LIMITS.to_string(),
        extension: None,
    }
}

async fn run_approved_read(invocation: ToolInvocation) -> ToolOutcome {
    let operation = invocation.events.begin_operation(OperationDetails {
        kind: OperationKind::Query,
        label: invocation.tool.clone(),
        target: Some(APPROVAL_TARGET.to_string()),
        statement: Some(APPROVAL_STATEMENT.to_string()),
        bound_values: Vec::new(),
        time_limit_seconds: Some(APPROVAL_TIME_LIMIT_SECONDS),
    });
    let request = approval_request(&invocation.identity);
    let fingerprint = request.fingerprint();
    let outcome = invocation
        .approvals
        .request(ApprovalWait {
            request,
            cancellation: &invocation.cancellation,
        })
        .await;
    let grant = match outcome {
        ApprovalOutcome::Approved(grant) => grant,
        ApprovalOutcome::Rejected => {
            operation.finish(OperationTerminal::Rejected);
            return ToolOutcome::ended(ToolStatus::Rejected, "The user rejected the read");
        }
        ApprovalOutcome::Invalidated { reason } => {
            operation.finish(OperationTerminal::Invalidated {
                reason: reason.clone(),
            });
            return ToolOutcome::ended(ToolStatus::Invalidated, reason);
        }
        ApprovalOutcome::Cancelled => {
            operation.finish(OperationTerminal::Cancelled);
            return ToolOutcome::ended(ToolStatus::Cancelled, "cancelled");
        }
    };
    let check = GrantCheck {
        fingerprint: &fingerprint,
        identity: &invocation.identity,
        pool_generation: invocation.identity.pool_generation,
    };
    if grant.consume(&check).is_err() {
        operation.finish(OperationTerminal::Rejected);
        return ToolOutcome::ended(ToolStatus::Rejected, "approval mismatch");
    }
    operation.update(OperationState::Running);
    operation.finish(OperationTerminal::Completed);
    ToolOutcome::completed_text(APPROVED_TEXT)
}
