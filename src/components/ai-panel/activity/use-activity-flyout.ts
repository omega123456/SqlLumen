import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react'
import { useDismissOnOutsideClick } from '../../../hooks/use-dismiss-on-outside-click'
import { setActivityOpen } from '../../../stores/ai-store/activity'
import { ACTIVITY_TRIGGER_SELECTOR, closeActivityToTrigger } from './activity-anchor'

const MODAL_DIALOG_SELECTOR =
  'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'

interface FlyoutHold {
  pointer: boolean
  focus: boolean
}

const TAB_KEY = 'Tab'

const RELEASED: FlyoutHold = { pointer: false, focus: false }

export interface FlyoutRefs {
  panelRef: RefObject<HTMLElement | null>
  headingRef: RefObject<HTMLElement | null>
}

export interface FlyoutBehaviour {
  frozen: boolean
  handlers: {
    onPointerEnter: () => void
    onPointerLeave: () => void
    onFocus: () => void
    onBlur: (event: FocusEvent<HTMLElement>) => void
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
  }
}

function isHeld(hold: FlyoutHold): boolean {
  return hold.pointer || hold.focus
}

function hasOpenModalDialog(): boolean {
  return document.querySelector(MODAL_DIALOG_SELECTOR) !== null
}

function isEscapeForFlyout(event: KeyboardEvent): boolean {
  if (event.key !== 'Escape') return false
  const handledElsewhere = event.defaultPrevented || hasOpenModalDialog()
  return !handledElsewhere
}

function useCloseOnEscape(): void {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (isEscapeForFlyout(event)) closeActivityToTrigger()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [])
}

function useFocusHeadingOnOpen(headingRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    headingRef.current?.focus()
  }, [headingRef])
}

function focusStaysInside(event: FocusEvent<HTMLElement>): boolean {
  const next = event.relatedTarget
  return next instanceof Node && event.currentTarget.contains(next)
}

function closeActivity(): void {
  setActivityOpen(false)
}

export function useActivityFlyout({ panelRef, headingRef }: FlyoutRefs): FlyoutBehaviour {
  const [hold, setHold] = useState<FlyoutHold>(RELEASED)
  const tabbingRef = useRef(false)
  useDismissOnOutsideClick({
    ref: panelRef,
    active: true,
    onDismiss: closeActivity,
    options: { ignoreInside: ACTIVITY_TRIGGER_SELECTOR },
  })
  useCloseOnEscape()
  useFocusHeadingOnOpen(headingRef)

  const releaseFocus = (event: FocusEvent<HTMLElement>) => {
    if (focusStaysInside(event)) return
    setHold((current) => ({ ...current, focus: false }))
    if (tabbingRef.current) closeActivity()
  }

  return {
    frozen: isHeld(hold),
    handlers: {
      onPointerEnter: () => setHold((current) => ({ ...current, pointer: true })),
      onPointerLeave: () => setHold((current) => ({ ...current, pointer: false })),
      onFocus: () => setHold((current) => ({ ...current, focus: true })),
      onBlur: releaseFocus,
      onKeyDown: (event) => {
        tabbingRef.current = event.key === TAB_KEY
      },
    },
  }
}
