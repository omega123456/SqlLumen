import {
  fetchAccessDefaults,
  saveAccessDefaults,
  setChatAccess,
  type AccessDefaults,
  type AccessOverrides,
  type AccessSetting,
  type ChatAccessSnapshot,
} from '../../lib/ai-commands'
import {
  refreshAllConnections,
  refreshConnection,
  reportConnectionError,
  useAssistantStore,
  type AssistantStoreState,
} from './sessions'

export type AccessKind = keyof AccessOverrides

export const ALLOW_SELECT_SETTING_KEY = 'ai.assistant.allowSelect'
export const REQUIRE_APPROVAL_SETTING_KEY = 'ai.assistant.requireApproval'
export const ACCESS_SETTING_KEYS = [ALLOW_SELECT_SETTING_KEY, REQUIRE_APPROVAL_SETTING_KEY]

const TRUE_SETTING = 'true'
const ON_LABEL = 'On'
const OFF_LABEL = 'Off'
const INHERITED_SUFFIX = 'inherited'
const CHAT_SUFFIX = 'this chat'
const LABEL_SEPARATOR = ' · '

export const ACCESS_KIND_LABELS: Record<AccessKind, string> = {
  allowSelect: 'SELECT',
  requireApproval: 'Approval',
}

export const ACCESS_KIND_TITLES: Record<AccessKind, string> = {
  allowSelect: 'Allow SELECT',
  requireApproval: 'Require approval',
}

export function onOffLabel(value: boolean): string {
  return value ? ON_LABEL : OFF_LABEL
}

export function accessSourceLabel(setting: AccessSetting): string {
  return setting === 'inherit' ? INHERITED_SUFFIX : CHAT_SUFFIX
}

export function accessSummary(access: ChatAccessSnapshot, kind: AccessKind): string {
  const value = onOffLabel(access.effective[kind])
  return `${value}${LABEL_SEPARATOR}${accessSourceLabel(access.overrides[kind])}`
}

export interface AccessChoice {
  value: AccessSetting
  label: string
}

export function accessChoices(defaultValue: boolean): AccessChoice[] {
  return [
    { value: 'inherit', label: `Inherit (${onOffLabel(defaultValue)})` },
    { value: 'on', label: ON_LABEL },
    { value: 'off', label: OFF_LABEL },
  ]
}

export function switchedSetting(checked: boolean): AccessSetting {
  return checked ? 'on' : 'off'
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
