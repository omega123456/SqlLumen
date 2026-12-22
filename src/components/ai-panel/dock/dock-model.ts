import type { OperationSnapshot } from '../../../lib/ai-commands'
import type { ChatOutcome, LiveEntry } from '../../../stores/ai-store/sessions'
import type { ReviewEntry } from '../chat-timeline'
import {
  finishedReviewEntries,
  liveCallOperations,
  reviewCallId,
  reviewEntries,
  type ChatOperations,
} from '../chat-timeline-reviews'
import { needsApproval } from '../query-status'

export type LiveToolEntry = Extract<LiveEntry, { kind: 'tool' }>

export interface DockTurn {
  turnId: string
  toolCalls: LiveToolEntry[]
}

export interface DockSource {
  operations: ChatOperations
  turn: DockTurn | null
}

export interface DockWork {
  kind: 'read' | 'tool'
  key: string
  operation: OperationSnapshot
  since: number | null
}

export type VisibleOutcome = Exclude<ChatOutcome['outcome'], 'answered'>

export type SettledOutcome = ChatOutcome & { outcome: VisibleOutcome }

export type DockEdgeTone = 'hairline' | 'progress' | 'attention' | 'warning' | 'error'

export type DockView =
  | { kind: 'decisions'; edge: 'attention'; reads: ReviewEntry[] }
  | { kind: 'work'; edge: 'progress' | 'hairline'; work: DockWork[] }
  | { kind: 'connectionError'; edge: 'error'; message: string }
  | { kind: 'outcome'; edge: DockEdgeTone; outcome: SettledOutcome }
  | { kind: 'idle'; edge: 'hairline' }

const OUTCOME_EDGES: Record<VisibleOutcome, DockEdgeTone> = {
  stopped: 'hairline',
  failed: 'error',
  setupRequired: 'warning',
  roundLimit: 'warning',
  evidenceExhausted: 'warning',
  outputLimit: 'warning',
}

function turnReviews({ operations, turn }: DockSource): ReviewEntry[] {
  const unfinished = reviewEntries(operations)
  if (!turn) return unfinished
  return [...finishedReviewEntries(operations.finishedOperations, turn.turnId), ...unfinished]
}

interface PlacedReview {
  review: ReviewEntry
  round: number
}

function reviewsInCallOrder(reviews: ReviewEntry[], turn: DockTurn): PlacedReview[] {
  const byCall = new Map(reviews.map((review) => [reviewCallId(review), review]))
  return turn.toolCalls.flatMap(({ call, round }) => {
    const review = byCall.get(call.callId)
    return review ? [{ review: review, round: round }] : []
  })
}

export function decisionBatch(source: DockSource): ReviewEntry[] {
  const reviews = turnReviews(source)
  const waiting = reviews.filter(needsApproval)
  if (waiting.length === 0) return []
  if (!source.turn) return waiting
  const placed = reviewsInCallOrder(reviews, source.turn)
  const waitingRounds = new Set(
    placed.filter(({ review }) => needsApproval(review)).map(({ round }) => round)
  )
  const batch = placed.filter(({ round }) => waitingRounds.has(round)).map(({ review }) => review)
  const unplaced = waiting.filter((review) => !batch.includes(review))
  return [...batch, ...unplaced]
}

function runningReads(operations: ChatOperations): DockWork[] {
  return reviewEntries(operations).flatMap((review) => {
    if (!review.operation) return []
    if (needsApproval(review)) return []
    return [
      { kind: 'read', key: review.key, operation: review.operation, since: review.stateSince },
    ]
  })
}

function runningTools(operations: ChatOperations): DockWork[] {
  return [...liveCallOperations(operations)].map(([callId, { operation, since }]) => ({
    kind: 'tool',
    key: callId,
    operation: operation,
    since: since,
  }))
}

export function runningWork(operations: ChatOperations): DockWork[] {
  return [...runningReads(operations), ...runningTools(operations)]
}

export function readUnderDeadline(work: DockWork[]): DockWork | undefined {
  return work.find(({ kind, operation }) => kind === 'read' && operation.state.state === 'running')
}

export function isVisibleOutcome(outcome: ChatOutcome | undefined): outcome is SettledOutcome {
  return outcome !== undefined && outcome.outcome !== 'answered'
}

export interface DockContents {
  decisions: ReviewEntry[]
  work: DockWork[]
  connectionError: string | null
  outcome: ChatOutcome | undefined
}

export function dockView({ decisions, work, connectionError, outcome }: DockContents): DockView {
  if (decisions.length > 0) return { kind: 'decisions', edge: 'attention', reads: decisions }
  if (work.length > 0) {
    const edge = readUnderDeadline(work) ? 'progress' : 'hairline'
    return { kind: 'work', edge: edge, work: work }
  }
  if (connectionError !== null) {
    return { kind: 'connectionError', edge: 'error', message: connectionError }
  }
  if (isVisibleOutcome(outcome)) {
    return { kind: 'outcome', edge: OUTCOME_EDGES[outcome.outcome], outcome: outcome }
  }
  return { kind: 'idle', edge: 'hairline' }
}
