import type { Ref } from 'react'
import { SparkleIcon } from '@phosphor-icons/react'
import { useAssistantStore } from '../../stores/ai-store/sessions'
import { IconButton } from '../common/IconButton'

const RAIL_ICON_SIZE = 16

export interface QueryWorkspaceAiRailProps {
  connectionId: string
  isOpen: boolean
  onToggle: () => void
  triggerRef?: Ref<HTMLButtonElement>
}

function useNeedsApproval(connectionId: string): boolean {
  return useAssistantStore((state) =>
    Object.values(state.approvals).some(
      (approval) => approval.request.identity.connectionId === connectionId
    )
  )
}

function railLabel(isOpen: boolean, needsApproval: boolean): string {
  if (isOpen) return 'Hide AI assistant'
  if (needsApproval) return 'Open AI assistant, approval needed'
  return 'Open AI assistant'
}

export function QueryWorkspaceAiRail({
  connectionId,
  isOpen,
  onToggle,
  triggerRef,
}: QueryWorkspaceAiRailProps) {
  const needsApproval = useNeedsApproval(connectionId)
  const showsApprovalDot = needsApproval && !isOpen
  const label = railLabel(isOpen, needsApproval)
  return (
    <div
      className="flex min-h-0 w-11 shrink-0 flex-col border-l border-light-stroke-divider bg-light-surface-container dark:border-dark-stroke-divider dark:bg-dark-surface-container"
      data-testid="ai-workspace-sidebar"
    >
      <div
        className="flex w-full flex-1 flex-col items-center pt-1.5"
        data-testid="ai-workspace-rail"
      >
        <IconButton
          ref={triggerRef}
          size="lg"
          title={label}
          aria-label={label}
          aria-expanded={isOpen}
          data-testid="ai-sidebar-expand"
          onClick={onToggle}
        >
          <span className="relative flex">
            <SparkleIcon size={RAIL_ICON_SIZE} weight="regular" />
            {showsApprovalDot && (
              <span
                className="absolute -top-1 -right-1 size-2 rounded-pill bg-light-primary dark:bg-dark-primary"
                data-testid="ai-approval-dot"
              />
            )}
          </span>
        </IconButton>
      </div>
    </div>
  )
}
