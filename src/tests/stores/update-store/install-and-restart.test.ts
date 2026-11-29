import { describe, expect, it, vi } from 'vitest'

import { ipc } from '../../ipc-mock'
import { tauriTestWindow } from '../../helpers/tauri-window-test-utils'
import { useUpdateStore } from '../../../stores/update-store'
import {
  COMPLETE_DOWNLOAD_PERCENT,
  MACOS_PROGRESS_CHUNKS,
  MOCK_UPDATE_RID,
  PARTIAL_DOWNLOAD_PERCENT,
  PARTIAL_PROGRESS_CHUNKS,
} from './store.fixtures'
import {
  ONE_HOUR_MS,
  overrideAvailableUpdate,
  PROCESS_RESTART_COMMAND,
  registerUpdateStoreSetup,
  setMockPlatform,
  setReadyToFinishState,
  UPDATER_CHECK_COMMAND,
  UPDATER_DOWNLOAD_COMMAND,
} from './test-helpers'

describe('useUpdateStore install, restart, and platform', () => {
  registerUpdateStoreSetup()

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
})
