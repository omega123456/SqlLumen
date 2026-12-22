import { useContext, type ReactNode } from 'react'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import { ASSISTANT_HOVER, ASSISTANT_QUIET } from '../../../lib/class-names-assistant'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { Button } from '../../common/Button'
import { DockFocusContext } from './dock-focus'

const CARET_SIZE = 12

export interface SqlToggleProps {
  label: string
  isOpen: boolean
  onToggle: () => void
  children: ReactNode
}

export function SqlToggle({ label, isOpen, onToggle, children }: SqlToggleProps) {
  const returnFocusRef = useContext(DockFocusContext)
  const Caret = isOpen ? CaretDownIcon : CaretRightIcon
  return (
    <Button
      ref={returnFocusRef}
      variant="bare"
      aria-expanded={isOpen}
      aria-label={label}
      title={isOpen ? 'Hide SQL' : 'Show SQL'}
      onClick={onToggle}
      data-testid="ai-dock-sql-toggle"
      className={joinClassNames([
        '-ml-1 flex h-6 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-control px-1 text-left',
        ASSISTANT_HOVER,
        FOCUS_RING,
      ])}
    >
      {children}
      <Caret
        size={CARET_SIZE}
        className={joinClassNames(['shrink-0', ASSISTANT_QUIET])}
        aria-hidden
      />
    </Button>
  )
}
