import { memo, useEffect, useMemo, useState, type ComponentType } from 'react'
import { differenceInSeconds, secondsToMilliseconds } from 'date-fns'
import { Copy, Database, Stop } from '@phosphor-icons/react'
import type {
  ApprovalSnapshot,
  OperationKind,
  OperationSnapshot,
  OperationState,
  OperationTerminal,
} from '../../lib/ai-commands'
import { logFrontendError } from '../../lib/app-log-commands'
import {
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_SNIPPET,
  ASSISTANT_SNIPPET_CODE,
  ASSISTANT_SNIPPET_FOOTER,
  ASSISTANT_SNIPPET_HEADER,
  ASSISTANT_SUBTLE_TEXT,
} from '../../lib/class-names-assistant'
import { SQL_HIGHLIGHT_CLASS_NAMES } from '../../lib/sql-highlight-class-names'
import { SqlSyntaxHighlighter } from '../../lib/sql-syntax-highlighter'
import { answerApproval, stopActivityOperation } from '../../stores/ai-store/activity'
import type { FinishedOperation } from '../../stores/ai-store/sessions'
import {
  AI_READ_TIMEOUT_MAX,
  AI_READ_TIMEOUT_MIN,
  useSettingValue,
} from '../../stores/settings-store'
import { Button } from '../common/Button'

const DEFAULT_READ_DEADLINE_SECONDS = 60
const READ_TIMEOUT_SETTING_KEY = 'ai.assistant.readTimeoutSeconds'
const ELAPSED_TICK_MS = secondsToMilliseconds(1)

function parseDeadlineSeconds(raw: string): number {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return DEFAULT_READ_DEADLINE_SECONDS
  const parsed = Number(trimmed)
  return Math.min(AI_READ_TIMEOUT_MAX, Math.max(AI_READ_TIMEOUT_MIN, parsed))
}

const STATE_LABELS: Record<OperationState['state'], string> = {
  awaitingApproval: 'Awaiting approval',
  queued: 'Queued',
  running: 'Running',
  stopping: 'Stopping…',
  stopFailed: 'Stop failed',
}

const TERMINAL_LABELS: Record<OperationTerminal['terminal'], string> = {
  completed: 'Completed',
  failed: 'Failed',
  timedOut: 'Timed out',
  rejected: 'Rejected · nothing was sent to the database',
  cancelled: 'Cancelled',
  stopped: 'Stopped',
  invalidated: 'Not run',
  abandoned: 'Ended without a result',
}

const LABEL_SEPARATOR = ' · '

function operationStateLabel(state: OperationState): string {
  if (state.state === 'queued')
    return `${STATE_LABELS.queued}${LABEL_SEPARATOR}position ${state.position}`
  if (state.state === 'stopFailed')
    return `${STATE_LABELS.stopFailed}${LABEL_SEPARATOR}${state.message}`
  return STATE_LABELS[state.state]
}

type DeadlineSeconds = number | null

function terminalLabel(terminal: OperationTerminal, deadlineSeconds: DeadlineSeconds): string {
  const namesDeadline = terminal.terminal === 'timedOut' && deadlineSeconds !== null
  if (namesDeadline) return `Timed out after ${deadlineSeconds} s`
  if (terminal.terminal === 'failed')
    return `${TERMINAL_LABELS.failed}${LABEL_SEPARATOR}${terminal.message}`
  if (terminal.terminal === 'invalidated') {
    return `${TERMINAL_LABELS.invalidated}${LABEL_SEPARATOR}${terminal.reason}`
  }
  return TERMINAL_LABELS[terminal.terminal]
}

export interface QueryReviewProps {
  approval: ApprovalSnapshot | null
  operation: OperationSnapshot | null
  finished?: FinishedOperation | null
  stateSince?: number | null
  showTarget?: boolean
}

function useSecondsSince(startedAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt === null) return
    const timer = window.setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS)
    return () => window.clearInterval(timer)
  }, [startedAt])
  if (startedAt === null) return null
  return Math.max(0, differenceInSeconds(now, startedAt))
}

interface ReviewSource {
  approval: ApprovalSnapshot | null
  operation: OperationSnapshot | null
}

function statementOf({ approval, operation }: ReviewSource): string {
  return approval?.request.statement ?? operation?.details.statement ?? ''
}

function targetOf({ approval, operation }: ReviewSource): string {
  return approval?.request.target ?? operation?.details.target ?? operation?.details.label ?? ''
}

function stateLabel(
  props: QueryReviewProps,
  elapsed: number | null,
  deadlineSeconds: DeadlineSeconds
): string {
  if (props.finished) return terminalLabel(props.finished.terminal, deadlineSeconds)
  const state = props.operation?.state
  if (!state) return STATE_LABELS.awaitingApproval
  const label = operationStateLabel(state)
  const showsElapsed = state.state === 'running' && elapsed !== null
  return showsElapsed ? `${label}${LABEL_SEPARATOR}${elapsed} s` : label
}

async function copyStatement(statement: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(statement)
  } catch (error) {
    logFrontendError('[assistant] Copying the reviewed SQL failed:', error)
  }
}

function ReviewActions(
  props: QueryReviewProps & { elapsed: number | null; deadlineSeconds: DeadlineSeconds }
) {
  const { approval, operation, finished, elapsed, deadlineSeconds } = props
  if (finished) return null
  const state = operation?.state.state ?? 'awaitingApproval'
  const awaitingDecision = approval !== null && state === 'awaitingApproval'
  if (awaitingDecision) {
    return (
      <div className={ASSISTANT_SNIPPET_FOOTER}>
        <Button
          variant="accent"
          size="sm"
          onClick={() => void answerApproval({ approval: approval, decision: 'approve' })}
          data-testid="ai-approve-once"
        >
          Approve once
        </Button>
        <Button
          size="sm"
          onClick={() => void answerApproval({ approval: approval, decision: 'reject' })}
          data-testid="ai-reject"
        >
          Reject
        </Button>
      </div>
    )
  }
  if (!operation) return null
  return <StopAction operation={operation} elapsed={elapsed} deadlineSeconds={deadlineSeconds} />
}

const STOP_LABELS: Partial<Record<OperationState['state'], string>> = {
  queued: 'Cancel',
  running: 'Stop',
  stopping: 'Stopping…',
  stopFailed: 'Try stop again',
}

function StopAction({
  operation,
  elapsed,
  deadlineSeconds,
}: {
  operation: OperationSnapshot
  elapsed: number | null
  deadlineSeconds: DeadlineSeconds
}) {
  const label = STOP_LABELS[operation.state.state]
  if (!label) return null
  const remaining = remainingSeconds({
    operation: operation,
    elapsed: elapsed,
    deadlineSeconds: deadlineSeconds,
  })
  const showsRemaining = remaining > 0
  return (
    <div className={ASSISTANT_SNIPPET_FOOTER}>
      <Button
        size="sm"
        disabled={operation.state.state === 'stopping'}
        onClick={() => void stopActivityOperation(operation.operationId)}
        data-testid="ai-stop-operation"
      >
        <Stop size={14} aria-hidden />
        {label}
      </Button>
      {showsRemaining && <span className={ASSISTANT_SUBTLE_TEXT}>{remaining} s remaining</span>}
    </div>
  )
}

function BoundValues({ approval, operation }: ReviewSource) {
  const values = approval?.request.boundValues ?? operation?.details.boundValues ?? []
  if (values.length === 0) return null
  return (
    <ol
      className="flex flex-col gap-0.5 border-t border-light-stroke-control-bottom px-3 py-2 font-mono text-meta dark:border-dark-stroke-control-bottom"
      aria-label="Bound values in order"
    >
      {values.map((bound, index) => (
        <li key={`${index}-${bound.value}`} className="wrap-anywhere">
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {index + 1}. {bound.typeName}
          </span>{' '}
          {bound.value}
        </li>
      ))}
    </ol>
  )
}

function remainingSeconds({
  operation,
  elapsed,
  deadlineSeconds,
}: {
  operation: OperationSnapshot
  elapsed: number | null
  deadlineSeconds: DeadlineSeconds
}): number {
  const isRunning = operation.state.state === 'running'
  if (!isRunning) return 0
  if (elapsed === null) return 0
  if (deadlineSeconds === null) return 0
  return deadlineSeconds - elapsed
}

function useRunningSeconds(props: QueryReviewProps): number | null {
  const isRunning = !props.finished && props.operation?.state.state === 'running'
  const runningSince = isRunning ? (props.stateSince ?? null) : null
  return useSecondsSince(runningSince)
}

function RemoteCallReview(props: QueryReviewProps) {
  const elapsed = useRunningSeconds(props)
  return (
    <div className={ASSISTANT_SNIPPET} data-testid="ai-remote-call-review">
      <div className={ASSISTANT_SNIPPET_HEADER}>
        <strong className="font-semibold" role="status" aria-live="polite">
          {stateLabel(props, elapsed, null)}
        </strong>
      </div>
      <ReviewActions {...props} elapsed={elapsed} deadlineSeconds={null} />
    </div>
  )
}

function SqlReview(props: QueryReviewProps) {
  const { approval, showTarget = true } = props
  const deadlineSeconds = parseDeadlineSeconds(useSettingValue(READ_TIMEOUT_SETTING_KEY))
  const elapsed = useRunningSeconds(props)
  const statement = statementOf(props)
  const highlightedStatement = useMemo(
    () => SqlSyntaxHighlighter.highlightSql(statement, SQL_HIGHLIGHT_CLASS_NAMES),
    [statement]
  )
  return (
    <div className="flex flex-col gap-2" data-testid="ai-query-review">
      {showTarget && (
        <div className={ASSISTANT_META}>
          <Database size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
          <span className="truncate">{targetOf(props)}</span>
        </div>
      )}
      <div className={ASSISTANT_SNIPPET}>
        <div className={ASSISTANT_SNIPPET_HEADER}>
          <strong className="font-semibold" role="status" aria-live="polite">
            {stateLabel(props, elapsed, deadlineSeconds)}
          </strong>
          <Button variant="subtleMuted" size="xs" onClick={() => void copyStatement(statement)}>
            <Copy size={14} aria-hidden />
            Copy SQL
          </Button>
        </div>
        <pre className={ASSISTANT_SNIPPET_CODE} data-testid="ai-review-sql">
          {highlightedStatement}
        </pre>
        <BoundValues approval={approval} operation={props.operation} />
        <ReviewActions {...props} elapsed={elapsed} deadlineSeconds={deadlineSeconds} />
      </div>
      {approval && <p className={ASSISTANT_SUBTLE_TEXT}>{approval.request.limits}</p>}
    </div>
  )
}

const REVIEWS: Record<OperationKind, ComponentType<QueryReviewProps>> = {
  query: SqlReview,
  remoteCall: RemoteCallReview,
}

export const QueryReview = memo(function QueryReview(props: QueryReviewProps) {
  const Review = REVIEWS[props.operation?.details.kind ?? 'query']
  return <Review {...props} />
})
