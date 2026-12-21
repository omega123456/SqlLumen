import type {
  ApprovalSnapshot,
  ChatSnapshot,
  CompactionRecord,
  Exchange,
  OperationRecord,
  OperationSnapshot,
  ReadSummary,
  RecalledMemory,
  RecordedResult,
  ScopeLabel,
  ToolCallRecord,
  ToolResultRecord,
  TranscriptTurn,
  TurnEndRecord,
} from '../../lib/ai-commands'
import {
  evidenceKey,
  type FinishedOperation,
  type LiveEntry,
  type WaitingPhase,
} from '../../stores/ai-store/sessions'
import {
  finishedReviewEntries,
  keepsReviewAfterFinish,
  liveCallOperations,
  reviewEntries,
  takeToolReview,
  unmatchedLiveCallEntries,
  type ChatLiveSource,
  withLiveCall,
} from './chat-timeline-reviews'
import { inputFields, toolCallKind, type EvidenceItem } from './tool-evidence-model'
import { groupStepRuns, type StepGroupEntry } from './step-groups'
import {
  isHiddenTurnEndDenial,
  liveAssistant,
  liveToolRounds,
  modelIndicators,
  modelProjection,
  type LiveEntryContext,
} from './chat-live-assistant'
import { isAssistantScope } from '../../lib/assistant-scope-display'

export const LOAD_SKILL_TOOL = 'load_skill'

export type SkillRunner = 'you' | 'assistant'

export interface SkillRun {
  name: string
  scope: ScopeLabel | null
  body: string
  by: SkillRunner
}

export type TimelineEntry =
  | { kind: 'user'; key: string; text: string; skill?: string }
  | { kind: 'skillRun'; key: string; run: SkillRun }
  | { kind: 'recalledMemories'; key: string; memories: RecalledMemory[] }
  | { kind: 'instructionsUpdate'; key: string; scopes: ScopeLabel[] }
  | AssistantEntry
  | { kind: 'evidence'; key: string; round: number; item: EvidenceItem }
  | StepGroupEntry
  | { kind: 'readSummary'; key: string; summary: ReadSummary }
  | { kind: 'notice'; key: string; round: number; text: string }
  | { kind: 'compaction'; key: string; record: CompactionRecord; summary: string | null }
  | {
      kind: 'review'
      key: string
      approval: ApprovalSnapshot | null
      operation: OperationSnapshot | null
      finished: FinishedOperation | null
      stateSince: number | null
    }
  | { kind: 'waiting'; key: string; phase: WaitingPhase | null }

export interface AssistantEntry {
  kind: 'assistant'
  key: string
  round: number
  role: 'prologue' | 'answer'
  text: string
  thinking: string
  streaming: boolean
  provisional?: boolean
}

type EvidenceLookup = Record<string, RecordedResult>

interface RoundContext {
  chatId: string
  evidence: EvidenceLookup
  keyPrefix: string
  round: number
}

function evidenceForCall(
  call: ToolCallRecord,
  result: ToolResultRecord | undefined,
  context: RoundContext
): EvidenceItem {
  return {
    callId: call.callId,
    tool: call.tool,
    label: call.label ?? null,
    target: call.target ?? null,
    input: call.arguments,
    state: result?.status ?? 'cancelled',
    message: result?.message ?? null,
    result: context.evidence[evidenceKey(context.chatId, call.callId)] ?? null,
  }
}

function committedOperationSnapshot(
  callId: string,
  chatId: string,
  operation: OperationRecord
): OperationSnapshot {
  return {
    operationId: operation.operationId,
    identity: {
      session: '',
      connectionId: '',
      chat: chatId,
      turn: '',
      call: callId,
      poolGeneration: null,
    },
    details: operation.details,
    state: { state: 'running' },
  }
}

function committedReviewForCall(
  call: ToolCallRecord,
  result: ToolResultRecord | undefined,
  context: RoundContext
): TimelineEntry | null {
  const operation = result?.operation
  if (!operation) return null
  if (!keepsReviewAfterFinish(operation.details)) return null
  const snapshot = committedOperationSnapshot(call.callId, context.chatId, operation)
  return {
    kind: 'review',
    key: `${context.keyPrefix}-${call.callId}-review`,
    approval: null,
    operation: snapshot,
    finished: { operation: snapshot, terminal: operation.terminal, metrics: operation.metrics },
    stateSince: null,
  }
}

export function userSkillQuestion(name: string): string {
  return `Use the /${name} skill.`
}

interface SkillLoad {
  input: unknown
  label: string | null
  target: string | null
  body: string | null
}

function scopeOf(load: SkillLoad): ScopeLabel | null {
  if (!isAssistantScope(load.target)) return null
  return { scope: load.target, ownerLabel: load.label ?? '' }
}

export function assistantSkillRun(load: SkillLoad): SkillRun | null {
  const { name } = inputFields(load.input)
  if (name === null) return null
  if (load.body === null) return null
  return { name: name, scope: scopeOf(load), body: load.body, by: 'assistant' }
}

function committedSkillLoad(
  call: ToolCallRecord,
  result: ToolResultRecord | undefined
): SkillRun | null {
  if (call.tool !== LOAD_SKILL_TOOL) return null
  if (result?.status !== 'completed') return null
  return assistantSkillRun({
    input: call.arguments,
    label: call.label ?? null,
    target: call.target ?? null,
    body: result.content,
  })
}

function callEntriesFor(
  call: ToolCallRecord,
  result: ToolResultRecord | undefined,
  context: RoundContext
): TimelineEntry[] {
  const key = `${context.keyPrefix}-${call.callId}`
  const skillRun = committedSkillLoad(call, result)
  if (skillRun) return [{ kind: 'skillRun', key: key, run: skillRun }]
  const entries: TimelineEntry[] = [
    {
      kind: 'evidence',
      key: key,
      round: context.round,
      item: evidenceForCall(call, result, context),
    },
  ]
  const review = committedReviewForCall(call, result, context)
  if (review) entries.push(review)
  return entries
}

type TurnConverter = (turn: TranscriptTurn, context: RoundContext) => TimelineEntry[]

const TURN_CONVERTERS: Record<TranscriptTurn['kind'], TurnConverter> = {
  toolRound: (turn, context) => {
    if (turn.kind !== 'toolRound') return []
    const thinking = turn.thinking ?? ''
    const interimText = turn.interimText ?? ''
    const hasPrologue = thinking !== '' || interimText !== ''
    const prologue: TimelineEntry[] = hasPrologue
      ? [
          {
            kind: 'assistant',
            key: `${context.keyPrefix}-interim`,
            round: context.round,
            role: 'prologue',
            text: interimText,
            thinking: thinking,
            streaming: false,
          },
        ]
      : []
    const callEntries = turn.calls.flatMap((call) => {
      const result = turn.results.find((candidate) => candidate.callId === call.callId)
      return callEntriesFor(call, result, context)
    })
    return [...prologue, ...callEntries]
  },
  assistantText: (turn, context) =>
    turn.kind === 'assistantText'
      ? [
          {
            kind: 'assistant',
            key: context.keyPrefix,
            round: context.round,
            role: 'answer',
            text: turn.text,
            thinking: turn.thinking ?? '',
            streaming: false,
          },
        ]
      : [],
  userNotice: (turn, context) =>
    turn.kind === 'userNotice'
      ? [{ kind: 'notice', key: context.keyPrefix, round: context.round, text: turn.text }]
      : [],
}

interface CompactionMarkerSource {
  exchange: Exchange
  key: string
  summary: string | null
}

function compactionMarker({ exchange, key, summary }: CompactionMarkerSource): TimelineEntry[] {
  if (!exchange.compaction) return []
  return [{ kind: 'compaction', key: key, record: exchange.compaction, summary: summary }]
}

function isSummarisedExchange(exchange: Exchange): boolean {
  return exchange.compaction?.mode === 'summarised'
}

function newestSummarisedExchangeIndex(exchanges: Exchange[]): number {
  return exchanges.map(isSummarisedExchange).lastIndexOf(true)
}

function userEntry(key: string, exchange: Pick<Exchange, 'question' | 'skill'>): TimelineEntry {
  const skill = exchange.skill
  if (!skill) return { kind: 'user', key: key, text: exchange.question }
  const isDefaultQuestion = exchange.question === userSkillQuestion(skill.name)
  const text = isDefaultQuestion ? '' : exchange.question
  return { kind: 'user', key: key, text: text, skill: skill.name }
}

function userSkillRun(key: string, exchange: Pick<Exchange, 'skill'>): TimelineEntry[] {
  const skill = exchange.skill
  if (!skill) return []
  const run: SkillRun = { name: skill.name, scope: skill.scope, body: skill.content, by: 'you' }
  return [{ kind: 'skillRun', key: `${key}-skill`, run: run }]
}

function instructionsMarker(key: string, exchange: Exchange): TimelineEntry[] {
  const update = exchange.instructionsUpdate
  if (!update) return []
  return [{ kind: 'instructionsUpdate', key: `${key}-instructions`, scopes: update.scopes }]
}

function recalledMemoriesEntry(
  key: string,
  memories: RecalledMemory[] | undefined
): TimelineEntry[] {
  if (!memories) return []
  if (memories.length === 0) return []
  return [{ kind: 'recalledMemories', key: `${key}-recalled-memories`, memories: memories }]
}

function turnEndEntries(
  turnEnd: TurnEndRecord | undefined,
  context: RoundContext
): TimelineEntry[] {
  const hasCalls = turnEnd !== undefined && turnEnd.calls.length > 0
  if (!hasCalls) return []
  return turnEnd.calls.flatMap((call) => {
    const result = turnEnd.results.find((candidate) => candidate.callId === call.callId)
    const hiddenDenied = result?.status === 'denied' && toolCallKind(call.tool) !== 'memory'
    if (hiddenDenied) return []
    return callEntriesFor(call, result, context)
  })
}

export function committedEntries(chat: ChatSnapshot, evidence: EvidenceLookup): TimelineEntry[] {
  const summarisedIndex = newestSummarisedExchangeIndex(chat.transcript.exchanges)
  const entries = chat.transcript.exchanges.flatMap((exchange, exchangeIndex) => {
    const question = userEntry(`exchange-${exchangeIndex}`, exchange)
    const marker = compactionMarker({
      exchange: exchange,
      key: `${question.key}-compaction`,
      summary: exchangeIndex === summarisedIndex ? chat.summary : null,
    })
    const turns = exchange.turns.flatMap((turn, turnIndex) =>
      TURN_CONVERTERS[turn.kind](turn, {
        chatId: chat.chat,
        evidence: evidence,
        keyPrefix: `exchange-${exchangeIndex}-turn-${turnIndex}`,
        round: turnIndex,
      })
    )
    turns.push(
      ...turnEndEntries(exchange.turnEnd, {
        chatId: chat.chat,
        evidence: evidence,
        keyPrefix: `exchange-${exchangeIndex}-turn-end`,
        round: exchange.turns.length,
      })
    )
    if (exchange.readSummary) {
      turns.push({
        kind: 'readSummary',
        key: `${question.key}-reads`,
        summary: exchange.readSummary,
      })
    }
    return [
      ...instructionsMarker(question.key, exchange),
      question,
      ...marker,
      ...userSkillRun(question.key, exchange),
      ...recalledMemoriesEntry(question.key, exchange.recalledMemories?.memories),
      ...turns,
    ]
  })
  return groupStepRuns(entries, null)
}

function liveSkillRun(entry: Extract<LiveEntry, { kind: 'tool' }>): SkillRun | null {
  const { call } = entry
  if (call.tool !== LOAD_SKILL_TOOL) return null
  if (call.state !== 'completed') return null
  return assistantSkillRun({
    input: call.input,
    label: call.label,
    target: call.target,
    body: call.result?.inlineText ?? null,
  })
}

function liveEntry(entry: LiveEntry, key: string, context: LiveEntryContext): TimelineEntry {
  if (entry.kind === 'tool') {
    const skillRun = liveSkillRun(entry)
    if (skillRun) return { kind: 'skillRun', key: key, run: skillRun }
    return { kind: 'evidence', key: key, round: entry.round, item: entry.call }
  }
  if (entry.kind === 'notice') {
    return { kind: 'notice', key: key, round: entry.round, text: entry.text }
  }
  if (entry.kind === 'compaction') {
    return { kind: 'compaction', key: key, record: entry.record, summary: null }
  }
  return liveAssistant(entry, key, context)
}

export function liveEntries(source: ChatLiveSource): TimelineEntry[] {
  const live = source.liveTurn
  const pending = reviewEntries(source)
  const liveCalls = liveCallOperations(source)
  if (!live) return [...pending, ...unmatchedLiveCallEntries(liveCalls)]
  const finished = finishedReviewEntries(source.finishedOperations, live)
  const reviews = new Map([...finished, ...pending].map((review) => [review.key, review]))
  const question: TimelineEntry[] = live.question
    ? [
        userEntry('live-question', live),
        ...userSkillRun('live-question', live),
        ...recalledMemoriesEntry('live-question', live.recalledMemories),
      ]
    : []
  const entries: TimelineEntry[] = []
  const hasPendingOperation = pending.length > 0 || liveCalls.size > 0
  const { waiting, streaming } = modelIndicators(live, hasPendingOperation)
  const { investigatingRound, groupContext } = modelProjection(live)
  const toolRounds = liveToolRounds(live.entries)
  for (const [index, entry] of live.entries.entries()) {
    if (isHiddenTurnEndDenial(entry, live.modelRound)) continue
    const active = streaming && index === live.entries.length - 1
    const timelineEntry = liveEntry(entry, `live-${index}`, {
      streaming: active,
      toolRounds: toolRounds,
      investigatingRound: investigatingRound,
    })
    entries.push(withLiveCall(timelineEntry, liveCalls))
    const review = takeToolReview(entry, reviews)
    if (review) entries.push(review)
  }
  entries.push(...unmatchedLiveCallEntries(liveCalls))
  const restoredReviews = reviews.values()
  if (live.readSummary) {
    entries.push({ kind: 'readSummary', key: 'live-reads', summary: live.readSummary })
  }
  if (waiting) entries.push({ kind: 'waiting', key: 'live-waiting', phase: live.phase })
  return groupStepRuns([...question, ...restoredReviews, ...entries], groupContext)
}
