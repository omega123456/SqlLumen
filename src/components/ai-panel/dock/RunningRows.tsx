import { useContext, useState } from 'react'
import type { OperationState } from '../../../lib/ai-commands'
import { joinClassNames } from '../../../lib/class-names'
import { ASSISTANT_STRONG } from '../../../lib/class-names-assistant'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { StatusSpinner } from '../../layout/status-bar/StatusIndicators'
import { OperationStateIcon } from '../activity/OperationStateIcon'
import { StatusText, type RowStatus } from '../activity/ActivityRowParts'
import { statementOf, useClockNow, type ReviewSource } from '../query-review-support'
import { plainTarget } from '../query-status'
import { ReadSql } from '../SqlParts'
import { DockFocusContext } from './dock-focus'
import type { DockWork } from './dock-model'
import { SqlToggle } from './SqlToggle'
import { StopControl } from './StopControl'
import { workProgress } from './work-progress'

const SHORT_STATUS_STATES = new Set<OperationState['state']>([
  'awaitingApproval',
  'queued',
  'running',
])

const SPINNING_STATES = new Set<OperationState['state']>([
  'awaitingApproval',
  'running',
  'stopping',
])

function WorkIcon({ state }: { state: OperationState['state'] }) {
  if (SPINNING_STATES.has(state)) return <StatusSpinner />
  return <OperationStateIcon state={state} />
}

const WORK_VERBS: Record<DockWork['kind'], string> = { read: 'Reading', tool: 'Using' }

function workTarget({ kind, operation }: DockWork): string {
  const { label, target } = operation.details
  if (!target) return label
  return kind === 'read' ? plainTarget(target) : `${label} on ${target}`
}

function useRowError(call: string): string | null {
  return useAssistantStore((state) => state.activityFeed.rowErrors[call] ?? null)
}

function StatusLine({ status }: { status: RowStatus }) {
  return (
    <div className="pb-1 pl-5.5 wrap-anywhere">
      <StatusText status={status} />
    </div>
  )
}

function RowHeading({ text }: { text: string }) {
  return (
    <span className={joinClassNames(['min-w-0 truncate text-row', ASSISTANT_STRONG])}>{text}</span>
  )
}

function RunningRow({ work }: { work: DockWork }) {
  const returnFocusRef = useContext(DockFocusContext)
  const now = useClockNow(true)
  const rowError = useRowError(work.operation.identity.call)
  const [isSqlOpen, setIsSqlOpen] = useState(false)
  const target = workTarget(work)
  const heading = `${WORK_VERBS[work.kind]} ${target}`
  const source: ReviewSource = { approval: null, operation: work.operation }
  const hasSql = statementOf(source) !== ''
  const state = work.operation.state.state
  const status = workProgress({ work: work, now: now, rowError: rowError })
  const isStatusInline = rowError === null && SHORT_STATUS_STATES.has(state)
  const hasStatusLine = !isStatusInline && state !== 'stopping'
  return (
    <li
      ref={returnFocusRef}
      tabIndex={-1}
      data-dock-focus-target
      className="flex flex-col outline-none"
      data-testid="ai-running-row"
      data-operation-state={state}
    >
      <div className="flex min-h-7 items-center gap-2">
        <WorkIcon state={state} />
        {hasSql && (
          <SqlToggle label={heading} isOpen={isSqlOpen} onToggle={() => setIsSqlOpen(!isSqlOpen)}>
            <RowHeading text={heading} />
          </SqlToggle>
        )}
        {!hasSql && (
          <div className="flex min-w-0 flex-1" title={heading}>
            <RowHeading text={heading} />
          </div>
        )}
        {isStatusInline && <StatusText status={status} />}
        <StopControl work={work} target={target} size="full" />
      </div>
      {hasStatusLine && <StatusLine status={status} />}
      {isSqlOpen && (
        <div className="pt-1 pr-2 pb-1 pl-5.5">
          <ReadSql source={source} sqlClassName="max-h-45" />
        </div>
      )}
    </li>
  )
}

export function RunningRows({ work }: { work: DockWork[] }) {
  return (
    <ul className="flex flex-col">
      {work.map((item) => (
        <RunningRow key={item.key} work={item} />
      ))}
    </ul>
  )
}
