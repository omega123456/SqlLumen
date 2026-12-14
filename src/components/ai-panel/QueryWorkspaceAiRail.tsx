import type { Ref } from 'react'
import { Sparkle } from '@phosphor-icons/react'
import { IconButton } from '../common/IconButton'

export interface QueryWorkspaceAiRailProps {
  isOpen: boolean
  onToggle: () => void
  triggerRef?: Ref<HTMLButtonElement>
}

export function QueryWorkspaceAiRail({ isOpen, onToggle, triggerRef }: QueryWorkspaceAiRailProps) {
  const label = isOpen ? 'Hide AI assistant' : 'Open AI assistant'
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
          <Sparkle size={16} weight="regular" />
        </IconButton>
      </div>
    </div>
  )
}
