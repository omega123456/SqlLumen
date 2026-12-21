import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefCallback,
  type RefObject,
} from 'react'
import { differenceInMilliseconds, secondsToMilliseconds } from 'date-fns'
import {
  EMPTY_LIVE_CALL_MEMORY,
  changesLiveCall,
  progressHoldMs,
  rememberLiveCall,
  type LiveCallMemory,
} from './live-call-model'
import { StepGroupFocusContext } from './step-group-focus'
import type { LiveCallOperation } from './tool-evidence-model'

const ELAPSED_TICK_MS = secondsToMilliseconds(1)

export interface LiveCallDisplay {
  shown: LiveCallOperation | null
  startedAt: number | null
  wasLive: boolean
}

function awaitsRelease(memory: LiveCallMemory, live: LiveCallOperation | null): boolean {
  const finished = live === null && memory.latest !== null
  return finished && !memory.released
}

function useReleaseAfterHold(
  awaitingRelease: boolean,
  memory: LiveCallMemory,
  setMemory: (update: (current: LiveCallMemory) => LiveCallMemory) => void
): void {
  const startedAt = memory.runningSince
  useEffect(() => {
    if (!awaitingRelease) return
    const holdMs = progressHoldMs({ startedAt: startedAt, finishedAt: Date.now() })
    const release = () => setMemory((current) => ({ ...current, released: true }))
    const timer = window.setTimeout(release, holdMs)
    return () => window.clearTimeout(timer)
  }, [awaitingRelease, startedAt, setMemory])
}

export function useLiveCallMemory(live: LiveCallOperation | null): LiveCallDisplay {
  const [memory, setMemory] = useState(() => rememberLiveCall(EMPTY_LIVE_CALL_MEMORY, live))
  if (changesLiveCall(memory, live)) setMemory(rememberLiveCall(memory, live))
  const awaitingRelease = awaitsRelease(memory, live)
  useReleaseAfterHold(awaitingRelease, memory, setMemory)
  const held = awaitingRelease ? memory.latest : null
  const startedAt = memory.runningSince ?? memory.latest?.since ?? null
  return { shown: live ?? held, startedAt: startedAt, wasLive: memory.latest !== null }
}

function elapsedMsAt(now: number, startedAt: number | null): number {
  if (startedAt === null) return 0
  return Math.max(0, differenceInMilliseconds(now, startedAt))
}

export function useElapsedMs(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt === null) return
    const untilNextSecond = ELAPSED_TICK_MS - (elapsedMsAt(Date.now(), startedAt) % ELAPSED_TICK_MS)
    const timer = window.setTimeout(() => setNow(Date.now()), untilNextSecond)
    return () => window.clearTimeout(timer)
  }, [startedAt, now])
  return elapsedMsAt(now, startedAt)
}

export function useTrailingFocusHandoff(
  rowRef: RefObject<HTMLElement | null>
): RefCallback<HTMLElement> {
  const focusLeftTrailingRef = useRef(false)
  const focusGroupHeader = useContext(StepGroupFocusContext)
  const trailingRef = useCallback((element: HTMLElement | null) => {
    if (!element) return
    if (focusLeftTrailingRef.current) element.focus()
    focusLeftTrailingRef.current = false
    return () => {
      focusLeftTrailingRef.current = element === document.activeElement
    }
  }, [])
  useLayoutEffect(() => {
    if (!focusLeftTrailingRef.current) return
    focusLeftTrailingRef.current = false
    if (focusGroupHeader) {
      focusGroupHeader()
      return
    }
    rowRef.current?.focus()
  })
  return trailingRef
}
