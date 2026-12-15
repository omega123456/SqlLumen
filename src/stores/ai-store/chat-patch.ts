import type { ChatSnapshot } from '../../lib/ai-commands'
import type { AssistantStoreState } from './sessions'

export interface ChatPatch {
  chatId: string
  patch: Partial<ChatSnapshot>
}

export function withChatPatch(
  state: AssistantStoreState,
  { chatId, patch }: ChatPatch
): Pick<AssistantStoreState, 'connections'> {
  const connections = { ...state.connections }
  for (const [connectionId, connection] of Object.entries(connections)) {
    const chats = connection.snapshot.chats.map((chat) =>
      chat.chat === chatId ? { ...chat, ...patch } : chat
    )
    connections[connectionId] = { ...connection, snapshot: { ...connection.snapshot, chats } }
  }
  return { connections }
}
