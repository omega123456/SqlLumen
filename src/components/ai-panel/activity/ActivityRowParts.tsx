import type { ReactNode } from 'react'
import { CaretDown, CaretRight, Copy } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { reviewInChat } from '../../../stores/ai-store/activity'
import type { ActivityItem } from '../../../stores/ai-store/activity-sections'
import { Button } from '../../common/Button'
import { IconButton } from '../../common/IconButton'
import {
  boundValuesOf,
  copyStatement,
  useHighlightedSql,
  type ReviewSource,
} from '../query-review-support'
import type { DisplayedRow } from './displayed-rows'

const ROW =
  'flex flex-col gap-1.5 rounded-card px-3 py-2.5 hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover'

type RowMotion = 'live' | 'leaving'

const ROW_MOTION: Record<RowMotion, string> = {
  live: '',
  leaving: 'motion-safe:animate-fade-out motion-safe:window-blurred:animate-fade-out-paused',
}

const MUTED_TEXT = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'

const SQL_TEXT =
  'font-mono text-size-caption leading-5 text-light-on-surface dark:text-dark-on-surface'

const COLLAPSED_APPROVAL_LINES = 3
const CLAMPED_SQL_SUFFIX = ' …'
const LINE_BREAK = '\n'
const META_SEPARATOR = '·'

export type StatusTone = 'accent' | 'muted' | 'warning' | 'error'

const STATUS_TONE: Record<StatusTone, string> = {
  accent: 'text-light-primary dark:text-dark-primary',
  muted: MUTED_TEXT,
  warning: 'text-light-warning dark:text-dark-warning',
  error: 'text-light-error dark:text-dark-error',
}

export interface RowStatus {
  text: string
  tone: StatusTone
}

interface ActivityRowFrameProps {
  row: DisplayedRow
  children: ReactNode
}

export function ActivityRowFrame({ row, children }: ActivityRowFrameProps) {
  const motion: RowMotion = row.leaving ? 'leaving' : 'live'
  return (
    <div
      className={joinClassNames([ROW, ROW_MOTION[motion]])}
      inert={row.leaving}
      data-leaving={row.leaving}
      data-testid="ai-activity-item"
    >
      {children}
    </div>
  )
}

export function ChatLink({ item }: { item: ActivityItem }) {
  return (
    <Button
      variant="bare"
      className={joinClassNames([
        'min-w-0 flex-1 cursor-pointer truncate rounded-control bg-transparent p-0 text-left text-row font-semibold text-light-on-surface hover:underline dark:text-dark-on-surface',
        FOCUS_RING,
      ])}
      onClick={() => void reviewInChat({ connectionId: item.connectionId, chatId: item.chatId })}
      aria-label={`Open chat ${item.chatTitle}`}
      title="Open chat"
    >
      {item.chatTitle}
    </Button>
  )
}

export function StatusText({ status }: { status: RowStatus }) {
  return (
    <span
      className={joinClassNames(['shrink-0 text-meta tabular-nums', STATUS_TONE[status.tone]])}
      data-testid="ai-activity-status"
    >
      {status.text}
    </span>
  )
}

interface RowMetaProps {
  item: ActivityItem
  target: string
  showsConnection: boolean
  inlineStatus?: RowStatus
}

export function RowMeta({ item, target, showsConnection, inlineStatus }: RowMetaProps) {
  return (
    <div
      className={joinClassNames(['flex min-w-0 flex-1 items-center gap-1 text-meta', MUTED_TEXT])}
    >
      {showsConnection && (
        <span className="shrink-0">
          {item.connectionLabel} {META_SEPARATOR}
        </span>
      )}
      <span className="truncate">{target}</span>
      {inlineStatus && (
        <>
          <span aria-hidden>{META_SEPARATOR}</span>
          <StatusText status={inlineStatus} />
        </>
      )}
    </div>
  )
}

interface ExpandToggleProps {
  expanded: boolean
  onToggle: () => void
}

export function ExpandToggle({ expanded, onToggle }: ExpandToggleProps) {
  const label = expanded ? 'Hide full SQL' : 'Show full SQL'
  return (
    <IconButton
      size="sm"
      tone="mutedAccentOnHover"
      aria-expanded={expanded}
      aria-label={label}
      title={label}
      onClick={onToggle}
      data-testid="ai-activity-expand"
    >
      {expanded ? <CaretDown size={14} /> : <CaretRight size={14} />}
    </IconButton>
  )
}

function clampToCollapsedLines(statement: string): string {
  const lines = statement.split(LINE_BREAK)
  if (lines.length <= COLLAPSED_APPROVAL_LINES) return statement
  const shownLines = lines.slice(0, COLLAPSED_APPROVAL_LINES).join(LINE_BREAK)
  return `${shownLines}${CLAMPED_SQL_SUFFIX}`
}

export function OneLineSql({ text }: { text: string }) {
  const firstLine = text.split(LINE_BREAK)[0]
  const highlighted = useHighlightedSql(firstLine)
  return <code className={joinClassNames(['block truncate', SQL_TEXT])}>{highlighted}</code>
}

function BoundValuesLine(source: ReviewSource) {
  const values = boundValuesOf(source)
  return (
    <ol className="flex min-w-0 flex-wrap gap-x-3 font-mono" aria-label="Bound values in order">
      {values.map((bound, index) => (
        <li key={`${index}-${bound.value}`} className="wrap-anywhere">
          {index + 1}. {bound.typeName} {bound.value}
        </li>
      ))}
    </ol>
  )
}

interface SqlWellProps {
  source: ReviewSource
  statement: string
  expanded: boolean
}

export function SqlWell({ source, statement, expanded }: SqlWellProps) {
  const shownStatement = expanded ? statement : clampToCollapsedLines(statement)
  const highlighted = useHighlightedSql(shownStatement)
  return (
    <div className="flex flex-col rounded-card bg-light-surface-container dark:bg-dark-surface-container">
      <pre
        className={joinClassNames(['px-2.5 py-2 whitespace-pre-wrap wrap-anywhere', SQL_TEXT])}
        data-testid="ai-review-sql"
      >
        {highlighted}
      </pre>
      {expanded && (
        <div
          className={joinClassNames([
            'flex items-center justify-between gap-2 px-2.5 pb-1.5 text-meta',
            MUTED_TEXT,
          ])}
        >
          <BoundValuesLine approval={source.approval} operation={source.operation} />
          <Button variant="subtleMuted" size="xs" onClick={() => void copyStatement(statement)}>
            <Copy size={14} aria-hidden />
            Copy SQL
          </Button>
        </div>
      )}
    </div>
  )
}
