import type { ReactNode } from 'react'
import { Hand, Hourglass, WarningCircle } from '@phosphor-icons/react'
import type { OperationState } from '../../../lib/ai-commands'
import { ASSISTANT_ACCENT_ICON } from '../../../lib/class-names-assistant'
import { StatusSpinner } from '../../layout/status-bar/StatusIndicators'

const STATE_ICON_SIZE = 14

const STATE_ICONS: Record<OperationState['state'], ReactNode> = {
  awaitingApproval: <Hand size={STATE_ICON_SIZE} className={ASSISTANT_ACCENT_ICON} aria-hidden />,
  queued: (
    <Hourglass
      size={STATE_ICON_SIZE}
      className="text-light-on-surface-variant dark:text-dark-on-surface-variant"
      aria-hidden
    />
  ),
  running: <StatusSpinner />,
  stopping: <StatusSpinner />,
  stopFailed: (
    <WarningCircle
      size={STATE_ICON_SIZE}
      className="text-light-warning dark:text-dark-warning"
      aria-hidden
    />
  ),
}

export function OperationStateIcon({ state }: { state: OperationState['state'] }) {
  return <span className="flex w-3.5 shrink-0 justify-center">{STATE_ICONS[state]}</span>
}
