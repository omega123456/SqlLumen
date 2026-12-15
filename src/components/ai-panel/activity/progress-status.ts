import type { OperationSnapshot, OperationState } from '../../../lib/ai-commands'
import { formatElapsedClock } from '../../../lib/elapsed-time'
import type { RowStatus, StatusTone } from './ActivityRowParts'

export interface RowClock {
  now: number
  deadlineSeconds: number
}

export interface DeadlineProgress {
  fraction: number
  nearDeadline: boolean
}

export interface ProgressStatus {
  status: RowStatus
  deadline: DeadlineProgress | null
}

export interface ProgressInput {
  operation: OperationSnapshot
  elapsedMs: number
  rowError: string | null
  deadlineMs: number
}

const NEAR_DEADLINE_FRACTION = 0.8
const NEXT_UP_POSITION = 1
const STATUS_SEPARATOR = ' · '

const SETTLED_STATUS: Record<'awaitingApproval' | 'stopping', RowStatus> = {
  awaitingApproval: { text: 'Awaiting approval', tone: 'muted' },
  stopping: { text: 'Stopping…', tone: 'muted' },
}

function hasDeadline(input: ProgressInput): boolean {
  const isRunning = input.operation.state.state === 'running'
  const isQuery = input.operation.details.kind === 'query'
  return isRunning && isQuery
}

function deadlineFor(input: ProgressInput): DeadlineProgress | null {
  if (!hasDeadline(input)) return null
  const fraction = Math.min(1, input.elapsedMs / input.deadlineMs)
  return { fraction: fraction, nearDeadline: fraction >= NEAR_DEADLINE_FRACTION }
}

function queuedStatus(position: number): RowStatus {
  if (position === NEXT_UP_POSITION) return { text: 'Queued · next up', tone: 'muted' }
  return { text: `Queued${STATUS_SEPARATOR}position ${position}`, tone: 'muted' }
}

function runningStatus(input: ProgressInput): RowStatus {
  const elapsed = formatElapsedClock(input.elapsedMs)
  const deadline = deadlineFor(input)
  if (!deadline) return { text: elapsed, tone: 'muted' }
  const remaining = formatElapsedClock(Math.max(0, input.deadlineMs - input.elapsedMs))
  const tone: StatusTone = deadline.nearDeadline ? 'warning' : 'muted'
  return { text: `${elapsed}${STATUS_SEPARATOR}times out in ${remaining}`, tone: tone }
}

function stopFailedStatus(message: string): RowStatus {
  return { text: `Stop failed${STATUS_SEPARATOR}${message}`, tone: 'warning' }
}

function statusFor(input: ProgressInput): RowStatus {
  const state: OperationState = input.operation.state
  if (input.rowError !== null) return { text: input.rowError, tone: 'error' }
  if (state.state === 'queued') return queuedStatus(state.position)
  if (state.state === 'stopFailed') return stopFailedStatus(state.message)
  if (state.state === 'running') return runningStatus(input)
  return SETTLED_STATUS[state.state]
}

export function progressStatus(input: ProgressInput): ProgressStatus {
  return { status: statusFor(input), deadline: deadlineFor(input) }
}
