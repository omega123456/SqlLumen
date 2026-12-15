import { useState } from 'react'
import { BookOpenTextIcon, CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import { FOCUS_RING } from '../../../lib/focus-ring'
import type { InstructionsPreview } from '../../../lib/ai-instructions-commands'
import { Button } from '../../common/Button'
import { SCOPE_CARD, SCOPE_CARD_DIVIDER } from '../ScopeCardHeader'

const HEADING_ICON_SIZE = 20
const CARET_SIZE = 14
const MUTED = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
const EMPTY_PREVIEW = 'Nothing yet. Instructions you save appear here.'

export interface ComposedPreviewProps {
  preview: InstructionsPreview
  connectionName: string
}

export function ComposedPreview({ preview, connectionName }: ComposedPreviewProps) {
  const [open, setOpen] = useState(true)
  const Caret = open ? CaretDownIcon : CaretRightIcon
  return (
    <div className={SCOPE_CARD} data-testid="ai-instructions-preview">
      <Button
        variant="bare"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={joinClassNames([
          'flex w-full cursor-pointer items-center gap-4 rounded-card px-4 py-3 text-left hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
        ])}
      >
        <BookOpenTextIcon size={HEADING_ICON_SIZE} aria-hidden className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-body">What the assistant receives</span>
          <span className={joinClassNames(['block text-caption', MUTED])}>
            Added to the system prompt of every {connectionName} chat
          </span>
        </span>
        <span className={joinClassNames(['text-caption tabular-nums', MUTED])}>
          ≈ {preview.tokens} tokens
        </span>
        <Caret size={CARET_SIZE} aria-hidden />
      </Button>
      {open && (
        <pre
          className={joinClassNames([
            'm-0 px-4 py-3 font-mono text-mono whitespace-pre-wrap text-light-on-surface dark:text-dark-on-surface',
            SCOPE_CARD_DIVIDER,
          ])}
          data-testid="ai-instructions-composed"
        >
          {preview.composed ?? EMPTY_PREVIEW}
        </pre>
      )}
    </div>
  )
}
