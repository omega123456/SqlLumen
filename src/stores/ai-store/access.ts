import {
  fetchAccessDefaults,
  saveAccessDefaults,
  setChatAccess,
  type AccessDefaults,
  type AccessOverrides,
  type ChatAccessSnapshot,
} from '../../lib/ai-commands'
import {
  refreshAllConnections,
  refreshConnection,
  reportConnectionError,
  useAssistantStore,
  type AssistantStoreState,
} from './sessions'

export const ALLOW_SELECT_SETTING_KEY = 'ai.assistant.allowSelect'
export const REQUIRE_APPROVAL_SETTING_KEY = 'ai.assistant.requireApproval'
export const ACCESS_SETTING_KEYS = [ALLOW_SELECT_SETTING_KEY, REQUIRE_APPROVAL_SETTING_KEY]

const TRUE_SETTING = 'true'

export type AccessMode = 'off' | 'ask' | 'auto'

export const ACCESS_MODES: AccessMode[] = ['off', 'ask', 'auto']

export interface AccessModeText {
  short: string
  title: string
  description: string
}

export const ACCESS_MODE_TEXT: Record<AccessMode, AccessModeText> = {
  off: {
    short: 'Reads off',
    title: 'No database reads',
    description: 'The assistant answers from the schema only and never runs a query.',
  },
  ask: {
    short: 'Ask first',
    title: 'Ask before each read',
    description: 'Each SELECT waits for your approval in the chat.',
  },
  auto: {
    short: 'Auto-read',
    title: 'Read without asking',
    description: 'SELECT queries run straight away. Use on databases you trust.',
  },
}

export const ACCESS_MODE_OVERRIDES: Record<AccessMode, AccessOverrides> = {
  off: { allowSelect: 'off', requireApproval: 'inherit' },
  ask: { allowSelect: 'on', requireApproval: 'on' },
  auto: { allowSelect: 'on', requireApproval: 'off' },
}

export function accessModeOf(access: ChatAccessSnapshot): AccessMode {
  if (!access.effective.allowSelect) return 'off'
  if (access.effective.requireApproval) return 'ask'
  return 'auto'
}

export function defaultsFromSettings(read: (key: string) => string): AccessDefaults {
  return {
    allowSelect: read(ALLOW_SELECT_SETTING_KEY) === TRUE_SETTING,
    requireApproval: read(REQUIRE_APPROVAL_SETTING_KEY) === TRUE_SETTING,
  }
}

export interface AccessChange {
  connectionId: string
  chatId: string
  overrides: AccessOverrides
}

export interface ChatAccessUpdate {
  chatId: string
  access: ChatAccessSnapshot
}

export function withChatAccess(
  state: AssistantStoreState,
  { chatId, access }: ChatAccessUpdate
): Pick<AssistantStoreState, 'connections'> {
  const connections = { ...state.connections }
  for (const [connectionId, connection] of Object.entries(connections)) {
    const chats = connection.snapshot.chats.map((chat) =>
      chat.chat === chatId ? { ...chat, access: access } : chat
    )
    connections[connectionId] = { ...connection, snapshot: { ...connection.snapshot, chats } }
  }
  return { connections }
}

export async function changeChatAccess(change: AccessChange): Promise<void> {
  const connection = useAssistantStore.getState().connections[change.connectionId]
  if (!connection) return
  try {
    const access = await setChatAccess({
      session: connection.snapshot.session,
      chat: change.chatId,
      overrides: change.overrides,
    })
    useAssistantStore.setState((state) =>
      withChatAccess(state, { chatId: change.chatId, access: access })
    )
  } catch (error) {
    reportConnectionError(change.connectionId, error)
    await refreshConnection(change.connectionId)
  }
}

export function loadAccessDefaults(): Promise<AccessDefaults> {
  return fetchAccessDefaults()
}

export async function applyAccessDefaults(defaults: AccessDefaults): Promise<AccessDefaults> {
  const saved = await saveAccessDefaults(defaults)
  await refreshAllConnections()
  return saved
}
