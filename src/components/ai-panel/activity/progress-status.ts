import { secondsToMilliseconds } from 'date-fns'
import type { OperationSnapshot, OperationState } from '../../../lib/ai-commands'
import { formatElapsedClock } from '../../../lib/elapsed-time'
import type { RowStatus, StatusTone } from './ActivityRowParts'

export interface DeadlineProgress {
  fraction: number
  nearDeadline: boolean
  remainingMs: number
}

export interface ProgressStatus {
  status: RowStatus
  deadline: DeadlineProgress | null
}

export interface ProgressInput {
  operation: OperationSnapshot
  elapsedMs: number
  rowError: string | null
}

const NEAR_DEADLINE_FRACTION = 0.8
const NEXT_UP_POSITION = 1
const STATUS_SEPARATOR = ' · '

const SETTLED_STATUS: Record<'awaitingApproval' | 'stopping', RowStatus> = {
  awaitingApproval: { text: 'Awaiting approval', tone: 'muted' },
  stopping: { text: 'Stopping…', tone: 'muted' },
}

function deadlineFor({ operation, elapsedMs }: ProgressInput): DeadlineProgress | null {
  const isRunning = operation.state.state === 'running'
  if (!isRunning) return null
  const timeLimit = operation.details.timeLimitSeconds ?? null
  if (timeLimit === null) return null
  const deadlineMs = secondsToMilliseconds(timeLimit)
  const fraction = Math.min(1, elapsedMs / deadlineMs)
  return {
    fraction: fraction,
    nearDeadline: fraction >= NEAR_DEADLINE_FRACTION,
    remainingMs: Math.max(0, deadlineMs - elapsedMs),
  }
}

function queuedStatus(position: number): RowStatus {
  if (position === NEXT_UP_POSITION) return { text: 'Queued · next up', tone: 'muted' }
  return { text: `Queued${STATUS_SEPARATOR}position ${position}`, tone: 'muted' }
}

function runningStatus(elapsedMs: number, deadline: DeadlineProgress | null): RowStatus {
  const elapsed = formatElapsedClock(elapsedMs)
  if (!deadline) return { text: elapsed, tone: 'muted' }
  const remaining = formatElapsedClock(deadline.remainingMs)
  const tone: StatusTone = deadline.nearDeadline ? 'warning' : 'muted'
  return { text: `${elapsed}${STATUS_SEPARATOR}times out in ${remaining}`, tone: tone }
}

function stopFailedStatus(message: string): RowStatus {
  return { text: `Stop failed${STATUS_SEPARATOR}${message}`, tone: 'warning' }
}

function statusFor(input: ProgressInput, deadline: DeadlineProgress | null): RowStatus {
  const state: OperationState = input.operation.state
  if (input.rowError !== null) return { text: input.rowError, tone: 'error' }
  if (state.state === 'queued') return queuedStatus(state.position)
  if (state.state === 'stopFailed') return stopFailedStatus(state.message)
  if (state.state === 'running') return runningStatus(input.elapsedMs, deadline)
  return SETTLED_STATUS[state.state]
}

export function progressStatus(input: ProgressInput): ProgressStatus {
  const deadline = deadlineFor(input)
  return { status: statusFor(input, deadline), deadline: deadline }
}
