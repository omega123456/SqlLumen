import { describe, expect, it, vi } from 'vitest'

import { ipc } from '../../ipc-mock'
import { useSettingsStore } from '../../../stores/settings-store'
import { useUpdateStore } from '../../../stores/update-store'
import {
  CHECK_INTERVAL_SETTING_KEY,
  ONE_HOUR_MS,
  registerUpdateStoreSetup,
  TWO_HOURS_MS,
  UPDATER_CHECK_COMMAND,
} from './test-helpers'

describe('useUpdateStore periodic check', () => {
  registerUpdateStoreSetup()

  it('does not create interval if periodic check was stopped during initial await', async () => {
    useSettingsStore.setState({ settings: { [CHECK_INTERVAL_SETTING_KEY]: '1h' } })

    let resolveCheck: (() => void) | undefined
    ipc.override(
      UPDATER_CHECK_COMMAND,
      () =>
        new Promise<null>((resolve) => {
          resolveCheck = () => resolve(null)
        })
    )

    const startPromise = useUpdateStore.getState().startPeriodicCheck()
    useUpdateStore.getState().stopPeriodicCheck()
    resolveCheck?.()
    await startPromise

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
  })

  it('startPeriodicCheck with 1h interval runs immediately and again after interval', async () => {
    useSettingsStore.setState({ settings: { [CHECK_INTERVAL_SETTING_KEY]: '1h' } })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().startPeriodicCheck()

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}, {}])
  })

  it('startPeriodicCheck with off does not schedule or run immediate checks', async () => {
    useSettingsStore.setState({ settings: { [CHECK_INTERVAL_SETTING_KEY]: 'off' } })

    await useUpdateStore.getState().startPeriodicCheck()
    await vi.advanceTimersByTimeAsync(TWO_HOURS_MS)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([])
  })

  it('startPeriodicCheck is idempotent when called twice', async () => {
    useSettingsStore.setState({ settings: { [CHECK_INTERVAL_SETTING_KEY]: '1h' } })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().startPeriodicCheck()
    await useUpdateStore.getState().startPeriodicCheck()
    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}, {}])

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}, {}, {}])
  })

  it('stopPeriodicCheck clears the periodic timer', async () => {
    useSettingsStore.setState({ settings: { [CHECK_INTERVAL_SETTING_KEY]: '1h' } })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().startPeriodicCheck()
    useUpdateStore.getState().stopPeriodicCheck()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
  })

  it('restartPeriodicCheck recreates the periodic timer', async () => {
    useSettingsStore.setState({ settings: { [CHECK_INTERVAL_SETTING_KEY]: '1h' } })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().startPeriodicCheck()
    await useUpdateStore.getState().restartPeriodicCheck()

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}, {}])

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}, {}, {}])
  })
})
