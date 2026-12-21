import { memo } from 'react'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_META,
  ASSISTANT_ROW_TOGGLE,
  ASSISTANT_SNIPPET,
  ASSISTANT_SNIPPET_CODE,
  ASSISTANT_SNIPPET_HEADER,
  QUERY_TONE_CLASSES,
} from '../../lib/class-names-assistant'
import type { FinishedOperation } from '../../stores/ai-store/sessions'
import { Button } from '../common/Button'
import {
  LABEL_SEPARATOR,
  statementOf,
  targetOf,
  terminalLabel,
  useHighlightedSql,
  useReadDeadlineSeconds,
} from './query-review-support'
import {
  plainTarget,
  queryMetricsText,
  queryStatus,
  QUERY_TONES,
  type QueryStatus,
} from './query-step-summary'
import { BoundValues, CopySqlButton } from './QuerySqlParts'
import type { ReviewEntry } from './step-groups'
import { describeCall, type EvidenceItem } from './tool-evidence-model'
import { ToolIcon } from './ToolIcon'

const SMALL_ICON_SIZE = 12

const STATUS_SUFFIXES: Record<QueryStatus, string> = {
  'needs approval': ' · needs approval',
  running: '…',
  failed: ' · failed',
  'timed out': ' · timed out',
  rejected: ' · rejected',
  stopped: ' · stopped',
  'not run': ' · not run',
  completed: '',
}

export interface SqlDisclosure {
  open: boolean
  onToggle: () => void
}

interface QueryStepRowProps {
  item: EvidenceItem
  review: ReviewEntry
  sql: SqlDisclosure | null
}

function finishedMetricsText(review: ReviewEntry): string {
  if (!review.finished) return ''
  return queryMetricsText(review.finished.metrics)
}

interface RowTextProps {
  item: EvidenceItem
  review: ReviewEntry
  target: string
}

function RowText({ item, review, target }: RowTextProps) {
  const status = queryStatus(review)
  const metrics = finishedMetricsText(review)
  return (
    <span className="min-w-0 wrap-anywhere">
      {describeCall(item)}
      {LABEL_SEPARATOR}
      {target}
      <span className={QUERY_TONE_CLASSES[QUERY_TONES[status]]}>{STATUS_SUFFIXES[status]}</span>
      {metrics && `${LABEL_SEPARATOR}${metrics}`}
    </span>
  )
}

function SqlToggleButton({ target, sql }: { target: string; sql: SqlDisclosure }) {
  const Caret = sql.open ? CaretDownIcon : CaretRightIcon
  const action = sql.open ? 'Hide SQL' : 'Show SQL'
  return (
    <Button
      variant="bare"
      aria-expanded={sql.open}
      aria-label={`${action} for ${target}`}
      onClick={sql.onToggle}
      className={ASSISTANT_ROW_TOGGLE}
    >
      <Caret size={SMALL_ICON_SIZE} aria-hidden />
      {action}
    </Button>
  )
}

function isCompleted(finished: FinishedOperation): boolean {
  return finished.terminal.terminal === 'completed'
}

function completedMetricsText(finished: FinishedOperation): string {
  if (!isCompleted(finished)) return ''
  return queryMetricsText(finished.metrics)
}

function SqlBlockHeading({ finished }: { finished: FinishedOperation }) {
  const deadlineSeconds = useReadDeadlineSeconds()
  const metrics = completedMetricsText(finished)
  return (
    <strong className="font-semibold">
      {terminalLabel(finished.terminal, deadlineSeconds)}
      {metrics && (
        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {LABEL_SEPARATOR}
          {metrics}
        </span>
      )}
    </strong>
  )
}

function QuerySqlBlock({ review, finished }: { review: ReviewEntry; finished: FinishedOperation }) {
  const statement = statementOf(review)
  const highlightedStatement = useHighlightedSql(statement)
  return (
    <div className={ACTIVITY_ROW_INDENT}>
      <div className={ASSISTANT_SNIPPET} data-testid="ai-query-step-sql">
        <div className={ASSISTANT_SNIPPET_HEADER}>
          <SqlBlockHeading finished={finished} />
          <CopySqlButton statement={statement} />
        </div>
        <pre className={ASSISTANT_SNIPPET_CODE}>{highlightedStatement}</pre>
        <BoundValues approval={review.approval} operation={review.operation} />
      </div>
    </div>
  )
}

export const QueryStepRow = memo(function QueryStepRow({ item, review, sql }: QueryStepRowProps) {
  const target = plainTarget(targetOf(review))
  const openFinished = sql?.open ? review.finished : null
  return (
    <div
      className="flex flex-col gap-2"
      data-testid="ai-query-step"
      data-status={queryStatus(review)}
    >
      <div className={ASSISTANT_META}>
        <ToolIcon tool={item.tool} />
        <RowText item={item} review={review} target={target} />
        {sql && <SqlToggleButton target={target} sql={sql} />}
      </div>
      {openFinished && <QuerySqlBlock review={review} finished={openFinished} />}
    </div>
  )
})
