import { useContext } from 'react'
import { HandPalmIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import { ASSISTANT_ACCENT_ICON, ASSISTANT_STRONG } from '../../../lib/class-names-assistant'
import { formatTimeLimit } from '../../../lib/elapsed-time'
import type { ReviewEntry } from '../chat-timeline'
import { statementOf } from '../query-review-support'
import { CopySqlButton } from '../SqlParts'
import { DecisionDetail } from './DecisionDetail'
import { DockFocusContext } from './dock-focus'
import { readTarget } from './read-target'

const DECISION_ICON_SIZE = 16

export function DecisionIcon() {
  return (
    <HandPalmIcon
      size={DECISION_ICON_SIZE}
      weight="fill"
      className={ASSISTANT_ACCENT_ICON}
      aria-hidden
    />
  )
}

function decisionTitle(read: ReviewEntry): string {
  const extension = read.approval?.request.extension
  if (extension) return `Give this read up to ${formatTimeLimit(extension.requestedSeconds)}?`
  return `Run this read on ${readTarget(read)}?`
}

export function DecisionCard({ read }: { read: ReviewEntry }) {
  const returnFocusRef = useContext(DockFocusContext)
  return (
    <div ref={returnFocusRef} className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <DecisionIcon />
        <strong
          tabIndex={-1}
          data-dock-focus-target
          className={joinClassNames([
            'min-w-0 flex-1 text-body font-semibold wrap-anywhere outline-none',
            ASSISTANT_STRONG,
          ])}
        >
          {decisionTitle(read)}
        </strong>
        <CopySqlButton statement={statementOf(read)} />
      </div>
      <DecisionDetail read={read} layout="card" />
    </div>
  )
}
