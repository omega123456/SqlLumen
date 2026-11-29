import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ipc } from '../../ipc-mock'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import {
  captureWindowProperty,
  restoreWindowProperty,
  tauriTestWindow,
  type CapturedWindowProperty,
} from '../../helpers/tauri-window-test-utils'
import { useSettingsStore } from '../../../stores/settings-store'
import { useUpdateStore } from '../../../stores/update-store'
import {
  COMPLETE_DOWNLOAD_PERCENT,
  FULL_PROGRESS_CHUNKS,
  MACOS_PROGRESS_CHUNKS,
  MOCK_UPDATE_RID,
  PARTIAL_DOWNLOAD_PERCENT,
  PARTIAL_PROGRESS_CHUNKS,
  makeAvailableUpdateMetadata,
} from './store.fixtures'

const UPDATER_CHECK_COMMAND = 'plugin:updater|check'
const UPDATER_DOWNLOAD_COMMAND = 'plugin:updater|download_and_install'
const PROCESS_RESTART_COMMAND = 'plugin:process|restart'
const CHECK_INTERVAL_SETTING_KEY = 'updates.checkInterval'
const UP_TO_DATE_BEFORE_EXPIRY_MS = 4_999
const UP_TO_DATE_DURATION_MS = 5_000
const ONE_HOUR_MS = 3_600_000
const TWO_HOURS_MS = 7_200_000

type MockProgressEvent =
  | { event: 'Started'; data?: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' }

function overrideAvailableUpdate(
  version = '2.0.0',
  progressChunks: number[] = FULL_PROGRESS_CHUNKS,
  options?: { downloadError?: string; emitFinished?: boolean }
): void {
  ipc.override(UPDATER_CHECK_COMMAND, () => makeAvailableUpdateMetadata(version))
  ipc.overrideArgs<{ onEvent?: { onmessage?: (event: MockProgressEvent) => void } }>(
    UPDATER_DOWNLOAD_COMMAND,
    (args) => {
      const onEvent = args?.onEvent

      onEvent?.onmessage?.({ event: 'Started', data: { contentLength: COMPLETE_DOWNLOAD_PERCENT } })
      for (const chunkLength of progressChunks) {
        onEvent?.onmessage?.({ event: 'Progress', data: { chunkLength } })
      }
      if (options?.emitFinished ?? true) {
        onEvent?.onmessage?.({ event: 'Finished' })
      }

      if (options?.downloadError) {
        throw new Error(options.downloadError)
      }

      return null
    }
  )
}

function setReadyToFinishState(version: string, platform: 'macos' | 'windows' | 'linux'): void {
  const isLinux = platform === 'linux'
  useUpdateStore.setState({
    status: 'ready-to-finish',
    currentPlatform: platform,
    readyToFinishAction: isLinux ? 'manual-quit' : 'relaunch',
    readyToFinishCta: isLinux ? 'Got it' : 'Restart app',
    readyToFinishMessage: isLinux
      ? `Quit and reopen SqlLumen to finish installing version ${version}.`
      : `Restart SqlLumen to finish installing version ${version}.`,
    availableVersion: version,
    downloadProgress: COMPLETE_DOWNLOAD_PERCENT,
    errorMessage: null,
    updateObject: null,
  })
}

function resetStores(): void {
  resetSettingsStore({})
  useUpdateStore.getState().stopPeriodicCheck()
  useUpdateStore.setState(useUpdateStore.getInitialState(), true)
}

function setMockPlatform(platform: 'macos' | 'windows' | 'linux'): void {
  tauriTestWindow().__TAURI_OS_PLUGIN_INTERNALS__ = { platform: platform }
}

describe('useUpdateStore', () => {
  let tauriInternalsSnapshot: CapturedWindowProperty<'__TAURI_INTERNALS__'>
  let osPluginInternalsSnapshot: CapturedWindowProperty<'__TAURI_OS_PLUGIN_INTERNALS__'>

  beforeEach(() => {
    vi.useFakeTimers()
    resetStores()
    tauriInternalsSnapshot = captureWindowProperty('__TAURI_INTERNALS__')
    osPluginInternalsSnapshot = captureWindowProperty('__TAURI_OS_PLUGIN_INTERNALS__')
    setMockPlatform('macos')
  })

  afterEach(() => {
    useUpdateStore.getState().stopPeriodicCheck()
    restoreWindowProperty('__TAURI_INTERNALS__', tauriInternalsSnapshot)
    restoreWindowProperty('__TAURI_OS_PLUGIN_INTERNALS__', osPluginInternalsSnapshot)
    vi.useRealTimers()
  })

  it('manual check sets available state when update exists', async () => {
    overrideAvailableUpdate()

    await useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'available',
      availableVersion: '2.0.0',
      errorMessage: null,
    })
    expect(useUpdateStore.getState().updateObject).not.toBeNull()
  })

  it('manual check errors set error state and message', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => {
      throw new Error('manual failure')
    })

    await useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'error',
      message: '[update-store] Manual update check failed: manual failure',
    })
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'error',
      errorMessage: 'manual failure',
    })
  })

  it('manual check with no update shows up-to-date then returns to idle after 5 seconds', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(true)
    expect(useUpdateStore.getState().status).toBe('up-to-date')

    await vi.advanceTimersByTimeAsync(UP_TO_DATE_BEFORE_EXPIRY_MS)
    expect(useUpdateStore.getState().status).toBe('up-to-date')

    await vi.advanceTimersByTimeAsync(1)
    expect(useUpdateStore.getState().status).toBe('idle')
  })

  it('automatic check with no update returns to idle directly', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(false)

    expect(useUpdateStore.getState()).toMatchObject({
      status: 'idle',
      availableVersion: null,
      errorMessage: null,
    })
  })

  it('check from error state resets to checking and proceeds', async () => {
    useUpdateStore.setState({ status: 'error', errorMessage: 'previous failure' })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    const pending = useUpdateStore.getState().checkForUpdate(true)
    expect(useUpdateStore.getState()).toMatchObject({ status: 'checking', errorMessage: null })

    await pending
    expect(useUpdateStore.getState().status).toBe('up-to-date')
  })

  it('ignores overlapping checks while already checking', async () => {
    let resolveCheck:
      ((value: ReturnType<typeof makeAvailableUpdateMetadata> | null) => void) | undefined
    ipc.override(
      UPDATER_CHECK_COMMAND,
      () =>
        new Promise<ReturnType<typeof makeAvailableUpdateMetadata> | null>((resolve) => {
          resolveCheck = resolve
        })
    )

    const firstCheck = useUpdateStore.getState().checkForUpdate(true)
    const secondCheck = useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])

    resolveCheck?.(null)
    await firstCheck
    await secondCheck
  })

  it('ignores checks while installing', async () => {
    useUpdateStore.setState({ status: 'installing' })

    await useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([])
  })

  it('cancels pending up-to-date timeout when a new check starts', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(true)
    expect(useUpdateStore.getState().status).toBe('up-to-date')

    overrideAvailableUpdate('3.1.0')

    await useUpdateStore.getState().checkForUpdate(true)
    await vi.advanceTimersByTimeAsync(UP_TO_DATE_DURATION_MS)

    expect(useUpdateStore.getState().status).toBe('available')
    expect(useUpdateStore.getState().availableVersion).toBe('3.1.0')
  })

  it('downloadAndInstall tracks progress and relaunches after finish on macOS', async () => {
    overrideAvailableUpdate('4.0.0', MACOS_PROGRESS_CHUNKS)
    await useUpdateStore.getState().checkForUpdate(true)

    await useUpdateStore.getState().downloadAndInstall()

    expect(ipc.calls(UPDATER_DOWNLOAD_COMMAND)).toEqual([
      expect.objectContaining({ rid: MOCK_UPDATE_RID }),
    ])
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'installing',
      downloadProgress: COMPLETE_DOWNLOAD_PERCENT,
      errorMessage: null,
      updateObject: null,
    })
    expect(ipc.calls(PROCESS_RESTART_COMMAND)).toEqual([{}])
  })

  it.each([
    {
      platform: 'windows',
      version: '4.0.0',
      readyToFinishAction: 'relaunch',
      readyToFinishCta: 'Restart app',
      readyToFinishMessage: 'Restart SqlLumen to finish installing version 4.0.0.',
    },
    {
      platform: 'linux',
      version: '4.1.0',
      readyToFinishAction: 'manual-quit',
      readyToFinishCta: 'Got it',
      readyToFinishMessage: 'Quit and reopen SqlLumen to finish installing version 4.1.0.',
    },
  ] as const)(
    'downloadAndInstall moves to ready-to-finish after finish on $platform',
    async ({ platform, version, readyToFinishAction, readyToFinishCta, readyToFinishMessage }) => {
      setMockPlatform(platform)

      overrideAvailableUpdate(version)
      await useUpdateStore.getState().checkForUpdate(true)

      await useUpdateStore.getState().downloadAndInstall()

      expect(useUpdateStore.getState()).toMatchObject({
        status: 'ready-to-finish',
        currentPlatform: platform,
        readyToFinishAction: readyToFinishAction,
        readyToFinishCta: readyToFinishCta,
        readyToFinishMessage: readyToFinishMessage,
        availableVersion: version,
        downloadProgress: COMPLETE_DOWNLOAD_PERCENT,
        errorMessage: null,
        updateObject: null,
      })
      expect(ipc.calls(PROCESS_RESTART_COMMAND)).toEqual([])
    }
  )

  it('restartApp relaunches on Windows from ready-to-finish', async () => {
    setMockPlatform('windows')
    setReadyToFinishState('4.0.0', 'windows')

    await useUpdateStore.getState().restartApp()

    expect(ipc.calls(PROCESS_RESTART_COMMAND)).toEqual([{}])
  })

  it('restartApp does not relaunch on Linux from ready-to-finish', async () => {
    setMockPlatform('linux')
    setReadyToFinishState('4.1.0', 'linux')

    await useUpdateStore.getState().restartApp()

    expect(ipc.calls(PROCESS_RESTART_COMMAND)).toEqual([])
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'ready-to-finish',
      availableVersion: '4.1.0',
      downloadProgress: COMPLETE_DOWNLOAD_PERCENT,
    })
  })

  it('restartApp keeps ready-to-finish state when relaunch fails', async () => {
    setMockPlatform('windows')
    ipc.override(PROCESS_RESTART_COMMAND, () => {
      throw new Error('restart failed')
    })
    setReadyToFinishState('4.0.0', 'windows')

    await useUpdateStore.getState().restartApp()

    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'error',
      message: '[update-store] Restart failed: restart failed',
    })
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'ready-to-finish',
      availableVersion: '4.0.0',
      downloadProgress: COMPLETE_DOWNLOAD_PERCENT,
      errorMessage: 'restart failed',
    })
  })

  it('downloadAndInstall stores error state on failure', async () => {
    overrideAvailableUpdate('4.0.0', PARTIAL_PROGRESS_CHUNKS, {
      downloadError: 'download failed',
      emitFinished: false,
    })
    await useUpdateStore.getState().checkForUpdate(true)

    await useUpdateStore.getState().downloadAndInstall()

    expect(useUpdateStore.getState()).toMatchObject({
      status: 'error',
      downloadProgress: PARTIAL_DOWNLOAD_PERCENT,
      errorMessage: 'download failed',
    })
    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'error',
      message: '[update-store] Install failed: download failed',
    })
    expect(ipc.calls(PROCESS_RESTART_COMMAND)).toEqual([])
  })

  it('allows re-checks when update is already available to catch newer versions', async () => {
    useUpdateStore.setState({ status: 'available', availableVersion: '1.2.3' })
    ipc.override(UPDATER_CHECK_COMMAND, () => makeAvailableUpdateMetadata('1.2.4'))

    await useUpdateStore.getState().checkForUpdate(false)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
    expect(useUpdateStore.getState().availableVersion).toBe('1.2.4')
  })

  it('keeps cached update when re-check from available returns null', async () => {
    useUpdateStore.setState({ status: 'available', availableVersion: '1.2.3' })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(false)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
    expect(useUpdateStore.getState().status).toBe('available')
    expect(useUpdateStore.getState().availableVersion).toBe('1.2.3')
  })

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

  it('all actions are no-ops when Tauri APIs are unavailable', async () => {
    delete tauriTestWindow().__TAURI_INTERNALS__

    await useUpdateStore.getState().checkForUpdate(true)
    await useUpdateStore.getState().downloadAndInstall()
    await useUpdateStore.getState().restartApp()
    await useUpdateStore.getState().startPeriodicCheck()
    await useUpdateStore.getState().restartPeriodicCheck()
    useUpdateStore.getState().stopPeriodicCheck()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([])
    expect(ipc.calls(PROCESS_RESTART_COMMAND)).toEqual([])
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'idle',
      availableVersion: null,
      downloadProgress: 0,
      updateObject: null,
    })
  })

  it.each([
    {
      platform: 'macos',
      version: '5.0.0',
      readyToFinishAction: 'relaunch',
      readyToFinishCta: 'Restart app',
      readyToFinishMessage: 'Restart SqlLumen to finish installing version 5.0.0.',
    },
    {
      platform: 'windows',
      version: '5.1.0',
      readyToFinishAction: 'relaunch',
      readyToFinishCta: 'Restart app',
      readyToFinishMessage: 'Restart SqlLumen to finish installing version 5.1.0.',
    },
    {
      platform: 'linux',
      version: '5.2.0',
      readyToFinishAction: 'manual-quit',
      readyToFinishCta: 'Got it',
      readyToFinishMessage: 'Quit and reopen SqlLumen to finish installing version 5.2.0.',
    },
  ] as const)(
    'setCurrentPlatform derives ready-to-finish metadata for $platform',
    ({ platform, version, readyToFinishAction, readyToFinishCta, readyToFinishMessage }) => {
      useUpdateStore.setState({ availableVersion: version })

      useUpdateStore.getState().setCurrentPlatform(platform)

      expect(useUpdateStore.getState()).toMatchObject({
        currentPlatform: platform,
        readyToFinishAction: readyToFinishAction,
        readyToFinishCta: readyToFinishCta,
        readyToFinishMessage: readyToFinishMessage,
      })
    }
  )

  it('automatic check errors are logged and keep status idle', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => {
      throw new Error('network down')
    })

    await useUpdateStore.getState().checkForUpdate(false)

    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'error',
      message: '[update-store] Automatic update check failed: network down',
    })
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'idle',
      errorMessage: null,
    })
  })
})
