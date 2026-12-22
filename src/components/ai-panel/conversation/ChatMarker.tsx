import { memo, useState } from 'react'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import type { CompactionMode, CompactionRecord } from '../../../lib/ai-commands'
import { qualifiedScopeLabel } from '../../../lib/assistant-scope-display'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_DETAIL_TEXT,
  ASSISTANT_DIVIDER,
  ASSISTANT_HOVER,
  ASSISTANT_QUIET,
} from '../../../lib/class-names-assistant'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { Button } from '../../common/Button'
import type { MarkerEntry } from './conversation-turns'

const CARET_SIZE = 12
const COUNT_ARROW = '→'
const SCOPE_SEPARATOR = ', '
const OVERFLOW_DETAIL = 'The model rejected the request as too long.'
const TRIMMED_DETAIL =
  'Older tool results were cut to one line and the oldest exchanges were dropped.'

const COMPACTION_TITLES: Record<Exclude<CompactionMode, 'failed'>, string> = {
  summarised: 'Earlier messages summarised',
  trimmed: 'Shortened without a summary',
}

function compactionDetails(record: CompactionRecord, summary: string | null): string[] {
  const details: string[] = []
  if (record.reason === 'providerOverflow') details.push(OVERFLOW_DETAIL)
  if (record.mode === 'trimmed') details.push(TRIMMED_DETAIL)
  if (summary) details.push(summary)
  return details
}

function MarkerRule() {
  return (
    <span aria-hidden className="h-px flex-1 bg-light-stroke-divider dark:bg-dark-stroke-divider" />
  )
}

interface MarkerLineProps {
  title: string
  details: string[]
  testId: string
}

function MarkerLine({ title, details, testId }: MarkerLineProps) {
  const [isOpen, setIsOpen] = useState(false)
  const hasDetails = details.length > 0
  const Caret = isOpen ? CaretDownIcon : CaretRightIcon
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      <div className={joinClassNames(['flex items-center gap-3 text-meta', ASSISTANT_QUIET])}>
        <MarkerRule />
        {hasDetails && (
          <Button
            variant="bare"
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
            className={joinClassNames([
              'flex h-6 cursor-pointer items-center gap-1 rounded-control px-1.5 tabular-nums',
              ASSISTANT_HOVER,
              FOCUS_RING,
            ])}
          >
            {title}
            <Caret size={CARET_SIZE} aria-hidden />
          </Button>
        )}
        {!hasDetails && <span className="py-1 text-center tabular-nums">{title}</span>}
        <MarkerRule />
      </div>
      {isOpen && (
        <div className={joinClassNames(['flex flex-col gap-1 border-b pb-3', ASSISTANT_DIVIDER])}>
          {details.map((detail) => (
            <p key={detail} className={ASSISTANT_DETAIL_TEXT}>
              {detail}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export const ChatMarker = memo(function ChatMarker({ entry }: { entry: MarkerEntry }) {
  if (entry.kind === 'instructionsUpdate') {
    const scopes = entry.scopes.map(qualifiedScopeLabel).join(SCOPE_SEPARATOR)
    return (
      <MarkerLine
        title={`Instructions updated: ${scopes}`}
        details={[]}
        testId="ai-instructions-updated"
      />
    )
  }
  const { record, summary } = entry
  if (record.mode === 'failed') return null
  const counts = `${record.messagesBefore} ${COUNT_ARROW} ${record.messagesAfter}`
  return (
    <MarkerLine
      title={`${COMPACTION_TITLES[record.mode]} · ${counts}`}
      details={compactionDetails(record, summary)}
      testId="ai-compaction-marker"
    />
  )
})
