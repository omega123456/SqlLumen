import { addMilliseconds, differenceInMilliseconds, getTime, secondsToMilliseconds } from 'date-fns'
import type { DockWork } from './dock-model'

export const REVEAL_AFTER_MS = secondsToMilliseconds(1)
export const MINIMUM_VISIBLE_MS = 300

export interface WorkVisibility {
  work: DockWork[]
  visibleFrom: number | null
  followsDecision: boolean
  hasEnded: boolean
}

export const NO_WORK: WorkVisibility = {
  work: [],
  visibleFrom: null,
  followsDecision: false,
  hasEnded: false,
}

const AFTER_DECISION: WorkVisibility = { ...NO_WORK, followsDecision: true }

export interface LatestWork {
  work: DockWork[]
  isDeciding: boolean
}

function earliestStart(work: DockWork[]): number {
  return Math.min(...work.map(({ since }) => since ?? 0))
}

function firstVisibleMoment({ followsDecision }: WorkVisibility, work: DockWork[]): number {
  const startedAt = earliestStart(work)
  if (followsDecision) return startedAt
  return getTime(addMilliseconds(startedAt, REVEAL_AFTER_MS))
}

export function nextWorkVisibility(
  current: WorkVisibility,
  { work, isDeciding }: LatestWork
): WorkVisibility {
  if (isDeciding) return AFTER_DECISION
  if (work.length > 0) {
    return {
      work: work,
      visibleFrom: current.visibleFrom ?? firstVisibleMoment(current, work),
      followsDecision: current.followsDecision,
      hasEnded: false,
    }
  }
  const hadWork = current.work.length > 0
  if (!hadWork) return NO_WORK
  return { ...current, hasEnded: true }
}

export function remainingHoldMs({ visibleFrom }: WorkVisibility, endedAt: number): number {
  if (visibleFrom === null) return 0
  const visibleMs = differenceInMilliseconds(endedAt, visibleFrom)
  if (visibleMs < 0) return 0
  return Math.max(0, MINIMUM_VISIBLE_MS - visibleMs)
}
