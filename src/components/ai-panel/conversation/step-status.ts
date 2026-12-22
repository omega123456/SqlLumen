import type { OperationSnapshot, OperationState } from '../../../lib/ai-commands'
import type { FinishedOperation, LiveToolState } from '../../../stores/ai-store/sessions'
import type { ReviewEntry } from '../chat-timeline'
import {
  needsApproval,
  queryMetricsText,
  queryStatus,
  QUERY_TONES,
  type QueryStatus,
  type QueryTone,
} from '../query-status'
import { isFailedCall, requestsLongerRead, type EvidenceItem } from '../tool-evidence-model'
import type { CallRow } from './conversation-turns'

export interface StepStatus {
  text: string
  tone: QueryTone
}

const QUERY_STATUS_TEXT: Record<QueryStatus, string> = {
  'needs approval': 'needs you',
  running: 'running',
  failed: 'failed',
  'timed out': 'timed out',
  rejected: 'rejected',
  stopped: 'stopped',
  'not run': 'not run',
  completed: '',
}

const OPERATION_STATUS: Record<OperationState['state'], StepStatus> = {
  awaitingApproval: { text: 'starting', tone: 'neutral' },
  queued: { text: 'queued', tone: 'neutral' },
  running: { text: 'running', tone: 'neutral' },
  stopping: { text: 'stopping', tone: 'neutral' },
  stopFailed: { text: 'stop failed', tone: 'warning' },
}

const CALL_STATE_TEXT: Record<LiveToolState, string> = {
  running: 'running',
  completed: '',
  failed: 'failed',
  denied: 'not allowed',
  rejected: 'rejected',
  cancelled: 'stopped',
  timedOut: 'timed out',
  invalidated: 'not run',
  unavailable: 'unavailable',
}

export function finishedMetricsText(item: EvidenceItem, finished: FinishedOperation): string {
  const timeLimit = finished.operation.details.timeLimitSeconds ?? null
  const extendedLimit = requestsLongerRead(item.input) ? timeLimit : null
  return queryMetricsText(finished.metrics, extendedLimit)
}

function reviewedStatus(item: EvidenceItem, review: ReviewEntry): StepStatus {
  const status = queryStatus(review)
  const hasMetrics = status === 'completed'
  if (review.finished && hasMetrics) {
    return { text: finishedMetricsText(item, review.finished), tone: 'neutral' }
  }
  return { text: QUERY_STATUS_TEXT[status], tone: QUERY_TONES[status] }
}

function operationStatus(operation: OperationSnapshot): StepStatus {
  return OPERATION_STATUS[operation.state.state]
}

function unreviewedStatus(item: EvidenceItem): StepStatus {
  if (item.live) return operationStatus(item.live.operation)
  return { text: CALL_STATE_TEXT[item.state], tone: isFailedCall(item) ? 'warning' : 'neutral' }
}

function isUndecidedOrFinished(review: ReviewEntry): boolean {
  return review.finished !== null || needsApproval(review)
}

export function stepStatus({ item, review }: CallRow): StepStatus {
  if (!review) return unreviewedStatus(item)
  if (isUndecidedOrFinished(review)) return reviewedStatus(item, review)
  if (review.operation) return operationStatus(review.operation)
  return unreviewedStatus(item)
}

export function isUnsettledCall({ item, review }: CallRow): boolean {
  if (review) return review.finished === null
  return item.state === 'running'
}
