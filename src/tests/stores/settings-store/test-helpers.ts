import { beforeEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'

export interface SettingsStoreMocks {
  mockGetAllSettings: ReturnType<typeof vi.fn<() => Record<string, string>>>
  mockSetSetting: ReturnType<typeof vi.fn<(key: string, value: string) => null>>
}

export function registerSettingsStoreSetup(): SettingsStoreMocks {
  const mockGetAllSettings = vi.fn<() => Record<string, string>>(() => ({}))
  const mockSetSetting = vi.fn<(key: string, value: string) => null>(() => null)

  beforeEach(() => {
    resetSettingsStore({})
    resetWorkspaceStore()

    mockGetAllSettings.mockReset()
    mockGetAllSettings.mockReturnValue({})
    mockSetSetting.mockReset()
    mockSetSetting.mockReturnValue(null)

    ipc.override('get_all_settings', () => mockGetAllSettings())
    ipc.overridePayload<{ key: string; value: string }>('set_setting', (payload) =>
      mockSetSetting(payload.key, payload.value)
    )
    ipc.override('log_frontend', () => undefined)
  })

  return { mockGetAllSettings, mockSetSetting }
}
