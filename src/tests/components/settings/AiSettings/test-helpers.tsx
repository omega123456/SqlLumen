import { render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { AiSettings } from '../../../../components/settings/AiSettings'
import { McpServers } from '../../../../components/settings/ai-settings/McpServers'
import { useSchemaIndexStore } from '../../../../stores/schema-index-store'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { CHAT_SERVER, CONNECTION_PAGE, FIELDS, MODEL_RESPONSE } from './AiSettings.fixtures'

type AiPage = 'ai' | typeof CONNECTION_PAGE | 'ai-tools'

export async function renderAiSettings(page: AiPage = 'ai') {
  if (page === 'ai-tools') return render(<McpServers />)
  const result = render(<AiSettings page={page} />)
  await screen.findByTestId(page === CONNECTION_PAGE ? FIELDS.endpoint : FIELDS.enabled)
  return result
}

export function setupAiSettingsBeforeEach(): void {
  silenceConsole()
  resetSettingsStore(settingsWith())
  useSchemaIndexStore.setState({
    connections: {},
    sessionToProfile: {},
    forceRebuild: vi.fn().mockResolvedValue(undefined),
  })
  ipc.override('list_ai_models', () => MODEL_RESPONSE)
}

export function configureChat(overrides: Record<string, string> = {}): void {
  resetSettingsStore(settingsWith({ ...CHAT_SERVER, ...overrides }))
}
