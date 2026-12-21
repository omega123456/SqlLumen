import type { ApprovalSnapshot, OperationDetails, OperationSnapshot } from '../../lib/ai-commands'
import type {
  FinishedOperation,
  LiveEntry,
  LiveTurn,
  OperationStateSince,
} from '../../stores/ai-store/sessions'
import type { TimelineEntry } from './chat-timeline'

export interface ReviewSource {
  approvals: ApprovalSnapshot[]
  operations: OperationSnapshot[]
  operationsSince: Record<string, OperationStateSince>
}

export function keepsReviewAfterFinish(details: OperationDetails): boolean {
  return details.kind === 'query'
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
