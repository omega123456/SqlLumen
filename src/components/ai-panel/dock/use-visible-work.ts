import { useEffect, useState } from 'react'
import { differenceInMilliseconds } from 'date-fns'
import type { DockWork } from './dock-model'
import {
  nextWorkVisibility,
  NO_WORK,
  remainingHoldMs,
  type LatestWork,
  type WorkVisibility,
} from './work-visibility'

function useHasPassed(moment: number | null): boolean {
  const [passedMoment, setPassedMoment] = useState<number | null>(null)
  useEffect(() => {
    if (moment === null) return
    const remainingMs = Math.max(0, differenceInMilliseconds(moment, Date.now()))
    const timer = window.setTimeout(() => setPassedMoment(moment), remainingMs)
    return () => window.clearTimeout(timer)
  }, [moment])
  return moment !== null && passedMoment === moment
}

interface TrackedWork {
  latest: LatestWork
  visibility: WorkVisibility
}

function isSameWork(left: LatestWork, right: LatestWork): boolean {
  return left.work === right.work && left.isDeciding === right.isDeciding
}

function useTrackedVisibility(latest: LatestWork): WorkVisibility {
  const [tracked, setTracked] = useState<TrackedWork>(() => ({
    latest: latest,
    visibility: nextWorkVisibility(NO_WORK, latest),
  }))
  if (!isSameWork(tracked.latest, latest)) {
    setTracked({
      latest: latest,
      visibility: nextWorkVisibility(tracked.visibility, latest),
    })
  }
  const { visibility } = tracked
  useEffect(() => {
    if (!visibility.hasEnded) return
    const release = () =>
      setTracked((current) =>
        current.visibility === visibility ? { ...current, visibility: NO_WORK } : current
      )
    const timer = window.setTimeout(release, remainingHoldMs(visibility, Date.now()))
    return () => window.clearTimeout(timer)
  }, [visibility])
  return visibility
}

const NOTHING_VISIBLE: DockWork[] = []

export interface VisibleWork {
  work: DockWork[]
  isHeld: boolean
}

export function useVisibleWork(latest: LatestWork): VisibleWork {
  const visibility = useTrackedVisibility(latest)
  const hasReachedDelay = useHasPassed(visibility.visibleFrom)
  const isVisible = visibility.followsDecision || hasReachedDelay
  return {
    work: isVisible ? visibility.work : NOTHING_VISIBLE,
    isHeld: visibility.hasEnded,
  }
}
