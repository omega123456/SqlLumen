import type { RefCallback, RefObject } from 'react'
import { SquareIcon } from '@phosphor-icons/react'
import type { OperationSnapshot } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_META,
  ASSISTANT_ROW_ACTION,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import { stopActivityOperation } from '../../stores/ai-store/activity'
import { Button } from '../common/Button'
import { OperationStateIcon } from './activity/OperationStateIcon'
import {
  liveCallView,
  type LiveCallAction,
  type LiveCallSuffix,
  type LiveCallTrailing,
  type LiveCallView,
} from './live-call-model'
import { describeEvidence, type EvidenceItem, type LiveCallOperation } from './tool-evidence-model'
import { ToolIcon } from './ToolIcon'
import { useElapsedMs } from './use-live-call'

const STOP_ICON_SIZE = 10

const ACTION_LABELS: Record<LiveCallAction, string> = {
  stop: 'Stop',
  cancel: 'Cancel',
  retryStop: 'Try stop again',
}

type ActionVisibility = 'revealed' | 'reserved'

const ACTION_VISIBILITY: Record<ActionVisibility, string> = {
  revealed: '',
  reserved: 'invisible',
}

const ROW_ACTION = joinClassNames([ASSISTANT_ROW_ACTION, 'py-1 whitespace-nowrap', FOCUS_RING])

const STOPPING_TEXT =
  'shrink-0 px-1 py-1 text-meta whitespace-nowrap text-light-on-surface-variant outline-none dark:text-dark-on-surface-variant'

const ROW_WITH_TRAILING = joinClassNames([ASSISTANT_META, '-my-1'])

const STOP_FAILURE = joinClassNames([
  ACTIVITY_ROW_INDENT,
  'text-meta wrap-anywhere text-light-warning dark:text-dark-warning',
])

function stopOperation(operation: OperationSnapshot): void {
  void stopActivityOperation({
    operationId: operation.operationId,
    call: operation.identity.call,
  })
}

interface TrailingControlProps {
  trailing: LiveCallTrailing
  live: LiveCallOperation
  trailingRef: RefCallback<HTMLElement>
}

function TrailingControl({ trailing, live, trailingRef }: TrailingControlProps) {
  if (trailing.kind === 'none') return null
  if (trailing.kind === 'stopping') {
    return (
      <span ref={trailingRef} tabIndex={-1} className={STOPPING_TEXT}>
        Stopping…
      </span>
    )
  }
  const visibility: ActionVisibility = trailing.revealed ? 'revealed' : 'reserved'
  return (
    <Button
      ref={trailingRef}
      variant="bare"
      aria-label={`${ACTION_LABELS[trailing.action]} ${live.operation.details.label}`}
      aria-hidden={!trailing.revealed}
      className={joinClassNames([ROW_ACTION, ACTION_VISIBILITY[visibility]])}
      onClick={() => stopOperation(live.operation)}
      data-testid="ai-stop-call"
    >
      <SquareIcon size={STOP_ICON_SIZE} weight="fill" aria-hidden />
      {ACTION_LABELS[trailing.action]}
    </Button>
  )
}

interface CallIconProps {
  view: LiveCallView
  item: EvidenceItem
  live: LiveCallOperation
}

function CallIcon({ view, item, live }: CallIconProps) {
  if (view.icon === 'state') return <OperationStateIcon state={live.operation.state.state} />
  return <ToolIcon tool={item.tool} />
}

function Suffix({ suffix }: { suffix: LiveCallSuffix }) {
  return (
    <span className="tabular-nums" role={suffix.isElapsed ? 'timer' : undefined}>
      {suffix.text}
    </span>
  )
}

export interface LiveCallEvidenceProps {
  item: EvidenceItem
  live: LiveCallOperation
  startedAt: number | null
  rowRef: RefObject<HTMLDivElement | null>
  trailingRef: RefCallback<HTMLElement>
}

export function LiveCallEvidence({
  item,
  live,
  startedAt,
  rowRef,
  trailingRef,
}: LiveCallEvidenceProps) {
  const elapsedMs = useElapsedMs(startedAt)
  const view = liveCallView({ state: live.operation.state, elapsedMs: elapsedMs })
  const hasTrailing = view.trailing.kind !== 'none'
  return (
    <div
      ref={rowRef}
      tabIndex={-1}
      className="flex flex-col outline-none"
      data-testid="ai-tool-evidence"
      data-state={item.state}
      data-operation-state={live.operation.state.state}
    >
      <div className={hasTrailing ? ROW_WITH_TRAILING : ASSISTANT_META}>
        <CallIcon view={view} item={item} live={live} />
        <span className="min-w-0 flex-1 wrap-anywhere">
          {describeEvidence(item)}
          {view.suffix && <Suffix suffix={view.suffix} />}
        </span>
        <TrailingControl trailing={view.trailing} live={live} trailingRef={trailingRef} />
      </div>
      {view.stopFailure && <span className={STOP_FAILURE}>{view.stopFailure}</span>}
    </div>
  )
}
