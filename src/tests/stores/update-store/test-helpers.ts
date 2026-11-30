import { afterEach, beforeEach, vi } from 'vitest'

import { ipc } from '../../ipc-mock'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import {
  captureWindowProperty,
  restoreWindowProperty,
  tauriTestWindow,
  type CapturedWindowProperty,
} from '../../helpers/tauri-window-test-utils'
import { useUpdateStore } from '../../../stores/update-store'
import {
  COMPLETE_DOWNLOAD_PERCENT,
  FULL_PROGRESS_CHUNKS,
  makeAvailableUpdateMetadata,
} from './store.fixtures'

export const UPDATER_CHECK_COMMAND = 'plugin:updater|check'
export const UPDATER_DOWNLOAD_COMMAND = 'plugin:updater|download_and_install'
export const PROCESS_RESTART_COMMAND = 'plugin:process|restart'
export const CHECK_INTERVAL_SETTING_KEY = 'updates.checkInterval'
export const UP_TO_DATE_BEFORE_EXPIRY_MS = 4_999
export const UP_TO_DATE_DURATION_MS = 5_000
export const ONE_HOUR_MS = 3_600_000
export const TWO_HOURS_MS = 7_200_000

type MockProgressEvent =
  | { event: 'Started'; data?: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' }

type ProgressListener = (event: MockProgressEvent) => void

interface DownloadProgressPlan {
  progressChunks: number[]
  emitFinished: boolean
}

function emitDownloadProgress(listener: ProgressListener, plan: DownloadProgressPlan): void {
  listener({ event: 'Started', data: { contentLength: COMPLETE_DOWNLOAD_PERCENT } })
  for (const chunkLength of plan.progressChunks) {
    listener({ event: 'Progress', data: { chunkLength } })
  }
  if (plan.emitFinished) {
    listener({ event: 'Finished' })
  }
}

export function overrideAvailableUpdate(
  version = '2.0.0',
  progressChunks: number[] = FULL_PROGRESS_CHUNKS,
  options?: { downloadError?: string; emitFinished?: boolean }
): void {
  const plan: DownloadProgressPlan = {
    progressChunks: progressChunks,
    emitFinished: options?.emitFinished ?? true,
  }
  ipc.override(UPDATER_CHECK_COMMAND, () => makeAvailableUpdateMetadata(version))
  ipc.overrideArgs<{ onEvent?: { onmessage?: ProgressListener } }>(
    UPDATER_DOWNLOAD_COMMAND,
    (args) => {
      const onEvent = args?.onEvent
      emitDownloadProgress((event) => onEvent?.onmessage?.(event), plan)

      if (options?.downloadError) {
        throw new Error(options.downloadError)
      }

      return null
    }
  )
}

export function setReadyToFinishState(
  version: string,
  platform: 'macos' | 'windows' | 'linux'
): void {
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

export function resetUpdateStores(): void {
  resetSettingsStore({})
  useUpdateStore.getState().stopPeriodicCheck()
  useUpdateStore.setState(useUpdateStore.getInitialState(), true)
}

export function setMockPlatform(platform: 'macos' | 'windows' | 'linux'): void {
  tauriTestWindow().__TAURI_OS_PLUGIN_INTERNALS__ = { platform: platform }
}

export function registerUpdateStoreSetup(): void {
  let tauriInternalsSnapshot: CapturedWindowProperty<'__TAURI_INTERNALS__'>
  let osPluginInternalsSnapshot: CapturedWindowProperty<'__TAURI_OS_PLUGIN_INTERNALS__'>

  beforeEach(() => {
    vi.useFakeTimers()
    resetUpdateStores()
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
}
