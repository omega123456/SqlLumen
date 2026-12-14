import { setChatReasoning, type ReasoningLevel } from '../../lib/ai-commands'
import {
  refreshConnection,
  reportConnectionError,
  useAssistantStore,
  type AssistantStoreState,
} from './sessions'

export const REASONING_LEVEL_SETTING_KEY = 'ai.reasoningLevel'
export const REASONING_BUDGET_SETTING_KEY = 'ai.reasoningBudgetTokens'
export const DEFAULT_REASONING_LEVEL: ReasoningLevel = 'medium'
const INHERITED_REASONING_DESCRIPTION = 'Follows the level set in AI settings.'

export type ChatReasoningChoiceValue = 'inherit' | ReasoningLevel

export interface ReasoningLevelOption {
  value: ReasoningLevel
  label: string
  description: string
}

export interface ChatReasoningChoice {
  value: ChatReasoningChoiceValue
  label: string
  description?: string
}

const REASONING_LEVEL_LABELS: Record<ReasoningLevel, string> = {
  none: 'None',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
}

export const REASONING_LEVEL_OPTIONS: ReasoningLevelOption[] = [
  {
    value: 'none',
    label: REASONING_LEVEL_LABELS.none,
    description: 'Answers right away. Fastest.',
  },
  {
    value: 'low',
    label: REASONING_LEVEL_LABELS.low,
    description: 'Thinks briefly before answering.',
  },
  {
    value: 'medium',
    label: REASONING_LEVEL_LABELS.medium,
    description: 'Balances thinking and speed.',
  },
  {
    value: 'high',
    label: REASONING_LEVEL_LABELS.high,
    description: 'Thinks longer. Slower answers.',
  },
  {
    value: 'xhigh',
    label: REASONING_LEVEL_LABELS.xhigh,
    description: 'Thinks longest. Slowest answers.',
  },
]

export function reasoningLevelLabel(level: ReasoningLevel): string {
  return REASONING_LEVEL_LABELS[level]
}

export function resolveReasoningLevel(raw: string): ReasoningLevel {
  const match = REASONING_LEVEL_OPTIONS.find((option) => option.value === raw.trim())
  return match ? match.value : DEFAULT_REASONING_LEVEL
}

export function reasoningChoices(defaultLevel: ReasoningLevel): ChatReasoningChoice[] {
  return [
    {
      value: 'inherit',
      label: `Default (${reasoningLevelLabel(defaultLevel)})`,
      description: INHERITED_REASONING_DESCRIPTION,
    },
    ...REASONING_LEVEL_OPTIONS,
  ]
}

export interface ReasoningChange {
  connectionId: string
  chatId: string
  reasoning: ReasoningLevel | null
}

export interface ChatReasoningUpdate {
  chatId: string
  reasoning: ReasoningLevel | null
}

export function withChatReasoning(
  state: AssistantStoreState,
  { chatId, reasoning }: ChatReasoningUpdate
): Pick<AssistantStoreState, 'connections'> {
  const connections = { ...state.connections }
  for (const [connectionId, connection] of Object.entries(connections)) {
    const chats = connection.snapshot.chats.map((chat) =>
      chat.chat === chatId ? { ...chat, reasoning: reasoning } : chat
    )
    connections[connectionId] = { ...connection, snapshot: { ...connection.snapshot, chats } }
  }
  return { connections }
}

export async function changeChatReasoning(change: ReasoningChange): Promise<void> {
  const connection = useAssistantStore.getState().connections[change.connectionId]
  if (!connection) return
  try {
    const reasoning = await setChatReasoning({
      session: connection.snapshot.session,
      chat: change.chatId,
      reasoning: change.reasoning,
    })
    useAssistantStore.setState((state) =>
      withChatReasoning(state, { chatId: change.chatId, reasoning: reasoning })
    )
  } catch (error) {
    reportConnectionError(change.connectionId, error)
    await refreshConnection(change.connectionId)
  }
}
