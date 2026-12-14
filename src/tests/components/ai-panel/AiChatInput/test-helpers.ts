import { vi } from 'vitest'
import { resetAssistantStore } from '../../../../stores/ai-store/sessions'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeChatSnapshot, seedConnectionSession } from '../../../helpers/ai-test-utils'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

export const WRAPPED_PLACEHOLDER_SCROLL_HEIGHT_PX = 140
export const SINGLE_ROW_TEXTAREA_HEIGHT = '32px'
export const TEST_CHAT_ID = 'chat-1'
export const TEST_CONNECTION_LABEL = 'Commerce'

export function seedAnsweringChat(): void {
  seedConnectionSession(TEST_CONNECTION_ID, {
    chats: [makeChatSnapshot({ chat: TEST_CHAT_ID, activeTurn: 'turn-1' })],
  })
}

export function resetAiChatInputState(): void {
  silenceConsole()
  vi.clearAllMocks()

  resetSettingsStore(
    settingsWith({
      'ai.enabled': 'true',
      'ai.endpoint': 'http://localhost:11434',
      'ai.model': 'llama3',
    })
  )

  resetAssistantStore()
  seedConnectionSession(TEST_CONNECTION_ID, {
    chats: [makeChatSnapshot({ chat: TEST_CHAT_ID })],
  })
  useConnectionStore.setState({ activeConnections: {} })
}
