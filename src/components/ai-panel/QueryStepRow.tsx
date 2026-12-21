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
import { describeCall, requestsLongerRead, type EvidenceItem } from './tool-evidence-model'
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

function statusSuffix(review: ReviewEntry, status: QueryStatus): string {
  const finished = review.finished
  const timedOut = finished?.terminal.terminal === 'timedOut'
  if (timedOut) {
    const label = terminalLabel(finished.terminal, finished.operation.details)
    return `${LABEL_SEPARATOR}${label.toLowerCase()}`
  }
  return STATUS_SUFFIXES[status]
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

function finishedMetricsText(item: EvidenceItem, finished: FinishedOperation): string {
  const timeLimit = finished.operation.details.timeLimitSeconds ?? null
  const extendedLimit = requestsLongerRead(item.input) ? timeLimit : null
  return queryMetricsText(finished.metrics, extendedLimit)
}

interface RowTextProps {
  item: EvidenceItem
  review: ReviewEntry
  target: string
}

function RowText({ item, review, target }: RowTextProps) {
  const status = queryStatus(review)
  const metrics = review.finished ? finishedMetricsText(item, review.finished) : ''
  return (
    <span className="min-w-0 wrap-anywhere">
      {describeCall(item)}
      {LABEL_SEPARATOR}
      {target}
      <span className={QUERY_TONE_CLASSES[QUERY_TONES[status]]}>
        {statusSuffix(review, status)}
      </span>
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

interface SqlBlockHeadingProps {
  finished: FinishedOperation
  item: EvidenceItem
}

function SqlBlockHeading({ finished, item }: SqlBlockHeadingProps) {
  const isCompleted = finished.terminal.terminal === 'completed'
  const metrics = isCompleted ? finishedMetricsText(item, finished) : ''
  return (
    <strong className="font-semibold">
      {terminalLabel(finished.terminal, finished.operation.details)}
      {metrics && (
        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {LABEL_SEPARATOR}
          {metrics}
        </span>
      )}
    </strong>
  )
}

function QuerySqlBlock({ review, finished, item }: SqlBlockHeadingProps & { review: ReviewEntry }) {
  const statement = statementOf(review)
  const highlightedStatement = useHighlightedSql(statement)
  return (
    <div className={ACTIVITY_ROW_INDENT}>
      <div className={ASSISTANT_SNIPPET} data-testid="ai-query-step-sql">
        <div className={ASSISTANT_SNIPPET_HEADER}>
          <SqlBlockHeading finished={finished} item={item} />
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
      {openFinished && <QuerySqlBlock review={review} finished={openFinished} item={item} />}
    </div>
  )
})
