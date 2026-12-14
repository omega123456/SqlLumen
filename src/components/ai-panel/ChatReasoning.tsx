import { useId } from 'react'
import type { ReasoningLevel } from '../../lib/ai-commands'
import { useSettingValue } from '../../stores/settings-store'
import {
  REASONING_LEVEL_SETTING_KEY,
  changeChatReasoning,
  reasoningChoices,
  reasoningLevelLabel,
  resolveReasoningLevel,
  type ChatReasoningChoiceValue,
} from '../../stores/ai-store/reasoning'
import { Dropdown } from '../common/Dropdown'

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
  const id = useId()
  const defaultLevel = resolveReasoningLevel(useSettingValue(REASONING_LEVEL_SETTING_KEY))
  const effectiveLevel = reasoning ?? defaultLevel
  const value: ChatReasoningChoiceValue = reasoning ?? 'inherit'
  return (
    <Dropdown<ChatReasoningChoiceValue>
      id={id}
      ariaLabel="Reasoning level for this chat"
      options={reasoningChoices(defaultLevel)}
      value={value}
      onChange={(choice) =>
        void changeChatReasoning({
          connectionId: connectionId,
          chatId: chatId,
          reasoning: choice === 'inherit' ? null : choice,
        })
      }
      disabled={disabled}
      triggerSize="filter"
      triggerWidth="auto"
      renderTriggerValue={() => `Reasoning: ${reasoningLevelLabel(effectiveLevel)}`}
      data-testid="ai-reasoning"
    />
  )
}
