import { useContext } from 'react'
import type { OperationState } from '../../../lib/ai-commands'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_HOVER,
  ASSISTANT_QUIET,
  ASSISTANT_STRONG,
} from '../../../lib/class-names-assistant'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { stopActivityOperation } from '../../../stores/ai-store/activity'
import { Button } from '../../common/Button'
import { DockFocusContext } from './dock-focus'
import type { DockWork } from './dock-model'

type StopSize = 'full' | 'compact'

const RUNNING_LABELS: Record<StopSize, Record<DockWork['kind'], string>> = {
  full: { read: 'Stop read', tool: 'Stop tool' },
  compact: { read: 'Stop', tool: 'Stop' },
}

const COMPACT_BUTTON = joinClassNames([
  'h-6 shrink-0 cursor-pointer rounded-control px-1.5 text-meta',
  ASSISTANT_STRONG,
  ASSISTANT_HOVER,
  FOCUS_RING,
])

function stopLabel(state: OperationState['state'], runningLabel: string): string | null {
  if (state === 'running') return runningLabel
  if (state === 'queued') return 'Cancel'
  if (state === 'stopFailed') return 'Try stop again'
  return null
}

export interface StopControlProps {
  work: DockWork
  target: string
  size: StopSize
}

export function StopControl({ work, target, size }: StopControlProps) {
  const returnFocusRef = useContext(DockFocusContext)
  const { operation } = work
  const state = operation.state.state
  if (state === 'stopping') {
    return (
      <span className={joinClassNames(['shrink-0 px-1.5 text-meta', ASSISTANT_QUIET])}>
        Stopping…
      </span>
    )
  }
  const label = stopLabel(state, RUNNING_LABELS[size][work.kind])
  if (!label) return null
  const isCompact = size === 'compact'
  return (
    <Button
      ref={returnFocusRef}
      variant={isCompact ? 'bare' : 'subtle'}
      size="sm"
      className={isCompact ? COMPACT_BUTTON : undefined}
      aria-label={`${label}: ${target}`}
      onClick={() =>
        void stopActivityOperation({
          operationId: operation.operationId,
          call: operation.identity.call,
        })
      }
      data-testid="ai-stop-operation"
    >
      {label}
    </Button>
  )
}
