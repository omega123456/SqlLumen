import { memo, useState, type ComponentType } from 'react'
import {
  ArrowsInLineVertical,
  CaretDown,
  CaretRight,
  Scissors,
  type IconProps,
} from '@phosphor-icons/react'
import type { CompactionMode, CompactionRecord } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_SUBTLE_TEXT,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import { Button } from '../common/Button'

const MARKER_ICON_SIZE = 14
const CARET_SIZE = 12
const COUNT_ARROW = '→'
const OVERFLOW_DETAIL = 'The model rejected the request as too long.'
const TRIMMED_DETAIL =
  'Older tool results were cut to one line and the oldest exchanges were dropped.'
const VIEW_SUMMARY_LABEL = 'View summary'

type ShownMode = Exclude<CompactionMode, 'failed'>

interface MarkerCopy {
  title: string
  Icon: ComponentType<IconProps>
}

const MARKER_COPY: Record<ShownMode, MarkerCopy> = {
  summarised: { title: 'Earlier messages summarised', Icon: ArrowsInLineVertical },
  trimmed: { title: 'Shortened without a summary', Icon: Scissors },
}

function compactionDetails(record: CompactionRecord): string[] {
  const details: string[] = []
  if (record.reason === 'providerOverflow') details.push(OVERFLOW_DETAIL)
  if (record.mode === 'trimmed') details.push(TRIMMED_DETAIL)
  return details
}

function messageCountLabel(record: CompactionRecord): string {
  return `${record.messagesBefore} ${COUNT_ARROW} ${record.messagesAfter} messages`
}

function SummaryDisclosure({ summary }: { summary: string }) {
  const [isExpanded, setIsExpanded] = useState(false)
  const Caret = isExpanded ? CaretDown : CaretRight
  return (
    <div className={joinClassNames(['flex flex-col gap-1.5', ACTIVITY_ROW_INDENT])}>
      <Button
        variant="bare"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded(!isExpanded)}
        className={joinClassNames([
          'inline-flex w-fit cursor-pointer items-center gap-1 rounded-control px-1 py-0.5 text-meta font-semibold text-light-primary hover:bg-light-fill-subtle-hover dark:text-dark-primary dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
        ])}
        data-testid="ai-compaction-summary-toggle"
      >
        <Caret size={CARET_SIZE} aria-hidden />
        {VIEW_SUMMARY_LABEL}
      </Button>
      {isExpanded && (
        <p
          className="rounded-card bg-light-surface-container-lowest px-3 py-2 text-meta wrap-anywhere whitespace-pre-wrap text-light-on-surface-variant dark:bg-dark-surface-container-lowest dark:text-dark-on-surface-variant"
          data-testid="ai-compaction-summary"
        >
          {summary}
        </p>
      )}
    </div>
  )
}

export interface CompactionMarkerProps {
  record: CompactionRecord
  summary: string | null
}

export const CompactionMarker = memo(function CompactionMarker({
  record,
  summary,
}: CompactionMarkerProps) {
  if (record.mode === 'failed') return null
  const { title, Icon } = MARKER_COPY[record.mode]
  return (
    <div className="flex flex-col gap-1" data-testid="ai-compaction-marker" data-mode={record.mode}>
      <div className={ASSISTANT_META}>
        <Icon size={MARKER_ICON_SIZE} aria-hidden className={ASSISTANT_ACCENT_ICON} />
        <span>{title}</span>
        <span className="tabular-nums">{messageCountLabel(record)}</span>
        <span
          aria-hidden
          className="h-px flex-1 bg-light-stroke-divider dark:bg-dark-stroke-divider"
        />
      </div>
      {compactionDetails(record).map((detail) => (
        <p key={detail} className={joinClassNames([ASSISTANT_SUBTLE_TEXT, ACTIVITY_ROW_INDENT])}>
          {detail}
        </p>
      ))}
      {summary && <SummaryDisclosure summary={summary} />}
    </div>
  )
})
