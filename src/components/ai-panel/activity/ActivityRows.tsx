import { useState, type ReactNode } from 'react'
import { Hand, Hourglass, Stop, WarningCircle } from '@phosphor-icons/react'
import { differenceInMilliseconds, secondsToMilliseconds } from 'date-fns'
import type { OperationSnapshot, OperationState } from '../../../lib/ai-commands'
import { joinClassNames } from '../../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_SUBTLE_TEXT,
} from '../../../lib/class-names-assistant'
import { answerApproval, stopActivityOperation } from '../../../stores/ai-store/activity'
import type {
  ActivityItem,
  ApprovalItem,
  ProgressItem,
} from '../../../stores/ai-store/activity-sections'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { Button } from '../../common/Button'
import { StatusSpinner } from '../../layout/status-bar/StatusIndicators'
import { statementOf } from '../query-review-support'
import {
  ActivityRowFrame,
  ChatLink,
  ExpandToggle,
  OneLineSql,
  RowMeta,
  SqlWell,
  StatusText,
  type RowStatus,
} from './ActivityRowParts'
import type { DisplayedRow } from './displayed-rows'
import { DeadlineBar } from './DeadlineBar'
import { progressStatus, type RowClock } from './progress-status'

const ROW_ICON_SIZE = 14
const NEEDS_APPROVAL_STATUS: RowStatus = { text: 'Needs your approval', tone: 'accent' }

export interface ActivityRowProps<TItem extends ActivityItem> {
  row: DisplayedRow<TItem>
  showsConnection: boolean
}

function useRowError(call: string): string | null {
  return useAssistantStore((state) => state.activityFeed.rowErrors[call] ?? null)
}

function approvalStatus(rowError: string | null): RowStatus {
  if (rowError !== null) return { text: rowError, tone: 'error' }
  return NEEDS_APPROVAL_STATUS
}

export function ApprovalRow({ row, showsConnection }: ActivityRowProps<ApprovalItem>) {
  const [expanded, setExpanded] = useState(false)
  const rowError = useRowError(row.item.call)
  const { item } = row
  const approval = item.approval
  return (
    <ActivityRowFrame row={row}>
      <div className="flex items-center gap-2">
        <Hand size={ROW_ICON_SIZE} weight="fill" className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <ChatLink item={item} />
        <ExpandToggle expanded={expanded} onToggle={() => setExpanded(!expanded)} />
      </div>
      <div className={ACTIVITY_ROW_INDENT}>
        <RowMeta
          item={item}
          target={approval.request.target}
          showsConnection={showsConnection}
          inlineStatus={approvalStatus(rowError)}
        />
      </div>
      <div className={joinClassNames(['flex flex-col gap-2', ACTIVITY_ROW_INDENT])}>
        <SqlWell source={item} statement={approval.request.statement} expanded={expanded} />
        {expanded && <span className={ASSISTANT_SUBTLE_TEXT}>{approval.request.limits}</span>}
        <div className="flex items-center gap-1">
          <Button
            variant="accent"
            size="sm"
            onClick={() => void answerApproval({ approval: approval, decision: 'approve' })}
            data-testid="ai-approve-once"
          >
            Approve once
          </Button>
          <Button
            variant="subtle"
            size="sm"
            onClick={() => void answerApproval({ approval: approval, decision: 'reject' })}
            data-testid="ai-reject"
          >
            Reject
          </Button>
        </div>
      </div>
    </ActivityRowFrame>
  )
}

const STOP_LABELS: Partial<Record<OperationState['state'], string>> = {
  queued: 'Cancel',
  running: 'Stop',
  stopping: 'Stopping…',
  stopFailed: 'Try again',
}

const STATE_ICONS: Record<OperationState['state'], ReactNode> = {
  awaitingApproval: <Hand size={ROW_ICON_SIZE} className={ASSISTANT_ACCENT_ICON} aria-hidden />,
  queued: (
    <Hourglass
      size={ROW_ICON_SIZE}
      className="text-light-on-surface-variant dark:text-dark-on-surface-variant"
      aria-hidden
    />
  ),
  running: <StatusSpinner />,
  stopping: <StatusSpinner />,
  stopFailed: (
    <WarningCircle
      size={ROW_ICON_SIZE}
      className="text-light-warning dark:text-dark-warning"
      aria-hidden
    />
  ),
}

function StopButton({ operation }: { operation: OperationSnapshot }) {
  const label = STOP_LABELS[operation.state.state]
  if (!label) return null
  return (
    <Button
      size="sm"
      variant="subtle"
      disabled={operation.state.state === 'stopping'}
      onClick={() =>
        void stopActivityOperation({
          operationId: operation.operationId,
          call: operation.identity.call,
        })
      }
      data-testid="ai-stop-operation"
    >
      <Stop size={ROW_ICON_SIZE} aria-hidden />
      {label}
    </Button>
  )
}

function elapsedMs(item: ActivityItem, now: number): number {
  const startedAt = item.stateSince ?? now
  return Math.max(0, differenceInMilliseconds(now, startedAt))
}

interface ProgressRowProps extends ActivityRowProps<ProgressItem> {
  clock: RowClock
}

export function ProgressRow({ row, showsConnection, clock }: ProgressRowProps) {
  const [expanded, setExpanded] = useState(false)
  const rowError = useRowError(row.item.call)
  const { item } = row
  const operation = item.operation
  const statement = statementOf(item)
  const hasStatement = statement.length > 0
  const deadlineMs = secondsToMilliseconds(clock.deadlineSeconds)
  const progress = progressStatus({
    operation: operation,
    elapsedMs: elapsedMs(item, clock.now),
    rowError: rowError,
    deadlineMs: deadlineMs,
  })
  return (
    <ActivityRowFrame row={row}>
      <div className="flex items-center gap-2">
        <span className="flex w-3.5 shrink-0 justify-center">
          {STATE_ICONS[operation.state.state]}
        </span>
        <ChatLink item={item} />
        <StopButton operation={operation} />
        {hasStatement && (
          <ExpandToggle expanded={expanded} onToggle={() => setExpanded(!expanded)} />
        )}
      </div>
      <div className={joinClassNames(['flex flex-col gap-1', ACTIVITY_ROW_INDENT])}>
        <div className="flex items-center gap-2">
          <RowMeta
            item={item}
            target={operation.details.target ?? operation.details.label}
            showsConnection={showsConnection}
          />
          <StatusText status={progress.status} />
        </div>
        {expanded && <SqlWell source={item} statement={statement} expanded={true} />}
        {!expanded && <OneLineSql text={hasStatement ? statement : operation.details.label} />}
        {progress.deadline && <DeadlineBar deadline={progress.deadline} />}
      </div>
    </ActivityRowFrame>
  )
}
