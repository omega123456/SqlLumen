import type {
  ApprovalSnapshot,
  OperationDetails,
  OperationRecord,
  OperationSnapshot,
} from '../../lib/ai-commands'
import type {
  FinishedOperation,
  LiveEntry,
  LiveTurn,
  OperationStateSince,
} from '../../stores/ai-store/sessions'
import type { TimelineEntry } from './chat-timeline'
import { REMOTE_CALL_TOOL, type LiveCallOperation } from './tool-evidence-model'

export interface ReviewSource {
  approvals: ApprovalSnapshot[]
  operations: OperationSnapshot[]
  operationsSince: Record<string, OperationStateSince>
}

export interface ChatLiveSource extends ReviewSource {
  liveTurn: LiveTurn | undefined
  finishedOperations: FinishedOperation[]
}

export function keepsReviewAfterFinish(details: OperationDetails): boolean {
  return details.kind === 'query'
}

export function showsReviewCard(details: OperationDetails): boolean {
  return details.kind === 'query'
}

export function committedOperationSnapshot(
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

export function reviewKey(callId: string): string {
  return `review-${callId}`
}

export function takeToolReview(entry: LiveEntry, reviews: Map<string, TimelineEntry>) {
  if (entry.kind !== 'tool') return undefined
  const key = reviewKey(entry.call.callId)
  const review = reviews.get(key)
  reviews.delete(key)
  return review
}

export function reviewEntries({
  approvals,
  operations,
  operationsSince,
}: ReviewSource): TimelineEntry[] {
  const reviewedCalls = new Set(operations.map((operation) => operation.identity.call))
  const reviewedOperations = operations.filter((operation) => showsReviewCard(operation.details))
  const operationReviews: TimelineEntry[] = reviewedOperations.map((operation) => ({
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

export function finishedReviewEntries(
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

export type LiveCalls = Map<string, LiveCallOperation>

export function liveCallOperations({ operations, operationsSince }: ReviewSource): LiveCalls {
  const rowOperations = operations.filter((operation) => !showsReviewCard(operation.details))
  return new Map(
    rowOperations.map((operation) => [
      operation.identity.call,
      { operation: operation, since: operationsSince[operation.operationId]?.since ?? null },
    ])
  )
}

export function withLiveCall(entry: TimelineEntry, liveCalls: LiveCalls): TimelineEntry {
  if (entry.kind !== 'evidence') return entry
  const live = liveCalls.get(entry.item.callId)
  if (!live) return entry
  liveCalls.delete(entry.item.callId)
  return { ...entry, item: { ...entry.item, live: live } }
}

const UNMATCHED_CALL_ROUND = 0

export function unmatchedLiveCallEntries(liveCalls: LiveCalls): TimelineEntry[] {
  return [...liveCalls.entries()].map(([callId, live]) => ({
    kind: 'evidence',
    key: `live-call-${callId}`,
    round: UNMATCHED_CALL_ROUND,
    item: {
      callId: callId,
      tool: REMOTE_CALL_TOOL,
      label: live.operation.details.label,
      target: live.operation.details.target,
      input: null,
      state: 'running',
      message: null,
      result: null,
      live: live,
    },
  }))
}
