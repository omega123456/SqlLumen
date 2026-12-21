import { Timer } from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'
import { ASSISTANT_SUBTLE_TEXT, QUERY_TONE_CLASSES } from '../../lib/class-names-assistant'
import { formatTimeLimit } from '../../lib/elapsed-time'
import type { ReadExtension } from '../../types/assistant'

const TIMER_ICON_SIZE = 14

export function ReadExtensionReason({ extension }: { extension: ReadExtension }) {
  const timedOutAfter = formatTimeLimit(extension.timedOutAfterSeconds)
  const requested = formatTimeLimit(extension.requestedSeconds)
  const reason = extension.reason.trim()
  return (
    <div className="flex items-start gap-2 text-meta">
      <Timer
        size={TIMER_ICON_SIZE}
        className={joinClassNames(['shrink-0', QUERY_TONE_CLASSES.warning])}
        aria-hidden
      />
      <div className="flex flex-col gap-1">
        <p>
          The last run timed out after {timedOutAfter}. The assistant wants to run the same query
          once more, for up to {requested}.
        </p>
        {reason && <p className={ASSISTANT_SUBTLE_TEXT}>Reason: {reason}</p>}
      </div>
    </div>
  )
}
