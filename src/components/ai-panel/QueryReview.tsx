import { memo } from 'react'
import { differenceInSeconds } from 'date-fns'
import { Database, Stop } from '@phosphor-icons/react'
import type { ApprovalSnapshot, OperationSnapshot, OperationState } from '../../lib/ai-commands'
import {
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_SNIPPET,
  ASSISTANT_SNIPPET_CODE,
  ASSISTANT_SNIPPET_FOOTER,
  ASSISTANT_SNIPPET_HEADER,
  ASSISTANT_SUBTLE_TEXT,
} from '../../lib/class-names-assistant'
import { formatTimeLimit } from '../../lib/elapsed-time'
import { answerApproval, stopActivityOperation } from '../../stores/ai-store/activity'
import type { FinishedOperation } from '../../stores/ai-store/sessions'
import { Button } from '../common/Button'
import { ReadExtensionReason } from './ReadExtensionReason'
import {
  approveOnceLabel,
  LABEL_SEPARATOR,
  statementOf,
  targetOf,
  terminalLabel,
  useClockNow,
  useHighlightedSql,
} from './query-review-support'
import { BoundValues, CopySqlButton } from './QuerySqlParts'

const STATE_LABELS: Record<OperationState['state'], string> = {
  awaitingApproval: 'Awaiting approval',
  queued: 'Queued',
  running: 'Running',
  stopping: 'Stopping…',
  stopFailed: 'Stop failed',
}

function operationStateLabel(state: OperationState): string {
  if (state.state === 'queued')
    return `${STATE_LABELS.queued}${LABEL_SEPARATOR}position ${state.position}`
  if (state.state === 'stopFailed')
    return `${STATE_LABELS.stopFailed}${LABEL_SEPARATOR}${state.message}`
  return STATE_LABELS[state.state]
}

export interface QueryReviewProps {
  approval: ApprovalSnapshot | null
  operation: OperationSnapshot | null
  finished?: FinishedOperation | null
  stateSince?: number | null
  showTarget?: boolean
}

function useSecondsSince(startedAt: number | null): number | null {
  const now = useClockNow(startedAt !== null)
  if (startedAt === null) return null
  return Math.max(0, differenceInSeconds(now, startedAt))
}

function pendingApproval(props: QueryReviewProps): ApprovalSnapshot | null {
  if (props.finished) return null
  const state = props.operation?.state.state ?? 'awaitingApproval'
  if (state !== 'awaitingApproval') return null
  return props.approval
}

function stateLabel(props: QueryReviewProps): string {
  const { finished, operation } = props
  if (finished) return terminalLabel(finished.terminal, finished.operation.details)
  const extension = pendingApproval(props)?.request.extension
  if (extension)
    return `Needs more time${LABEL_SEPARATOR}up to ${formatTimeLimit(extension.requestedSeconds)}`
  if (!operation) return STATE_LABELS.awaitingApproval
  return operationStateLabel(operation.state)
}

function elapsedSuffix(elapsed: number | null): string {
  if (elapsed === null) return ''
  return `${LABEL_SEPARATOR}${elapsed} s`
}

interface StateHeadingProps {
  label: string
  elapsed: number | null
}

function StateHeading({ label, elapsed }: StateHeadingProps) {
  return (
    <strong className="font-semibold">
      <span role="status" aria-live="polite">
        {label}
      </span>
      {elapsedSuffix(elapsed)}
    </strong>
  )
}

function ReviewActions(props: QueryReviewProps & { elapsed: number | null }) {
  const { operation, finished, elapsed } = props
  if (finished) return null
  const approval = pendingApproval(props)
  if (approval) {
    return (
      <div className={ASSISTANT_SNIPPET_FOOTER}>
        <Button
          variant="accent"
          size="sm"
          onClick={() => void answerApproval({ approval: approval, decision: 'approve' })}
          data-testid="ai-approve-once"
        >
          {approveOnceLabel(approval)}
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
  return <StopAction operation={operation} elapsed={elapsed} />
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
}: {
  operation: OperationSnapshot
  elapsed: number | null
}) {
  const label = STOP_LABELS[operation.state.state]
  if (!label) return null
  const remaining = remainingSeconds(operation, elapsed)
  const showsRemaining = remaining > 0
  return (
    <div className={ASSISTANT_SNIPPET_FOOTER}>
      <Button
        size="sm"
        disabled={operation.state.state === 'stopping'}
        onClick={() =>
          void stopActivityOperation({
            operationId: operation.operationId,
            call: operation.identity.call,
          })
        }
        data-testid="ai-stop-operation"
      >
        <Stop size={14} aria-hidden />
        {label}
      </Button>
      {showsRemaining && <span className={ASSISTANT_SUBTLE_TEXT}>{remaining} s remaining</span>}
    </div>
  )
}

function remainingSeconds(operation: OperationSnapshot, elapsed: number | null): number {
  if (elapsed === null) return 0
  const timeLimit = operation.details.timeLimitSeconds ?? null
  if (timeLimit === null) return 0
  return timeLimit - elapsed
}

function useRunningSeconds(props: QueryReviewProps): number | null {
  const isRunning = !props.finished && props.operation?.state.state === 'running'
  const runningSince = isRunning ? (props.stateSince ?? null) : null
  return useSecondsSince(runningSince)
}

function SqlReview(props: QueryReviewProps) {
  const { approval, showTarget = true } = props
  const extension = pendingApproval(props)?.request.extension
  const elapsed = useRunningSeconds(props)
  const statement = statementOf(props)
  const highlightedStatement = useHighlightedSql(statement)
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
          <StateHeading label={stateLabel(props)} elapsed={elapsed} />
          <CopySqlButton statement={statement} />
        </div>
        {extension && (
          <div className="border-b border-light-stroke-control-bottom px-3 py-2 dark:border-dark-stroke-control-bottom">
            <ReadExtensionReason extension={extension} />
          </div>
        )}
        <pre className={ASSISTANT_SNIPPET_CODE} data-testid="ai-review-sql">
          {highlightedStatement}
        </pre>
        <BoundValues approval={approval} operation={props.operation} />
        <ReviewActions {...props} elapsed={elapsed} />
      </div>
      {approval && <p className={ASSISTANT_SUBTLE_TEXT}>{approval.request.limits}</p>}
    </div>
  )
}

export const QueryReview = memo(function QueryReview(props: QueryReviewProps) {
  return <SqlReview {...props} />
})
