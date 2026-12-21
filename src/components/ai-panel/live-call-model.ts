import { differenceInMilliseconds, millisecondsToSeconds, secondsToMilliseconds } from 'date-fns'
import type { OperationState } from '../../lib/ai-commands'
import type { LiveCallOperation } from './tool-evidence-model'

const STOP_AFTER_SECONDS = 2

export const PROGRESS_AFTER_MS = secondsToMilliseconds(1)
export const STOP_AFTER_MS = secondsToMilliseconds(STOP_AFTER_SECONDS)
export const MINIMUM_PROGRESS_MS = 300

const SUFFIX_SEPARATOR = ' · '
const NEXT_UP_POSITION = 1

export type LiveCallAction = 'stop' | 'cancel' | 'retryStop'

export type LiveCallTrailing =
  | { kind: 'none' }
  | { kind: 'action'; action: LiveCallAction; revealed: boolean }
  | { kind: 'stopping' }

export type LiveCallIcon = 'tool' | 'state'

export interface LiveCallSuffix {
  text: string
  isElapsed: boolean
}

export interface LiveCallView {
  icon: LiveCallIcon
  suffix: LiveCallSuffix | null
  trailing: LiveCallTrailing
  stopFailure: string | null
}

export interface LiveCallViewInput {
  state: OperationState
  elapsedMs: number
}

const NO_TRAILING: LiveCallTrailing = { kind: 'none' }

const PLAIN_VIEW: LiveCallView = {
  icon: 'tool',
  suffix: null,
  trailing: NO_TRAILING,
  stopFailure: null,
}

function elapsedSuffix(elapsedMs: number): LiveCallSuffix {
  const seconds = millisecondsToSeconds(elapsedMs)
  return { text: `${SUFFIX_SEPARATOR}${seconds} s`, isElapsed: true }
}

function queuedSuffix(position: number): LiveCallSuffix {
  if (position === NEXT_UP_POSITION) {
    return { text: `${SUFFIX_SEPARATOR}queued, next up`, isElapsed: false }
  }
  return { text: `${SUFFIX_SEPARATOR}queued, position ${position}`, isElapsed: false }
}

function delayedAction(action: LiveCallAction, elapsedMs: number): LiveCallTrailing {
  return { kind: 'action', action: action, revealed: elapsedMs >= STOP_AFTER_MS }
}

function runningView(elapsedMs: number): LiveCallView {
  const trailing = delayedAction('stop', elapsedMs)
  const showsProgress = elapsedMs >= PROGRESS_AFTER_MS
  if (!showsProgress) return { ...PLAIN_VIEW, trailing: trailing }
  return {
    icon: 'state',
    suffix: elapsedSuffix(elapsedMs),
    trailing: trailing,
    stopFailure: null,
  }
}

function stoppingView(elapsedMs: number): LiveCallView {
  return {
    icon: 'state',
    suffix: elapsedSuffix(elapsedMs),
    trailing: { kind: 'stopping' },
    stopFailure: null,
  }
}

function queuedView(position: number, elapsedMs: number): LiveCallView {
  return {
    icon: 'state',
    suffix: queuedSuffix(position),
    trailing: delayedAction('cancel', elapsedMs),
    stopFailure: null,
  }
}

function stopFailedView(message: string, elapsedMs: number): LiveCallView {
  return {
    icon: 'state',
    suffix: elapsedSuffix(elapsedMs),
    trailing: { kind: 'action', action: 'retryStop', revealed: true },
    stopFailure: `Stop failed${SUFFIX_SEPARATOR}${message}`,
  }
}

type StateWithoutDetails = 'awaitingApproval' | 'running' | 'stopping'

const VIEW_BUILDERS: Record<StateWithoutDetails, (elapsedMs: number) => LiveCallView> = {
  awaitingApproval: () => PLAIN_VIEW,
  running: runningView,
  stopping: stoppingView,
}

export function liveCallView({ state, elapsedMs }: LiveCallViewInput): LiveCallView {
  if (state.state === 'queued') return queuedView(state.position, elapsedMs)
  if (state.state === 'stopFailed') return stopFailedView(state.message, elapsedMs)
  return VIEW_BUILDERS[state.state](elapsedMs)
}

export function liveCallAnnouncement({ operation }: LiveCallOperation): string {
  const state = operation.state
  if (state.state === 'stopping') return `Stopping ${operation.details.label}`
  if (state.state === 'stopFailed') return `Stop failed: ${state.message}`
  return ''
}

export interface ProgressHoldInput {
  startedAt: number | null
  finishedAt: number
}

export function progressHoldMs({ startedAt, finishedAt }: ProgressHoldInput): number {
  if (startedAt === null) return 0
  const progressShownMs = differenceInMilliseconds(finishedAt, startedAt) - PROGRESS_AFTER_MS
  if (progressShownMs < 0) return 0
  return Math.max(0, MINIMUM_PROGRESS_MS - progressShownMs)
}

export interface LiveCallMemory {
  latest: LiveCallOperation | null
  runningSince: number | null
  released: boolean
}

export const EMPTY_LIVE_CALL_MEMORY: LiveCallMemory = {
  latest: null,
  runningSince: null,
  released: false,
}

function startsRunning(memory: LiveCallMemory, live: LiveCallOperation): boolean {
  const isRunning = live.operation.state.state === 'running'
  return isRunning && memory.runningSince === null
}

export function rememberLiveCall(
  memory: LiveCallMemory,
  live: LiveCallOperation | null
): LiveCallMemory {
  if (live === null) return memory
  const runningSince = startsRunning(memory, live) ? live.since : memory.runningSince
  return { latest: live, runningSince: runningSince, released: false }
}

export function changesLiveCall(memory: LiveCallMemory, live: LiveCallOperation | null): boolean {
  if (live === null) return false
  const sameOperation = live.operation === memory.latest?.operation
  const sameSince = live.since === memory.latest?.since
  return !(sameOperation && sameSince)
}
