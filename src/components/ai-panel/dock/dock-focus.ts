import { createContext, useCallback, useRef, type RefCallback, type RefObject } from 'react'
import { requestComposerFocus } from '../../../stores/ai-store/activity'

const FOCUS_TARGET_SELECTOR = '[data-dock-focus-target]'

const IGNORE_REMOVAL: RefCallback<HTMLElement> = () => {}

export const DockFocusContext = createContext<RefCallback<HTMLElement>>(IGNORE_REMOVAL)

function hasFocusMovedElsewhere(): boolean {
  const focused = document.activeElement
  return focused !== null && focused !== document.body
}

export interface DockFocus {
  dockRef: RefObject<HTMLDivElement | null>
  returnFocusRef: RefCallback<HTMLElement>
}

export function useDockFocus(connectionId: string): DockFocus {
  const dockRef = useRef<HTMLDivElement>(null)

  const focusNextTarget = useCallback(() => {
    const dock = dockRef.current
    if (!dock) return
    if (hasFocusMovedElsewhere()) return
    const target = dock.querySelector<HTMLElement>(FOCUS_TARGET_SELECTOR)
    if (target) {
      target.focus()
      return
    }
    requestComposerFocus(connectionId)
  }, [connectionId])

  const returnFocusRef = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return
      // React runs the ref cleanup before it removes the focused element from the DOM.
      return () => {
        if (element.contains(document.activeElement)) queueMicrotask(focusNextTarget)
      }
    },
    [focusNextTarget]
  )

  return { dockRef: dockRef, returnFocusRef: returnFocusRef }
}
