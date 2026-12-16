import type {
  ApprovalSnapshot,
  ChatSnapshot,
  CompactionRecord,
  Exchange,
  OperationDetails,
  OperationRecord,
  OperationSnapshot,
  ReadSummary,
  RecalledMemory,
  RecordedResult,
  ScopeLabel,
  ToolCallRecord,
  ToolResultRecord,
  TranscriptTurn,
} from '../../lib/ai-commands'
import {
  evidenceKey,
  type FinishedOperation,
  type LiveEntry,
  type LiveTurn,
  type OperationStateSince,
  type WaitingPhase,
} from '../../stores/ai-store/sessions'
import { inputFields, type EvidenceItem } from './tool-evidence-model'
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
  | { kind: 'assistant'; key: string; text: string; thinking: string; streaming: boolean }
  | { kind: 'evidence'; key: string; item: EvidenceItem }
  | { kind: 'readSummary'; key: string; summary: ReadSummary }
  | { kind: 'notice'; key: string; text: string }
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

type EvidenceLookup = Record<string, RecordedResult>

interface RoundContext {
  chatId: string
  evidence: EvidenceLookup
  keyPrefix: string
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

function keepsReviewAfterFinish(details: OperationDetails): boolean {
  return details.kind === 'query'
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
    finished: { operation: snapshot, terminal: operation.terminal },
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
    { kind: 'evidence', key: key, item: evidenceForCall(call, result, context) },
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
            text: turn.text,
            thinking: turn.thinking ?? '',
            streaming: false,
          },
        ]
      : [],
  userNotice: (turn, context) =>
    turn.kind === 'userNotice' ? [{ kind: 'notice', key: context.keyPrefix, text: turn.text }] : [],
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

export function committedEntries(chat: ChatSnapshot, evidence: EvidenceLookup): TimelineEntry[] {
  const summarisedIndex = newestSummarisedExchangeIndex(chat.transcript.exchanges)
  return chat.transcript.exchanges.flatMap((exchange, exchangeIndex) => {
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

function liveEntry(entry: LiveEntry, index: number, streaming: boolean): TimelineEntry {
  const key = `live-${index}`
  if (entry.kind === 'tool') {
    const skillRun = liveSkillRun(entry)
    if (skillRun) return { kind: 'skillRun', key: key, run: skillRun }
    return { kind: 'evidence', key: key, item: entry.call }
  }
  if (entry.kind === 'notice') return { kind: 'notice', key: key, text: entry.text }
  if (entry.kind === 'compaction') {
    return { kind: 'compaction', key: key, record: entry.record, summary: null }
  }
  if (entry.kind === 'thinking') {
    return { kind: 'assistant', key: key, text: '', thinking: entry.text, streaming: streaming }
  }
  return { kind: 'assistant', key: key, text: entry.text, thinking: '', streaming: streaming }
}

export interface ChatLiveSource {
  liveTurn: LiveTurn | undefined
  approvals: ApprovalSnapshot[]
  operations: OperationSnapshot[]
  operationsSince: Record<string, OperationStateSince>
  finishedOperations: FinishedOperation[]
}

function takeToolReview(entry: LiveEntry, reviews: Map<string, TimelineEntry>) {
  if (entry.kind !== 'tool') return undefined
  const key = reviewKey(entry.call.callId)
  const review = reviews.get(key)
  reviews.delete(key)
  return review
}

function modelIndicators(live: LiveTurn, pending: TimelineEntry[]) {
  const inactive = live.readSummary !== undefined || pending.length > 0
  if (inactive) return { waiting: false, streaming: false }
  const waiting = live.phase !== null || live.entries.length === 0
  return { waiting: waiting, streaming: !waiting }
}

export function liveEntries(source: ChatLiveSource): TimelineEntry[] {
  const live = source.liveTurn
  const pending = reviewEntries(source)
  if (!live) return pending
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
  const { waiting, streaming } = modelIndicators(live, pending)
  for (const [index, entry] of live.entries.entries()) {
    const active = streaming && index === live.entries.length - 1
    entries.push(liveEntry(entry, index, active))
    const review = takeToolReview(entry, reviews)
    if (review) entries.push(review)
  }
  const restoredReviews = reviews.values()
  if (live.readSummary) {
    entries.push({ kind: 'readSummary', key: 'live-reads', summary: live.readSummary })
  }
  if (waiting) entries.push({ kind: 'waiting', key: 'live-waiting', phase: live.phase })
  return [...question, ...restoredReviews, ...entries]
}

function reviewKey(callId: string): string {
  return `review-${callId}`
}

type ReviewSource = Pick<ChatLiveSource, 'approvals' | 'operations' | 'operationsSince'>

function reviewEntries({ approvals, operations, operationsSince }: ReviewSource): TimelineEntry[] {
  const reviewedCalls = new Set(operations.map((operation) => operation.identity.call))
  const operationReviews: TimelineEntry[] = operations.map((operation) => ({
    kind: 'review',
    key: reviewKey(operation.identity.call),
    approval:
      approvals.find((approval) => approval.request.identity.call === operation.identity.call) ??
      null,
    operation: operation,
    finished: null,
    stateSince: operationsSince[operation.operationId]?.since ?? null,
  }))
  const approvalReviews: TimelineEntry[] = approvals
    .filter((approval) => !reviewedCalls.has(approval.request.identity.call))
    .map((approval) => ({
      kind: 'review',
      key: reviewKey(approval.request.identity.call),
      approval: approval,
      operation: null,
      finished: null,
      stateSince: null,
    }))
  return [...operationReviews, ...approvalReviews]
}

function finishedReviewEntries(
  finishedOperations: FinishedOperation[],
  live: LiveTurn
): TimelineEntry[] {
  return finishedOperations
    .filter((finished) => finished.operation.identity.turn === live.turnId)
    .filter((finished) => keepsReviewAfterFinish(finished.operation.details))
    .map((finished) => ({
      kind: 'review',
      key: reviewKey(finished.operation.identity.call),
      approval: null,
      operation: finished.operation,
      finished: finished,
      stateSince: null,
    }))
}
