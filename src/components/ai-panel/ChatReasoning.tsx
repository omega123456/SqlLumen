import { Brain } from '@phosphor-icons/react'
import type { ReasoningLevel } from '../../lib/ai-commands'
import { AI_COMPOSER_QUIET_TEXT } from '../../lib/class-names-ai'
import { useSettingValue } from '../../stores/settings-store'
import {
  REASONING_LEVEL_SETTING_KEY,
  changeChatReasoning,
  reasoningChoices,
  reasoningLevelLabel,
  resolveReasoningLevel,
  type ChatReasoningChoiceValue,
} from '../../stores/ai-store/reasoning'
import { ComposerMenu } from './ComposerMenu'

const MENU_HEADING = 'Thinking effort'
const TRIGGER_ICON_SIZE = 14

export interface ChatReasoningProps {
  connectionId: string
  chatId: string
  reasoning: ReasoningLevel | null
  disabled?: boolean
}

export function ChatReasoning({
  connectionId,
  chatId,
  reasoning,
  disabled = false,
}: ChatReasoningProps) {
  const defaultLevel = resolveReasoningLevel(useSettingValue(REASONING_LEVEL_SETTING_KEY))
  const levelLabel = reasoningLevelLabel(reasoning ?? defaultLevel)
  const value: ChatReasoningChoiceValue = reasoning ?? 'inherit'
  return (
    <ComposerMenu<ChatReasoningChoiceValue>
      options={reasoningChoices(defaultLevel)}
      value={value}
      onChange={(choice) =>
        void changeChatReasoning({
          connectionId: connectionId,
          chatId: chatId,
          reasoning: choice === 'inherit' ? null : choice,
        })
      }
      ariaLabel={`${MENU_HEADING}: ${levelLabel}`}
      heading={MENU_HEADING}
      trigger={
        <>
          <Brain size={TRIGGER_ICON_SIZE} aria-hidden className="shrink-0" />
          <span className="truncate @max-composer-compact:hidden">{levelLabel}</span>
        </>
      }
      triggerTone={AI_COMPOSER_QUIET_TEXT}
      disabled={disabled}
      data-testid="ai-reasoning"
    />
  )
}
