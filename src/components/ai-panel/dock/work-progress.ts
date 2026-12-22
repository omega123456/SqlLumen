import { differenceInMilliseconds, secondsToMilliseconds } from 'date-fns'
import { formatElapsedClock } from '../../../lib/elapsed-time'
import type { RowStatus } from '../activity/ActivityRowParts'
import { progressStatus } from '../activity/progress-status'
import type { DockWork } from './dock-model'

export interface WorkProgressInput {
  work: DockWork
  now: number
  rowError: string | null
}

function elapsedMs({ since }: DockWork, now: number): number {
  return Math.max(0, differenceInMilliseconds(now, since ?? now))
}

export function elapsedOfLimit(work: DockWork, now: number): string {
  const elapsed = formatElapsedClock(elapsedMs(work, now))
  const timeLimit = work.operation.details.timeLimitSeconds ?? null
  if (timeLimit === null) return elapsed
  return `${elapsed} of ${formatElapsedClock(secondsToMilliseconds(timeLimit))}`
}

export function workProgress({ work, now, rowError }: WorkProgressInput): RowStatus {
  const shared = progressStatus({
    operation: work.operation,
    elapsedMs: elapsedMs(work, now),
    rowError: rowError,
  })
  if (rowError !== null) return shared.status
  const { state } = work.operation.state
  if (state === 'running') return { text: elapsedOfLimit(work, now), tone: 'muted' }
  if (state === 'awaitingApproval') return { text: 'Starting…', tone: 'muted' }
  return shared.status
}
