import { vi } from 'vitest'
import { useAiStore } from '../../../../stores/ai-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeAiTabState } from '../../../helpers/ai-test-utils'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { TEST_TAB_ID } from '../../../helpers/test-constants'

export const WRAPPED_PLACEHOLDER_SCROLL_HEIGHT_PX = 140
export const SINGLE_ROW_TEXTAREA_HEIGHT = '32px'

export function emptyTabState(overrides?: Parameters<typeof makeAiTabState>[0]) {
  return makeAiTabState({ isPanelOpen: true, ...overrides })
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

  useAiStore.setState({ tabs: { [TEST_TAB_ID]: emptyTabState() } })
  useConnectionStore.setState({ activeConnections: {} })
}
