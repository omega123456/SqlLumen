import type {
  ApprovalSnapshot,
  ChatSnapshot,
  ModelPhase,
  OperationSnapshot,
  ReadSummary,
  RecordedResult,
  ToolCallRecord,
  ToolResultRecord,
  TranscriptTurn,
} from '../../lib/ai-commands'
import {
  evidenceKey,
  type AssistantStoreState,
  type FinishedOperation,
  type LiveEntry,
  type LiveTurn,
} from '../../stores/ai-store/sessions'
import type { EvidenceItem } from './tool-evidence-model'

export type TimelineEntry =
  | { kind: 'user'; key: string; text: string }
  | { kind: 'assistant'; key: string; text: string; thinking: string; streaming: boolean }
  | { kind: 'evidence'; key: string; item: EvidenceItem }
  | { kind: 'readSummary'; key: string; summary: ReadSummary }
  | { kind: 'notice'; key: string; text: string }
  | {
      kind: 'review'
      key: string
      approval: ApprovalSnapshot | null
      operation: OperationSnapshot | null
      finished: FinishedOperation | null
      stateSince: number | null
    }
  | { kind: 'waiting'; key: string; phase: ModelPhase | null }

type EvidenceLookup = Record<string, RecordedResult>

interface RoundContext {
  chatId: string
  evidence: EvidenceLookup
  keyPrefix: string
}

function evidenceForCall(
  call: ToolCallRecord,
  results: ToolResultRecord[],
  context: RoundContext
): EvidenceItem {
  const result = results.find((candidate) => candidate.callId === call.callId)
  return {
    callId: call.callId,
    tool: call.tool,
    input: call.arguments,
    state: result?.status ?? 'cancelled',
    message: null,
    result: context.evidence[evidenceKey(context.chatId, call.callId)] ?? null,
  }
}

type TurnConverter = (turn: TranscriptTurn, context: RoundContext) => TimelineEntry[]

const TURN_CONVERTERS: Record<TranscriptTurn['kind'], TurnConverter> = {
  toolRound: (turn, context) => {
    if (turn.kind !== 'toolRound') return []
    const interim: TimelineEntry[] = turn.interimText
      ? [
          {
            kind: 'assistant',
            key: `${context.keyPrefix}-interim`,
            text: turn.interimText,
            thinking: '',
            streaming: false,
          },
        ]
      : []
    const calls = turn.calls.map((call) => ({
      kind: 'evidence' as const,
      key: `${context.keyPrefix}-${call.callId}`,
      item: evidenceForCall(call, turn.results, context),
    }))
    return [...interim, ...calls]
  },
  assistantText: (turn, context) =>
    turn.kind === 'assistantText'
      ? [
          {
            kind: 'assistant',
            key: context.keyPrefix,
            text: turn.text,
            thinking: '',
            streaming: false,
          },
        ]
      : [],
  userNotice: (turn, context) =>
    turn.kind === 'userNotice' ? [{ kind: 'notice', key: context.keyPrefix, text: turn.text }] : [],
}

export function committedEntries(chat: ChatSnapshot, evidence: EvidenceLookup): TimelineEntry[] {
  return chat.transcript.exchanges.flatMap((exchange, exchangeIndex) => {
    const question: TimelineEntry = {
      kind: 'user',
      key: `exchange-${exchangeIndex}`,
      text: exchange.question,
    }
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
    return [question, ...turns]
  })
}

function liveEntry(entry: LiveEntry, index: number, streaming: boolean): TimelineEntry {
  const key = `live-${index}`
  if (entry.kind === 'tool') {
    return { kind: 'evidence', key: key, item: entry.call }
  }
  if (entry.kind === 'notice') return { kind: 'notice', key: key, text: entry.text }
  if (entry.kind === 'thinking') {
    return { kind: 'assistant', key: key, text: '', thinking: entry.text, streaming: streaming }
  }
  return { kind: 'assistant', key: key, text: entry.text, thinking: '', streaming: streaming }
}

type LiveSource = ReviewSource & Pick<AssistantStoreState, 'liveTurns' | 'finishedOperations'>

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

export function liveEntries(state: LiveSource, chatId: string): TimelineEntry[] {
  const live = state.liveTurns[chatId]
  const pending = reviewEntries(state, chatId)
  if (!live) return pending
  const finished = finishedReviewEntries(state.finishedOperations, live)
  const reviews = new Map([...finished, ...pending].map((review) => [review.key, review]))
  const question: TimelineEntry[] = live.question
    ? [{ kind: 'user', key: 'live-question', text: live.question }]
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

function belongsToChat(identity: { chat: string }, chatId: string): boolean {
  return identity.chat === chatId
}

export type ReviewSource = Pick<AssistantStoreState, 'approvals' | 'operations' | 'operationsSince'>

function reviewEntries(state: ReviewSource, chatId: string): TimelineEntry[] {
  const operations = Object.values(state.operations).filter((operation) =>
    belongsToChat(operation.identity, chatId)
  )
  const reviewedCalls = new Set(operations.map((operation) => operation.identity.call))
  const approvals = Object.values(state.approvals).filter((approval) =>
    belongsToChat(approval.request.identity, chatId)
  )
  const operationReviews: TimelineEntry[] = operations.map((operation) => ({
    kind: 'review',
    key: reviewKey(operation.identity.call),
    approval:
      approvals.find((approval) => approval.request.identity.call === operation.identity.call) ??
      null,
    operation: operation,
    finished: null,
    stateSince: state.operationsSince[operation.operationId]?.since ?? null,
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
  finishedOperations: Record<string, FinishedOperation>,
  live: LiveTurn
): TimelineEntry[] {
  return Object.values(finishedOperations)
    .filter((finished) => finished.operation.identity.turn === live.turnId)
    .map((finished) => ({
      kind: 'review',
      key: reviewKey(finished.operation.identity.call),
      approval: null,
      operation: finished.operation,
      finished: finished,
      stateSince: null,
    }))
}
