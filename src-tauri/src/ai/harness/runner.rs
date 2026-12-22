use std::collections::{BTreeSet, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::Value;
use tokio_util::sync::CancellationToken;

use super::AssistantRuntime;
use super::access::{AccessWatch, PermissionSnapshot};
use super::budget::{BudgetInput, ContextBudgets, HarnessLimits, estimate_request_tokens};
use super::compaction::{
    CompactionContext, CompactionOutcome, CompactionReport, CompactionState, needs_compaction,
    shrink,
};
use super::context::{ChatContext, CompactionReason, CompactionRecord, RoundMeasurement};
use super::diagnostics::{
    CallDiagnostics, LoggedCall, ResultSizes, TurnDiagnostics, log_answer, log_call,
    log_model_output, log_question, log_turn, log_turn_end,
};
use super::environment::{ClockRequest, EnvironmentCapture, EnvironmentModes, TurnEnvironment};
use super::events::{
    AssistantEventPayload, EventScope, ModelPhase, OperationRecord, ToolCallFinished,
    ToolEventParts, ToolEventPublisher, TurnOutcome,
};
use super::evidence::{EvidenceLedger, LedgerEntry};
use super::hooks::{
    AcceptedCall, BatchResult, CandidateCall, HookPhase, HookSet, Observation, ObservedCall,
    PostRoundDecision, PreToolContext, PreToolDecision, SAFETY_REASON_CODE, SafetyRequest,
    TurnEndContext, TurnEndPrompt, is_memory_write_tool, join_notices,
};
use super::instructions::{
    InstructionsFingerprint, InstructionsUpdate, ResolvedSkill, SkillInvocation, TurnPreparation,
};
use super::memory_recall::{MemoryRecallRequest, RecalledMemoriesReading};
use super::prompt::{
    SystemPromptInput, render_denial, render_final_answer_notice, render_system_prompt,
    render_tool_message,
};
use super::session::{CallId, CallIdentity, ChatKey, TurnCommit, TurnId, TurnSeed};
use super::transcript::{
    ReadSummary, ToolCallRecord, ToolResultRecord, TranscriptTurn, TurnEndRecord,
};
use crate::ai::provider::capabilities::{NativeToolSupport, probe_native_tool_support};
use crate::ai::provider::{
    ModelProvider, ModelSettings, NativeToolCall, ProviderError, ProviderErrorKind, ProviderRound,
    RoundDelta, RoundOutput, RoundRequest, RoundThinking, ToolChoice, ToolDefinition,
};
use crate::ai::tool_results::{
    ChatResults, Completeness, RecordedResult, ResultReference, ResultSource, Retention, StoreText,
};
use crate::ai::tools::{
    AvailabilityScope, CatalogueEntry, RemainingBudget, ToolCatalogue, ToolInvocation, ToolKind,
    ToolOutcome, ToolPayload, ToolStatus, ValidatedInput, ValidationRequest,
};

const SELECT_OFF_REASON: &str =
    "data reads are turned off for this chat, so this request was not run";
const ACCESS_CHANGED_REASON: &str =
    "Access for this chat changed before the call started, so it was not run.";
const CHAT_REMOVED_REASON: &str = "The chat was removed.";
const EMPTY_ANSWER_REASON: &str = "The model returned an empty answer.";
const UNKNOWN_TOOL_REASON_CODE: &str = "unknown_tool";
const READS_OFF_REASON_CODE: &str = "reads_off";
const TURN_END_NONE_HOOK: &str = "none";
const TURN_END_NONE_ACK: &str = "NONE";
const MEMORY_REVIEW_COMPLETE_ACK: &str = "Memory review complete.";
const DELTA_COALESCE_WINDOW: Duration = Duration::from_millis(32);
const DELTA_COALESCE_MAX_BYTES: usize = 4 * 1024;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TurnSummary {
    pub turn: TurnId,
    pub outcome: TurnOutcome,
    pub final_round: usize,
    pub error: Option<String>,
}

pub(super) struct TurnLaunch {
    pub runtime: Arc<AssistantRuntime>,
    pub limits: HarnessLimits,
    pub key: ChatKey,
    pub turn: TurnId,
    pub question: String,
    pub model: ModelSettings,
    pub seed: TurnSeed,
    pub connection_label: String,
    pub preparation: TurnPreparation,
}

pub(super) async fn run_turn(launch: TurnLaunch) -> TurnSummary {
    let runtime = Arc::clone(&launch.runtime);
    let key = launch.key.clone();
    let turn = launch.turn.clone();
    let mut runner = TurnRunner::new(launch);
    let summary = runner.run().await;
    runtime.sessions.retire_turn(&key, &turn);
    summary
}

enum RoundStep {
    Continue,
    Finished(TurnSummary),
}

enum ModelAttempt {
    Completed(RoundOutput),
    Cancelled,
    Failed(String),
}

struct TurnRunner {
    runtime: Arc<AssistantRuntime>,
    limits: HarnessLimits,
    key: ChatKey,
    turn: TurnId,
    question: String,
    settings: ModelSettings,
    provider: Arc<dyn ModelProvider>,
    connection_id: String,
    results: ChatResults,
    cancellation: CancellationToken,
    state: CompactionState,
    context: ChatContext,
    hooks: HookSet,
    call_ids: HashSet<String>,
    system_prompt: String,
    scope: EventScope,
    environment: Option<Arc<TurnEnvironment>>,
    recalled_memories: Option<RecalledMemoriesReading>,
    surfaced_before_turn: BTreeSet<i64>,
    exchange_started: bool,
    ledger: EvidenceLedger,
    seen_evidence: HashSet<String>,
    instructions: TurnInstructions,
    skill: Option<ResolvedSkill>,
}

struct TurnInstructions {
    current: InstructionsFingerprint,
    previous: Option<InstructionsFingerprint>,
    update: Option<InstructionsUpdate>,
}

impl TurnInstructions {
    fn committed(&self, exchange_kept: bool) -> Option<InstructionsFingerprint> {
        if exchange_kept {
            return Some(self.current.clone());
        }
        self.previous.clone()
    }
}

impl TurnRunner {
    fn new(launch: TurnLaunch) -> Self {
        let provider = launch.runtime.models.create(&launch.model);
        let preparation = launch.preparation;
        let system_prompt = render_system_prompt(&SystemPromptInput {
            connection_label: &launch.connection_label,
            round_limit: launch.limits.round_limit,
            instructions: preparation.instructions.composed.as_deref(),
            memory_index: preparation.memory_index.as_deref(),
        });
        let call_ids = launch
            .seed
            .transcript
            .call_ids()
            .map(str::to_owned)
            .collect();
        let scope = EventScope {
            session: launch.key.session.clone(),
            chat: Some(launch.key.chat.clone()),
            turn: Some(launch.turn.clone()),
        };
        Self {
            limits: launch.limits,
            key: launch.key,
            turn: launch.turn,
            question: launch.question,
            settings: launch.model,
            provider,
            connection_id: launch.seed.connection_id,
            results: launch.seed.results,
            cancellation: launch.seed.cancellation,
            surfaced_before_turn: launch.seed.surfaced_memories.clone(),
            state: CompactionState {
                transcript: launch.seed.transcript,
                summary: launch.seed.summary,
                pinned_skills: launch.seed.pinned_skills,
                surfaced_memories: launch.seed.surfaced_memories,
            },
            instructions: TurnInstructions {
                current: preparation.instructions.fingerprint,
                previous: launch.seed.previous_instructions,
                update: launch.seed.instructions_update,
            },
            skill: preparation.skill,
            context: launch.seed.context,
            hooks: HookSet::standard(),
            call_ids,
            system_prompt,
            scope,
            environment: None,
            recalled_memories: None,
            exchange_started: false,
            ledger: EvidenceLedger::default(),
            seen_evidence: HashSet::new(),
            runtime: launch.runtime,
        }
    }

    fn publish(&self, payload: AssistantEventPayload) {
        self.runtime.events.publish(&self.scope, payload);
    }

    fn skill_invocation(&mut self) -> Option<SkillInvocation> {
        let skill = self.skill.clone()?;
        let call_id = self.unique_call_id(CallId::generate().as_str());
        Some(SkillInvocation {
            call_id,
            name: skill.name,
            scope: skill.scope,
            content: skill.body,
        })
    }

    fn start_exchange(&mut self, skill: Option<SkillInvocation>) {
        let transcript = &mut self.state.transcript;
        transcript.push_exchange(self.question.clone());
        if let Some(invocation) = skill {
            transcript.attach_skill(invocation);
        }
        if let Some(update) = self.instructions.update.take() {
            transcript.attach_instructions_update(update);
        }
        if let Some(environment) = &self.environment {
            transcript.attach_context(environment.reading.clone());
        }
        if let Some(recalled) = self.recalled_memories.take() {
            self.state.surfaced_memories.extend(recalled.ids());
            self.state.transcript.attach_recalled_memories(recalled);
        }
        self.exchange_started = true;
    }

    async fn run(&mut self) -> TurnSummary {
        log_question(&self.turn, &self.question);
        let skill = self.skill_invocation();
        self.publish(AssistantEventPayload::TurnStarted {
            question: self.question.clone(),
            skill: skill.clone(),
        });
        if let Some(summary) = self.ensure_native_tools().await {
            return self.finish(summary);
        }
        let (environment, recalled) = self.prepare_turn_context().await;
        self.environment = environment;
        if let Some(reading) = recalled {
            self.publish(AssistantEventPayload::MemoriesRecalled {
                memories: reading.memories.clone(),
            });
            self.recalled_memories = Some(reading);
        }
        if self.cancellation.is_cancelled() {
            return self.finish(self.summary(TurnEnding::plain(TurnOutcome::Stopped, 0)));
        }
        self.start_exchange(skill);
        let round_limit = self.limits.round_limit;
        let mut step = RoundStep::Continue;
        let mut round = 0;
        while matches!(step, RoundStep::Continue) && round < round_limit {
            round += 1;
            step = self.step_round(RoundProgress { round, round_limit }).await;
        }
        let summary = match step {
            RoundStep::Finished(summary) => summary,
            RoundStep::Continue => {
                self.summary(TurnEnding::plain(TurnOutcome::RoundLimit, round_limit))
            }
        };
        let summary = self.run_turn_end(summary).await;
        self.finish(summary)
    }

    async fn run_turn_end(&mut self, summary: TurnSummary) -> TurnSummary {
        if self.cancellation.is_cancelled() {
            log_turn_end(&self.turn, TURN_END_NONE_HOOK, "skipped:cancelled");
            return summary;
        }
        let Some(permissions) = self.permissions() else {
            log_turn_end(&self.turn, TURN_END_NONE_HOOK, "skipped:no_permissions");
            return summary;
        };
        if summary.final_round >= self.limits.round_limit {
            log_turn_end(&self.turn, TURN_END_NONE_HOOK, "skipped:round_limit");
            return summary;
        }
        let catalogue = self.catalogue(&permissions);
        let offered_kinds: Vec<ToolKind> = catalogue.kinds().collect();
        let turn_end_context = TurnEndContext {
            transcript: &self.state.transcript,
            outcome: summary.outcome,
            has_earlier_summary: self.state.summary.is_some(),
            offered_kinds: &offered_kinds,
        };
        let Some((hook, prompt)) = self.hooks.on_turn_end(&turn_end_context) else {
            log_turn_end(&self.turn, TURN_END_NONE_HOOK, "skipped:gate");
            return summary;
        };
        let run = TurnEndRun {
            hook,
            prompt,
            review_round: summary.final_round + 1,
            catalogue,
            permissions,
        };
        self.execute_turn_end(run).await;
        summary
    }

    async fn execute_turn_end(&mut self, run: TurnEndRun) {
        let call_id = self.unique_call_id(CallId::generate().as_str());
        self.state.transcript.attach_turn_end(TurnEndRecord {
            hook: run.hook.to_string(),
            tool: run.prompt.tool.to_string(),
            call_id,
            payload: run.prompt.payload,
            calls: Vec::new(),
            results: Vec::new(),
            ack: String::new(),
        });
        let definitions = run.catalogue.definitions();
        if self.needs_budget_compaction(&definitions) {
            self.discard_turn_end(run.hook, "skipped:budget");
            return;
        }
        let budgets = self.budgets(&definitions);
        let plan = ModelRoundPlan {
            round: run.review_round,
            definitions: &definitions,
            phase: run.prompt.phase,
            mute_deltas: true,
        };
        self.publish(AssistantEventPayload::ModelWaiting {
            round: plan.round,
            phase: plan.phase,
        });
        let output = match self.stream_round(&plan, &budgets).await {
            Ok(output) => output,
            Err(error) => {
                self.handle_turn_end_error(run.hook, &error);
                return;
            }
        };
        if let Some(decision) = self.unusable_review_decision(&output) {
            self.discard_turn_end(run.hook, decision);
            return;
        }
        if output.tool_calls.is_empty() {
            let ack =
                non_empty_trimmed(output.text).unwrap_or_else(|| TURN_END_NONE_ACK.to_string());
            self.state
                .transcript
                .update_turn_end(|record| record.ack = ack);
            log_turn_end(&self.turn, run.hook, "none");
            return;
        }
        let context = RoundContext {
            round: run.review_round,
            catalogue: run.catalogue,
            permissions: run.permissions,
            budgets,
            phase: HookPhase::TurnEnd(run.hook),
        };
        self.execute_turn_end_calls(&context, output.tool_calls)
            .await;
    }

    fn unusable_review_decision(&self, output: &RoundOutput) -> Option<&'static str> {
        if self.cancellation.is_cancelled() {
            return Some("skipped:cancelled");
        }
        output
            .reached_output_limit
            .then_some("skipped:output_limit")
    }

    fn discard_turn_end(&mut self, hook: &str, decision: &str) {
        self.state.transcript.detach_turn_end();
        log_turn_end(&self.turn, hook, decision);
    }

    fn handle_turn_end_error(&mut self, hook: &str, error: &ProviderError) {
        self.state.transcript.detach_turn_end();
        match error.kind {
            ProviderErrorKind::Cancelled => log_turn_end(&self.turn, hook, "skipped:cancelled"),
            ProviderErrorKind::ContextExceeded => {
                log_turn_end(&self.turn, hook, "skipped:context_exceeded")
            }
            _ => {
                tracing::warn!(kind = ?error.kind, hook, "assistant turn-end hook round failed");
                log_turn_end(&self.turn, hook, "failed");
            }
        }
    }

    async fn execute_turn_end_calls(
        &mut self,
        context: &RoundContext,
        raw_calls: Vec<NativeToolCall>,
    ) {
        let calls: Vec<NativeToolCall> = raw_calls
            .into_iter()
            .map(|call| NativeToolCall {
                id: self.unique_call_id(&call.id),
                ..call
            })
            .collect();
        let prepared = self.prepare_calls(context, &calls);
        let call_records: Vec<ToolCallRecord> =
            prepared.iter().map(|call| call.record.clone()).collect();
        let executions = prepared
            .into_iter()
            .map(|call| self.settle_call(context, call));
        let settled: Vec<SettledBatch> = futures::future::join_all(executions).await;
        let mut results: Vec<ToolResultRecord> = Vec::with_capacity(settled.len());
        for item in settled {
            self.review_call(context, &item);
            results.push(item.result.record);
        }
        let saved = results
            .iter()
            .filter(|result| {
                result.status == ToolStatus::Completed && is_memory_write_tool(&result.tool)
            })
            .count();
        self.state.transcript.update_turn_end(|record| {
            record.calls = call_records;
            record.results = results;
            record.ack = MEMORY_REVIEW_COMPLETE_ACK.to_string();
        });
        let hook = match context.phase {
            HookPhase::TurnEnd(reason) => reason,
            HookPhase::Investigating => TURN_END_NONE_HOOK,
        };
        if saved > 0 {
            log_turn_end(&self.turn, hook, &format!("saved:{saved}"));
            return;
        }
        log_turn_end(&self.turn, hook, "none");
    }

    fn needs_budget_compaction(&self, definitions: &[ToolDefinition]) -> bool {
        let known_references = self.known_references();
        let context = CompactionContext {
            provider: self.provider.as_ref(),
            system_prompt: &self.system_prompt,
            definitions,
            budgets: self.budgets(definitions),
            estimator: self.context.estimator(),
            known_references: &known_references,
            cancellation: &self.cancellation,
        };
        needs_compaction(&context, &self.state, CompactionReason::Budget)
    }

    fn summary(&self, ending: TurnEnding) -> TurnSummary {
        TurnSummary {
            turn: self.turn.clone(),
            outcome: ending.outcome,
            final_round: ending.final_round,
            error: ending.error,
        }
    }

    async fn ensure_native_tools(&self) -> Option<TurnSummary> {
        if self.runtime.is_known_to_support_tools(&self.settings) {
            return None;
        }
        let support = probe_native_tool_support(self.provider.as_ref(), &self.cancellation).await;
        self.runtime.remember_tool_support(&self.settings, &support);
        match support {
            NativeToolSupport::Supported => None,
            NativeToolSupport::Cancelled => {
                Some(self.summary(TurnEnding::plain(TurnOutcome::Stopped, 0)))
            }
            NativeToolSupport::Unsupported { .. } | NativeToolSupport::Inconclusive { .. } => {
                Some(self.summary(TurnEnding::with_error(
                    TurnOutcome::SetupRequired,
                    0,
                    support.setup_error(),
                )))
            }
        }
    }

    async fn prepare_turn_context(
        &mut self,
    ) -> (
        Option<Arc<TurnEnvironment>>,
        Option<RecalledMemoriesReading>,
    ) {
        let env_call_id = self.unique_call_id(CallId::generate().as_str());
        let recall_call_id = self.unique_call_id(CallId::generate().as_str());
        let (environment, recalled) = tokio::join!(
            self.capture_environment(env_call_id),
            self.recall_memories(recall_call_id),
        );
        (environment, recalled)
    }

    async fn recall_memories(&self, call_id: String) -> Option<RecalledMemoriesReading> {
        let source = Arc::clone(self.runtime.memory_recall_source()?);
        let request = MemoryRecallRequest {
            session: self.key.session.clone(),
            question: self.question.clone(),
            exclude_ids: self.state.surfaced_memories.iter().copied().collect(),
        };
        let memories = tokio::select! {
            biased;
            () = self.cancellation.cancelled() => return None,
            recalled = source.recall(request) => recalled,
        };
        RecalledMemoriesReading::build(call_id, memories)
    }

    async fn capture_environment(&self, call_id: String) -> Option<Arc<TurnEnvironment>> {
        let source = Arc::clone(self.runtime.clock_source()?);
        let permissions = self.permissions()?;
        let catalogue = self.catalogue(&permissions);
        let request = ClockRequest {
            connection_id: self.connection_id.clone(),
            pool_generation: self
                .runtime
                .pool_generations
                .current_generation(&self.connection_id),
        };
        let clock = tokio::select! {
            biased;
            () = self.cancellation.cancelled() => return None,
            clock = source.capture(request) => clock,
        };
        let environment = TurnEnvironment::capture(&EnvironmentCapture {
            clock: clock.as_ref(),
            modes: &environment_modes(&catalogue),
            call_id,
        });
        Some(Arc::new(environment))
    }

    fn turn_read_summary(&self) -> Option<ReadSummary> {
        if !self.exchange_started {
            return None;
        }
        self.state.transcript.current_read_summary()
    }

    fn finish(&mut self, summary: TurnSummary) -> TurnSummary {
        let read_summary = self.turn_read_summary();
        log_turn(&TurnDiagnostics {
            turn: &self.turn,
            outcome: summary.outcome,
            final_round: summary.final_round,
            reads: read_summary,
        });
        let discarded = self.settle_transcript(summary.outcome);
        let exchange_kept = self.exchange_started && !discarded;
        let commit = TurnCommit {
            key: self.key.clone(),
            turn: self.turn.clone(),
            transcript: self.state.transcript.clone(),
            summary: self.state.summary.clone(),
            context: self.context,
            instructions: self.instructions.committed(exchange_kept),
            pinned_skills: self.state.pinned_skills.clone(),
            surfaced_memories: self.committed_surfaced_memories(exchange_kept),
        };
        if let Err(error) = self.runtime.sessions.commit_turn(commit) {
            tracing::debug!(error = %error, "assistant turn finished after its chat changed");
        }
        self.publish(AssistantEventPayload::TurnFinished {
            outcome: summary.outcome,
            final_round: summary.final_round,
            round_limit: self.limits.round_limit,
            error: summary.error.clone(),
            read_summary,
        });
        summary
    }

    fn settle_transcript(&mut self, outcome: TurnOutcome) -> bool {
        let failed = matches!(outcome, TurnOutcome::Failed | TurnOutcome::SetupRequired);
        let exchange_is_empty = self
            .state
            .transcript
            .current_exchange()
            .is_some_and(|exchange| exchange.turns.is_empty());
        let discard = self.exchange_started && (failed || exchange_is_empty);
        if discard {
            self.state.transcript.pop_exchange();
        }
        discard
    }

    fn committed_surfaced_memories(&self, exchange_kept: bool) -> BTreeSet<i64> {
        let surfaced_now = &self.state.surfaced_memories;
        if exchange_kept {
            return surfaced_now.clone();
        }
        self.surfaced_before_turn
            .intersection(surfaced_now)
            .copied()
            .collect()
    }

    fn known_references(&self) -> BTreeSet<ResultReference> {
        let mut references = self.state.transcript.references();
        references.extend(self.results.references());
        references
    }

    fn permissions(&self) -> Option<PermissionSnapshot> {
        self.runtime.access.permissions(&self.key.chat)
    }

    fn catalogue(&self, permissions: &PermissionSnapshot) -> ToolCatalogue {
        let scope = AvailabilityScope {
            session: &self.key.session,
            chat: &self.key.chat,
            permissions: &permissions.effective,
        };
        self.runtime.capabilities.catalogue(&scope)
    }

    fn budgets(&self, definitions: &[ToolDefinition]) -> ContextBudgets {
        ContextBudgets::derive(&BudgetInput {
            context_window: self.settings.context_window_tokens,
            thinking: self.settings.thinking,
            system_prompt: &self.system_prompt,
            definitions,
        })
    }

    async fn step_round(&mut self, progress: RoundProgress) -> RoundStep {
        let round = progress.round;
        if self.cancellation.is_cancelled() {
            return RoundStep::Finished(
                self.summary(TurnEnding::plain(TurnOutcome::Stopped, round - 1)),
            );
        }
        let Some(permissions) = self.permissions() else {
            let error = Some(CHAT_REMOVED_REASON.to_string());
            return RoundStep::Finished(self.summary(TurnEnding::with_error(
                TurnOutcome::Stopped,
                round - 1,
                error,
            )));
        };
        let catalogue = self.catalogue(&permissions);
        let definitions = catalogue.definitions();
        let plan = ModelRoundPlan {
            round,
            definitions: &definitions,
            phase: ModelPhase::Investigating,
            mute_deltas: false,
        };
        let attempt = self.model_round(&plan).await;
        let output = match self.completed_output(attempt, round) {
            Ok(output) => output,
            Err(finished) => return finished,
        };
        if output.tool_calls.is_empty() {
            return RoundStep::Finished(
                self.record_answer(output, TurnEnding::plain(TurnOutcome::Answered, round)),
            );
        }
        let reads_offered = offers_reads(&catalogue);
        let context = RoundContext {
            round,
            catalogue,
            permissions,
            budgets: self.budgets(&definitions),
            phase: HookPhase::Investigating,
        };
        let decision = self.execute_tool_round(&context, output).await;
        if self.cancellation.is_cancelled() {
            return RoundStep::Finished(
                self.summary(TurnEnding::plain(TurnOutcome::Stopped, round)),
            );
        }
        let review = RoundReview {
            progress,
            decision,
            reads_offered,
        };
        self.after_round(review).await
    }

    fn completed_output(
        &self,
        attempt: ModelAttempt,
        round: usize,
    ) -> Result<RoundOutput, RoundStep> {
        match attempt {
            ModelAttempt::Completed(output) => Ok(output),
            ModelAttempt::Cancelled => Err(RoundStep::Finished(
                self.summary(TurnEnding::plain(TurnOutcome::Stopped, round)),
            )),
            ModelAttempt::Failed(error) => Err(RoundStep::Finished(self.summary(
                TurnEnding::with_error(TurnOutcome::Failed, round, Some(error)),
            ))),
        }
    }

    async fn after_round(&mut self, review: RoundReview) -> RoundStep {
        let RoundReview {
            progress,
            decision,
            reads_offered,
        } = review;
        let round = progress.round;
        if round == progress.round_limit {
            return RoundStep::Finished(
                self.forced_answer(round + 1, TurnOutcome::RoundLimit).await,
            );
        }
        match decision {
            PostRoundDecision::Continue => RoundStep::Continue,
            PostRoundDecision::Notice(text) => {
                self.push_notice(round, text);
                RoundStep::Continue
            }
            PostRoundDecision::Stalled { notices } => {
                let correction = self.ledger.correction(reads_offered);
                let all_notices: Vec<String> = std::iter::once(correction).chain(notices).collect();
                self.push_notice(round, join_notices(&all_notices));
                RoundStep::Continue
            }
            PostRoundDecision::Answer => RoundStep::Finished(
                self.forced_answer(round + 1, TurnOutcome::EvidenceExhausted)
                    .await,
            ),
        }
    }

    fn push_notice(&mut self, round: usize, text: String) {
        self.publish(AssistantEventPayload::HookNotice {
            round,
            text: text.clone(),
        });
        self.state
            .transcript
            .push_turn(TranscriptTurn::UserNotice { text });
    }

    fn record_answer(&mut self, output: RoundOutput, ending: TurnEnding) -> TurnSummary {
        let round = ending.final_round;
        if output.reached_output_limit {
            self.push_answer(output);
            return self.summary(TurnEnding::plain(TurnOutcome::OutputLimit, round));
        }
        if output.text.trim().is_empty() {
            return self.summary(TurnEnding::with_error(
                TurnOutcome::Failed,
                round,
                Some(EMPTY_ANSWER_REASON.to_string()),
            ));
        }
        self.push_answer(output);
        self.summary(ending)
    }

    fn push_answer(&mut self, output: RoundOutput) {
        log_answer(&self.turn, &output.text);
        self.state
            .transcript
            .push_turn(TranscriptTurn::AssistantText {
                thinking: non_empty(output.thinking),
                text: output.text,
            });
    }

    async fn forced_answer(&mut self, final_round: usize, outcome: TurnOutcome) -> TurnSummary {
        self.state.transcript.push_turn(TranscriptTurn::UserNotice {
            text: render_final_answer_notice(&self.ledger.summary()),
        });
        let definitions = self.cache_preserving_definitions();
        let plan = ModelRoundPlan {
            round: final_round,
            definitions: &definitions,
            phase: ModelPhase::FinalAnswer,
            mute_deltas: false,
        };
        match self.model_round(&plan).await {
            ModelAttempt::Completed(output) => {
                self.record_answer(output, TurnEnding::plain(outcome, final_round))
            }
            ModelAttempt::Cancelled => {
                self.summary(TurnEnding::plain(TurnOutcome::Stopped, final_round))
            }
            ModelAttempt::Failed(error) => self.summary(TurnEnding::with_error(
                TurnOutcome::Failed,
                final_round,
                Some(error),
            )),
        }
    }

    fn cache_preserving_definitions(&self) -> Vec<ToolDefinition> {
        let Some(permissions) = self.permissions() else {
            return Vec::new();
        };
        self.catalogue(&permissions).definitions()
    }

    async fn model_round(&mut self, plan: &ModelRoundPlan<'_>) -> ModelAttempt {
        let budgets = self.budgets(plan.definitions);
        if let Some(early) = self.compact(plan, CompactionReason::Budget).await {
            return early;
        }
        self.publish(AssistantEventPayload::ModelWaiting {
            round: plan.round,
            phase: plan.phase,
        });
        let first = self.stream_round(plan, &budgets).await;
        let overflowed =
            matches!(&first, Err(error) if error.kind == ProviderErrorKind::ContextExceeded);
        if !overflowed {
            return model_attempt(first);
        }
        if let Some(early) = self.compact(plan, CompactionReason::ProviderOverflow).await {
            return early;
        }
        let retried = self.stream_round(plan, &budgets).await;
        model_attempt(retried)
    }

    async fn compact(
        &mut self,
        plan: &ModelRoundPlan<'_>,
        reason: CompactionReason,
    ) -> Option<ModelAttempt> {
        let known_references = self.known_references();
        let context = CompactionContext {
            provider: self.provider.as_ref(),
            system_prompt: &self.system_prompt,
            definitions: plan.definitions,
            budgets: self.budgets(plan.definitions),
            estimator: self.context.estimator(),
            known_references: &known_references,
            cancellation: &self.cancellation,
        };
        if !needs_compaction(&context, &self.state, reason) {
            return None;
        }
        self.publish(AssistantEventPayload::CompactionStarted { reason });
        let report = shrink(&context, &mut self.state).await;
        self.apply_compaction_report(&report, reason);
        match report.outcome {
            CompactionOutcome::Ready => None,
            CompactionOutcome::Cancelled => Some(ModelAttempt::Cancelled),
            CompactionOutcome::Failed => Some(ModelAttempt::Failed(
                "The conversation no longer fits the model's context window.".to_string(),
            )),
        }
    }

    fn apply_compaction_report(&mut self, report: &CompactionReport, reason: CompactionReason) {
        if report.evidence_replaced {
            self.hooks.on_evidence_replaced();
        }
        let Some(mode) = report.mode else {
            return;
        };
        let record = CompactionRecord {
            mode,
            reason,
            messages_before: report.messages_before,
            messages_after: report.messages_after,
        };
        self.state.transcript.record_compaction(record);
        self.update_context(self.context.after_compaction(record));
        self.publish(AssistantEventPayload::CompactionFinished(record));
    }

    fn update_context(&mut self, context: ChatContext) {
        self.context = context;
        self.publish(AssistantEventPayload::ContextChanged { context });
    }

    async fn stream_round(
        &mut self,
        plan: &ModelRoundPlan<'_>,
        budgets: &ContextBudgets,
    ) -> Result<RoundOutput, ProviderError> {
        let definitions = plan.definitions;
        let conversation = self
            .state
            .transcript
            .to_conversation(&self.state.conversation_input(&self.system_prompt));
        let uncalibrated_tokens = estimate_request_tokens(&conversation, definitions);
        let estimated_tokens = self.context.estimator().calibrate(uncalibrated_tokens);
        let request = RoundRequest {
            conversation,
            tools: definitions.to_vec(),
            tool_choice: plan.tool_choice(),
            thinking: RoundThinking::AsConfigured,
            max_output_tokens: u32::try_from(budgets.reply_reserve).unwrap_or(u32::MAX),
        };
        let mut sink = DeltaSink::new(self, plan);
        let output = {
            let mut forward_delta = |delta: RoundDelta<'_>| sink.push(delta);
            let provider_round = ProviderRound {
                request: &request,
                cancellation: &self.cancellation,
                on_delta: &mut forward_delta,
            };
            self.provider.stream_round(provider_round).await
        };
        sink.flush();
        let output = output?;
        log_model_output(&self.turn, plan.round, &output);
        let measurement = RoundMeasurement {
            budgets,
            reported_tokens: output.prompt_tokens,
            estimated_tokens,
            uncalibrated_tokens,
        };
        self.update_context(self.context.after_round(&measurement));
        Ok(output)
    }

    fn unique_call_id(&mut self, requested: &str) -> String {
        let mut candidate = requested.to_string();
        while !self.call_ids.insert(candidate.clone()) {
            candidate = CallId::generate().as_str().to_string();
        }
        candidate
    }

    async fn execute_tool_round(
        &mut self,
        context: &RoundContext,
        output: RoundOutput,
    ) -> PostRoundDecision {
        let calls: Vec<NativeToolCall> = output
            .tool_calls
            .into_iter()
            .map(|call| NativeToolCall {
                id: self.unique_call_id(&call.id),
                ..call
            })
            .collect();
        let prepared = self.prepare_calls(context, &calls);
        let call_records = prepared.iter().map(|call| call.record.clone()).collect();
        let executions = prepared
            .into_iter()
            .map(|call| self.settle_call(context, call));
        let settled: Vec<SettledBatch> = futures::future::join_all(executions).await;
        let mut batch: Vec<BatchResult> = Vec::with_capacity(settled.len());
        for item in settled {
            self.review_call(context, &item);
            batch.push(item.result);
        }
        let decision = self.hooks.after_round(&mut batch);
        let results = batch.into_iter().map(|result| result.record).collect();
        self.state.transcript.push_turn(TranscriptTurn::ToolRound {
            thinking: non_empty(output.thinking),
            interim_text: non_empty(output.text),
            calls: call_records,
            results,
        });
        decision
    }

    fn prepare_calls(&self, context: &RoundContext, calls: &[NativeToolCall]) -> Vec<PreparedCall> {
        let mut accepted: Vec<AcceptedCall> = Vec::new();
        let mut prepared = Vec::with_capacity(calls.len());
        for (position, call) in calls.iter().enumerate() {
            let admission = Admission {
                call,
                position,
                earlier_in_round: &accepted,
                phase: context.phase,
            };
            let decision = self.admit(context, &admission);
            let record = ToolCallRecord {
                call_id: call.id.clone(),
                tool: call.name.clone(),
                label: decision.label(),
                target: decision.target(),
                arguments: call.arguments.clone(),
                canonical_key: decision.canonical_key(),
            };
            self.publish(AssistantEventPayload::ToolCallStarted {
                call_id: call.id.clone(),
                round: context.round,
                tool: call.name.clone(),
                label: decision.label(),
                target: decision.target(),
                input: call.arguments.clone(),
            });
            accepted.extend(decision.accepted(&call.name));
            prepared.push(PreparedCall { record, decision });
        }
        prepared
    }

    fn admit(&self, context: &RoundContext, admission: &Admission<'_>) -> CallDecision {
        let call = admission.call;
        let entry = context.catalogue.get(&call.name);
        let safety = self.hooks.screen(&SafetyRequest {
            tool: &call.name,
            kind: entry.map(|found| found.spec.kind),
            arguments: &call.arguments,
        });
        if let PreToolDecision::Deny(reason) = safety {
            return CallDecision::Denied {
                reason,
                input: None,
                reason_code: SAFETY_REASON_CODE,
            };
        }
        let Some(entry) = entry else {
            return CallDecision::Denied {
                reason: format!("Unknown tool {}", call.name),
                input: None,
                reason_code: UNKNOWN_TOOL_REASON_CODE,
            };
        };
        let needs_select = entry.spec.kind.requires_select_permission();
        if needs_select && !context.permissions.effective.allow_select {
            return CallDecision::Denied {
                reason: render_denial(SELECT_OFF_REASON),
                input: None,
                reason_code: READS_OFF_REASON_CODE,
            };
        }
        let scope = AvailabilityScope {
            session: &self.key.session,
            chat: &self.key.chat,
            permissions: &context.permissions.effective,
        };
        let validation = entry.provider.validate(&ValidationRequest {
            tool: &call.name,
            arguments: &call.arguments,
            scope: &scope,
        });
        let input = match validation {
            Ok(input) => input,
            Err(message) => return CallDecision::Invalid { message },
        };
        let admitted = AdmittedCall { call, entry, input };
        self.check_hooks(admitted, admission)
    }

    fn check_hooks(&self, admitted: AdmittedCall<'_>, admission: &Admission<'_>) -> CallDecision {
        let AdmittedCall { call, entry, input } = admitted;
        let candidate = CandidateCall {
            tool: &call.name,
            kind: entry.spec.kind,
            arguments: &call.arguments,
            input: &input,
            position: admission.position,
        };
        let hook_context = PreToolContext {
            transcript: &self.state.transcript,
            earlier_in_round: admission.earlier_in_round,
            limits: &self.limits,
            phase: admission.phase,
        };
        let screening = self.hooks.screen_call(&candidate, &hook_context);
        match screening.decision {
            PreToolDecision::Allow => CallDecision::Run {
                entry: entry.clone(),
                input,
            },
            PreToolDecision::Deny(reason) => CallDecision::Denied {
                reason,
                input: Some(input),
                reason_code: screening.reason_code.unwrap_or(SAFETY_REASON_CODE),
            },
        }
    }

    async fn settle_call(&self, context: &RoundContext, call: PreparedCall) -> SettledBatch {
        let started = Instant::now();
        let PreparedCall { record, decision } = call;
        let reason_code = decision.reason_code();
        let settled = match decision {
            CallDecision::Denied { reason, input, .. } => {
                self.publish(AssistantEventPayload::ToolCallDenied {
                    call_id: record.call_id.clone(),
                    round: context.round,
                    tool: record.tool.clone(),
                    reason: reason.clone(),
                });
                SettledCall {
                    outcome: ToolOutcome::ended(ToolStatus::Denied, reason),
                    input,
                    operation: None,
                }
            }
            CallDecision::Invalid { message } => SettledCall {
                outcome: ToolOutcome::ended(ToolStatus::Failed, message),
                input: None,
                operation: None,
            },
            CallDecision::Run { entry, input } => {
                let run = RunCall {
                    record: &record,
                    entry,
                    input,
                };
                self.dispatch(context, run).await
            }
        };
        let report = CallReport {
            tool: record.tool.clone(),
            arguments: record.arguments.clone(),
            kind: context
                .catalogue
                .get(&record.tool)
                .map(|entry| entry.spec.kind),
            target: settled
                .input
                .as_ref()
                .and_then(|input| input.target.clone()),
            evidence: settled.outcome.evidence.clone(),
            result_count: settled.outcome.result_count,
            elapsed: started.elapsed(),
            reason_code,
        };
        let result = self.record_result(context, SettledRecord { record, settled });
        SettledBatch { result, report }
    }

    fn review_call(&mut self, context: &RoundContext, item: &SettledBatch) {
        let record = &item.result.record;
        let report = &item.report;
        let read = self.ledger.record(&LedgerEntry {
            kind: report.kind,
            status: record.status,
            target: report.target.as_deref(),
            evidence: &report.evidence,
            completeness: record.completeness,
        });
        if let Some(outcome) = read {
            self.state.transcript.record_read(outcome);
        }
        self.track_memory_tool_outcome(report, record.status);
        let new_evidence = item
            .result
            .observation
            .evidence()
            .iter()
            .filter(|key| self.seen_evidence.insert((*key).clone()))
            .count();
        log_call(&CallDiagnostics {
            turn: &self.turn,
            round: context.round,
            call: LoggedCall {
                tool: &report.tool,
                arguments: &report.arguments,
            },
            kind: report.kind,
            status: record.status,
            elapsed: report.elapsed,
            result_count: report.result_count,
            sizes: ResultSizes {
                displayed_bytes: record.content.len(),
                completeness: record.completeness,
            },
            new_evidence,
            reason_code: report.reason_code,
        });
    }

    fn track_memory_tool_outcome(&mut self, report: &CallReport, status: ToolStatus) {
        if status != ToolStatus::Completed {
            return;
        }
        let is_memory_tool = matches!(
            report.kind,
            Some(ToolKind::MemoryRead | ToolKind::MemoryWrite)
        );
        if !is_memory_tool {
            return;
        }
        for key in &report.evidence {
            self.apply_memory_evidence(key);
        }
        if report.kind == Some(ToolKind::MemoryWrite) {
            self.state.transcript.invalidate_memory_reads();
        }
    }

    fn apply_memory_evidence(&mut self, key: &str) {
        if let Some(id) = key
            .strip_prefix("memory:")
            .and_then(|raw| raw.parse::<i64>().ok())
        {
            self.state.surfaced_memories.insert(id);
            return;
        }
        if let Some(id) = key
            .strip_prefix("memory-deleted:")
            .and_then(|raw| raw.parse::<i64>().ok())
        {
            self.state.surfaced_memories.remove(&id);
        }
    }

    async fn dispatch(&self, context: &RoundContext, run: RunCall<'_>) -> SettledCall {
        let RunCall {
            record,
            entry,
            input,
        } = run;
        let access = AccessWatch::new(Arc::clone(&self.runtime.access), self.key.chat.clone());
        let still_permitted = access.current().is_some_and(|current| {
            let needs_select = entry.spec.kind.requires_select_permission();
            !needs_select || current.effective.allow_select
        });
        if !still_permitted {
            return SettledCall {
                outcome: ToolOutcome::ended(ToolStatus::Invalidated, ACCESS_CHANGED_REASON),
                input: Some(input),
                operation: None,
            };
        }
        let identity = CallIdentity {
            session: self.key.session.clone(),
            connection_id: self.connection_id.clone(),
            chat: self.key.chat.clone(),
            turn: self.turn.clone(),
            call: CallId::from_text(&record.call_id),
            pool_generation: self
                .runtime
                .pool_generations
                .current_generation(&self.connection_id),
        };
        let events = ToolEventPublisher::new(ToolEventParts {
            publisher: self.runtime.events.clone(),
            operations: Arc::clone(&self.runtime.operations),
            identity: identity.clone(),
            environment: self.environment.clone(),
        });
        let invocation = ToolInvocation {
            events: events.clone(),
            identity,
            tool: record.tool.clone(),
            kind: entry.spec.kind,
            input: input.clone(),
            permissions: context.permissions,
            access,
            cancellation: self.cancellation.child_token(),
            budget: RemainingBudget {
                max_result_bytes: context.budgets.per_tool_result_bytes,
            },
            results: self.results.clone(),
            approvals: self.runtime.approvals.clone(),
        };
        let outcome = entry.provider.execute(invocation).await;
        SettledCall {
            outcome,
            input: Some(input),
            operation: events.take_recorded_operation(),
        }
    }

    fn record_result(&self, context: &RoundContext, finished: SettledRecord) -> BatchResult {
        let SettledRecord { record, settled } = finished;
        let SettledCall {
            outcome,
            input,
            operation,
        } = settled;
        let kind = context
            .catalogue
            .get(&record.tool)
            .map(|entry| entry.spec.kind);
        let recorded = self.recorded_payload(
            &PayloadSource {
                tool: &record.tool,
                kind,
            },
            &outcome.payload,
        );
        let content = render_tool_message(
            outcome.status,
            outcome.message.as_deref(),
            recorded.as_ref(),
        );
        self.publish(AssistantEventPayload::ToolCallFinished(ToolCallFinished {
            call_id: record.call_id.clone(),
            round: context.round,
            status: outcome.status,
            message: outcome.message.clone(),
            result: recorded.clone(),
        }));
        let observation = Observation::from_call(&ObservedCall {
            tool: &record.tool,
            kind,
            input: input.as_ref(),
            outcome: &outcome,
        });
        let result = ToolResultRecord {
            call_id: record.call_id,
            tool: record.tool,
            canonical_key: input.map(|validated| validated.canonical_key),
            status: outcome.status,
            content,
            message: outcome.message,
            operation,
            reference: recorded
                .as_ref()
                .and_then(|result| result.reference.clone()),
            completeness: recorded
                .as_ref()
                .map_or(Completeness::Complete, |result| result.completeness),
            intact: outcome.status == ToolStatus::Completed,
        };
        BatchResult {
            record: result,
            observation,
        }
    }

    fn recorded_payload(
        &self,
        source: &PayloadSource<'_>,
        payload: &ToolPayload,
    ) -> Option<RecordedResult> {
        match payload {
            ToolPayload::Empty => None,
            ToolPayload::Recorded(recorded) => Some(recorded.clone()),
            ToolPayload::Text(text) => Some(self.results.store_text(StoreText {
                source: ResultSource::tool(source.tool),
                text: &text.text,
                completeness: text.completeness,
                retention: retention_for(source.kind),
            })),
        }
    }
}

struct PayloadSource<'a> {
    tool: &'a str,
    kind: Option<ToolKind>,
}

fn retention_for(kind: Option<ToolKind>) -> Retention {
    match kind {
        Some(ToolKind::Skill) => Retention::Inline,
        _ => Retention::StoreWhenLarge,
    }
}

fn model_attempt(result: Result<RoundOutput, ProviderError>) -> ModelAttempt {
    match result {
        Ok(output) => ModelAttempt::Completed(output),
        Err(error) if error.kind == ProviderErrorKind::Cancelled => ModelAttempt::Cancelled,
        Err(error) => {
            tracing::warn!(kind = ?error.kind, "assistant model round failed");
            ModelAttempt::Failed(error.detail)
        }
    }
}

fn non_empty(text: String) -> Option<String> {
    Some(text).filter(|value| !value.is_empty())
}

fn non_empty_trimmed(text: String) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.to_string())
}

enum DeltaSink<'a> {
    Forward(DeltaCoalescer<'a>),
    Muted,
}

impl<'a> DeltaSink<'a> {
    fn new(runner: &'a TurnRunner, plan: &ModelRoundPlan<'_>) -> Self {
        if plan.mute_deltas {
            return Self::Muted;
        }
        Self::Forward(DeltaCoalescer::new(runner, plan.round))
    }

    fn push(&mut self, delta: RoundDelta<'_>) {
        if let Self::Forward(coalescer) = self {
            coalescer.push(delta);
        }
    }

    fn flush(&mut self) {
        if let Self::Forward(coalescer) = self {
            coalescer.flush();
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum DeltaKind {
    Text,
    Thinking,
}

struct DeltaCoalescer<'a> {
    runner: &'a TurnRunner,
    round: usize,
    kind: Option<DeltaKind>,
    buffer: String,
    last_flush: Instant,
}

impl<'a> DeltaCoalescer<'a> {
    fn new(runner: &'a TurnRunner, round: usize) -> Self {
        Self {
            runner,
            round,
            kind: None,
            buffer: String::new(),
            last_flush: Instant::now(),
        }
    }

    fn push(&mut self, delta: RoundDelta<'_>) {
        let (kind, text) = match delta {
            RoundDelta::Text(text) => (DeltaKind::Text, text),
            RoundDelta::Thinking(text) => (DeltaKind::Thinking, text),
        };
        if text.is_empty() {
            return;
        }
        if self.kind.is_some_and(|pending| pending != kind) {
            self.flush();
        }
        if self.kind.is_none() {
            self.kind = Some(kind);
            self.last_flush = Instant::now();
        }
        self.buffer.push_str(text);
        let should_flush = self.buffer.len() >= DELTA_COALESCE_MAX_BYTES
            || self.last_flush.elapsed() >= DELTA_COALESCE_WINDOW;
        if should_flush {
            self.flush();
        }
    }

    fn flush(&mut self) {
        let Some(kind) = self.kind.take() else {
            return;
        };
        let text = std::mem::take(&mut self.buffer);
        self.last_flush = Instant::now();
        if text.is_empty() {
            return;
        }
        self.runner
            .publish(coalesced_payload(self.round, kind, text));
    }
}

fn coalesced_payload(round: usize, kind: DeltaKind, text: String) -> AssistantEventPayload {
    match kind {
        DeltaKind::Text => AssistantEventPayload::TextDelta { round, text },
        DeltaKind::Thinking => AssistantEventPayload::ThinkingDelta { round, text },
    }
}

struct RoundContext {
    round: usize,
    catalogue: ToolCatalogue,
    permissions: PermissionSnapshot,
    budgets: ContextBudgets,
    phase: HookPhase,
}

struct TurnEndRun {
    hook: &'static str,
    prompt: TurnEndPrompt,
    review_round: usize,
    catalogue: ToolCatalogue,
    permissions: PermissionSnapshot,
}

struct Admission<'a> {
    call: &'a NativeToolCall,
    position: usize,
    earlier_in_round: &'a [AcceptedCall],
    phase: HookPhase,
}

enum CallDecision {
    Run {
        entry: CatalogueEntry,
        input: ValidatedInput,
    },
    Denied {
        reason: String,
        input: Option<ValidatedInput>,
        reason_code: &'static str,
    },
    Invalid {
        message: String,
    },
}

impl CallDecision {
    fn reason_code(&self) -> Option<&'static str> {
        match self {
            Self::Denied { reason_code, .. } => Some(reason_code),
            Self::Run { .. } | Self::Invalid { .. } => None,
        }
    }

    fn input(&self) -> Option<&ValidatedInput> {
        match self {
            Self::Run { input, .. } => Some(input),
            Self::Denied { input, .. } => input.as_ref(),
            Self::Invalid { .. } => None,
        }
    }

    fn canonical_key(&self) -> Option<String> {
        self.input().map(|input| input.canonical_key.clone())
    }

    fn target(&self) -> Option<String> {
        self.input().and_then(|input| input.target.clone())
    }

    fn label(&self) -> Option<String> {
        self.input().and_then(|input| input.label.clone())
    }

    fn accepted(&self, tool: &str) -> Option<AcceptedCall> {
        let Self::Run { input, .. } = self else {
            return None;
        };
        Some(AcceptedCall {
            tool: tool.to_string(),
            canonical_key: input.canonical_key.clone(),
        })
    }
}

struct PreparedCall {
    record: ToolCallRecord,
    decision: CallDecision,
}

struct SettledRecord {
    record: ToolCallRecord,
    settled: SettledCall,
}

struct TurnEnding {
    outcome: TurnOutcome,
    final_round: usize,
    error: Option<String>,
}

impl TurnEnding {
    fn plain(outcome: TurnOutcome, final_round: usize) -> Self {
        Self {
            outcome,
            final_round,
            error: None,
        }
    }

    fn with_error(outcome: TurnOutcome, final_round: usize, error: Option<String>) -> Self {
        Self {
            outcome,
            final_round,
            error,
        }
    }
}

struct SettledCall {
    outcome: ToolOutcome,
    input: Option<ValidatedInput>,
    operation: Option<OperationRecord>,
}

struct CallReport {
    tool: String,
    arguments: Value,
    kind: Option<ToolKind>,
    target: Option<String>,
    evidence: Vec<String>,
    result_count: Option<usize>,
    elapsed: Duration,
    reason_code: Option<&'static str>,
}

struct SettledBatch {
    result: BatchResult,
    report: CallReport,
}

struct RoundReview {
    progress: RoundProgress,
    decision: PostRoundDecision,
    reads_offered: bool,
}

fn offers_reads(catalogue: &ToolCatalogue) -> bool {
    catalogue.kinds().any(|kind| kind == ToolKind::DatabaseRead)
}

fn environment_modes(catalogue: &ToolCatalogue) -> EnvironmentModes {
    let schema_search = catalogue.entries_of_kind(ToolKind::SchemaSearch).collect();
    EnvironmentModes {
        data_reads: offers_reads(catalogue),
        schema_search,
    }
}

#[derive(Clone, Copy)]
struct RoundProgress {
    round: usize,
    round_limit: usize,
}

struct ModelRoundPlan<'a> {
    round: usize,
    definitions: &'a [ToolDefinition],
    phase: ModelPhase,
    mute_deltas: bool,
}

impl ModelRoundPlan<'_> {
    fn tool_choice(&self) -> ToolChoice {
        match self.phase {
            ModelPhase::Investigating | ModelPhase::ReviewingMemories => ToolChoice::Auto,
            ModelPhase::FinalAnswer => ToolChoice::None,
        }
    }
}

struct AdmittedCall<'a> {
    call: &'a NativeToolCall,
    entry: &'a CatalogueEntry,
    input: ValidatedInput,
}

struct RunCall<'a> {
    record: &'a ToolCallRecord,
    entry: CatalogueEntry,
    input: ValidatedInput,
}
