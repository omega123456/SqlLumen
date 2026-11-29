import { SETTINGS_DEFAULTS, useSettingsStore } from '../../stores/settings-store'

export function settingsWith(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    ...SETTINGS_DEFAULTS,
    ...overrides,
  }
}

export function resetSettingsStore(settings?: Record<string, string>): void {
  const initial = useSettingsStore.getInitialState()
  if (settings === undefined) {
    useSettingsStore.setState(initial, true)
    return
  }
  useSettingsStore.setState({ ...initial, settings: settings }, true)
}
