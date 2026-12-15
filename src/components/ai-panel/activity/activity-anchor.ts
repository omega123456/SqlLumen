import { useEffect, useState } from 'react'
import { setActivityOpen } from '../../../stores/ai-store/activity'

export const ACTIVITY_TRIGGER_ID = 'assistant-activity-trigger'
export const ACTIVITY_FLYOUT_ID = 'assistant-activity-flyout'
export const ACTIVITY_TRIGGER_SELECTOR = `#${ACTIVITY_TRIGGER_ID}`

const MIN_EDGE_INSET_PX = 8

function activityTrigger(): HTMLElement | null {
  return document.getElementById(ACTIVITY_TRIGGER_ID)
}

export function closeActivityToTrigger(): void {
  setActivityOpen(false)
  activityTrigger()?.focus()
}

function triggerRightInset(): number {
  const trigger = activityTrigger()
  if (!trigger) return MIN_EDGE_INSET_PX
  const insetFromViewportEdge = window.innerWidth - trigger.getBoundingClientRect().right
  return Math.max(MIN_EDGE_INSET_PX, insetFromViewportEdge)
}

export function useTriggerRightInset(): number {
  const [inset, setInset] = useState(triggerRightInset)
  useEffect(() => {
    const updateInset = () => setInset(triggerRightInset())
    window.addEventListener('resize', updateInset)
    return () => window.removeEventListener('resize', updateInset)
  }, [])
  return inset
}
