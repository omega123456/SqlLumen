import type { ReactNode } from 'react'
import { GearSix, X } from '@phosphor-icons/react'
import { useSettingsStore } from '../../stores/settings-store'
import { IconButton } from '../common/IconButton'
import {
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_HEADER,
  ASSISTANT_HEADER_TITLE,
} from '../../lib/class-names-assistant'

export interface AiPanelHeaderProps {
  icon: ReactNode
  title: string
  closeLabel: string
  onClose: () => void
  testId?: string
}

export function AiPanelHeader({
  icon,
  title,
  closeLabel,
  onClose,
  testId = 'ai-panel-header',
}: AiPanelHeaderProps) {
  return (
    <div className={ASSISTANT_HEADER} data-testid={testId}>
      <span className={ASSISTANT_ACCENT_ICON} aria-hidden>
        {icon}
      </span>
      <h2 className={ASSISTANT_HEADER_TITLE}>{title}</h2>
      <div className="flex shrink-0 items-center gap-2">
        <IconButton
          onClick={() => useSettingsStore.getState().openDialog('ai')}
          title="AI settings"
          aria-label="Open AI settings"
          data-testid="ai-settings-button"
        >
          <GearSix size={16} weight="regular" />
        </IconButton>
        <IconButton
          onClick={onClose}
          title={closeLabel}
          aria-label={closeLabel}
          data-testid="ai-close-button"
        >
          <X size={16} weight="regular" />
        </IconButton>
      </div>
    </div>
  )
}
