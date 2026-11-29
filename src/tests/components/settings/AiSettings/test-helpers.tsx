import { render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { AiSettings } from '../../../../components/settings/AiSettings'
import { useSchemaIndexStore } from '../../../../stores/schema-index-store'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'

export async function renderAiSettings() {
  const result = render(<AiSettings />)
  await screen.findByTestId('ai-memories-settings')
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
  ipc.override('list_ai_models', () => ({ models: [] }))
}
