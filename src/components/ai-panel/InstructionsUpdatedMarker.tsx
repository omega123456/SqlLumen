import { memo } from 'react'
import { ScrollIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_SUBTLE_TEXT,
} from '../../lib/class-names-assistant'
import { qualifiedScopeLabel } from '../../lib/assistant-scope-display'
import type { ScopeLabel } from '../../lib/ai-commands'

const MARKER_ICON_SIZE = 14
const SCOPE_SEPARATOR = ', '

export const InstructionsUpdatedMarker = memo(function InstructionsUpdatedMarker({
  scopes,
}: {
  scopes: ScopeLabel[]
}) {
  return (
    <div className="flex flex-col gap-1" data-testid="ai-instructions-updated">
      <div className={ASSISTANT_META}>
        <ScrollIcon size={MARKER_ICON_SIZE} aria-hidden className={ASSISTANT_ACCENT_ICON} />
        <span>Instructions updated</span>
        <span>{scopes.map(qualifiedScopeLabel).join(SCOPE_SEPARATOR)}</span>
        <span
          aria-hidden
          className="h-px flex-1 bg-light-stroke-divider dark:bg-dark-stroke-divider"
        />
      </div>
      <p className={joinClassNames([ASSISTANT_SUBTLE_TEXT, ACTIVITY_ROW_INDENT])}>
        Applies from this message on.
      </p>
    </div>
  )
})
