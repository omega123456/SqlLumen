import { vi } from 'vitest'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useObjectEditorStore } from '../../../../stores/object-editor-store'
import { useQueryStore } from '../../../../stores/query-store'
import { useTableDataStore } from '../../../../stores/table-data-store'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { useUpdateStore } from '../../../../stores/update-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import type { ActiveConnection } from '../../../../types/connection'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'
import {
  TWO_ACTIVE_CONNECTIONS,
  buildActiveWorkQueryTabs,
  buildActiveWorkWorkspaceTabs,
  buildDirtyDesignerTab,
  buildDirtyObjectEditorTab,
  buildDirtyTableDataTab,
} from './UpdatesSettings.fixtures'

export const mockCheckForUpdate = vi.fn<(manual: boolean) => Promise<void>>()
export const mockDownloadAndInstall = vi.fn<() => Promise<void>>()
export const mockRestartApp = vi.fn<() => Promise<void>>()

export function makeAvailableUpdate(version = '2.0.0') {
  return {
    status: 'available' as const,
    availableVersion: version,
  }
}

export function setReadyToFinishState(
  version: string,
  platform: 'windows' | 'linux' | 'macos'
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
  })
}

export function makeActiveConnections(count: number): Record<string, ActiveConnection> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => {
      const id = `conn${index + 1}`
      return [
        id,
        makeActiveConnection({
          id: id,
          profile: makeSavedConnection({
            id: `profile-${index + 1}`,
            name: `Test ${index + 1}`,
            color: null,
            sortOrder: index,
          }),
          sessionDatabase: null,
          serverVersion: '8.0.0',
        }),
      ]
    })
  )
}

export function resetUpdatesStores(): void {
  resetSettingsStore({ 'updates.checkInterval': '1d' })

  useUpdateStore.setState({
    status: 'idle',
    currentPlatform: 'windows',
    readyToFinishAction: 'relaunch',
    readyToFinishCta: 'Restart app',
    readyToFinishMessage: 'Restart SqlLumen to finish installing version the latest version.',
    availableVersion: null,
    downloadProgress: 0,
    errorMessage: null,
    checkForUpdate: mockCheckForUpdate,
    downloadAndInstall: mockDownloadAndInstall,
    restartApp: mockRestartApp,
  })

  resetConnectionStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  useTableDataStore.setState({ tabs: {} })
  useTableDesignerStore.setState({ tabs: {} })
  useObjectEditorStore.setState({ tabs: {} })
}

export function resetUpdatesMocks(): void {
  resetUpdatesStores()
  mockCheckForUpdate.mockReset()
  mockDownloadAndInstall.mockReset().mockResolvedValue(undefined)
  mockRestartApp.mockReset().mockResolvedValue(undefined)
}

export function seedActiveWorkspaceWork(): void {
  useUpdateStore.setState(makeAvailableUpdate())
  useConnectionStore.setState({
    activeConnections: makeActiveConnections(TWO_ACTIVE_CONNECTIONS),
  })
  useQueryStore.setState({ tabs: buildActiveWorkQueryTabs() })
  useWorkspaceStore.setState({
    tabsByConnection: {
      [TEST_CONNECTION_ID]: buildActiveWorkWorkspaceTabs(),
    },
    activeTabByConnection: { [TEST_CONNECTION_ID]: 'table-tab' },
  })
  useTableDataStore.setState({
    tabs: { 'table-tab': buildDirtyTableDataTab() },
  })
  useTableDesignerStore.setState({
    tabs: { 'designer-tab': buildDirtyDesignerTab() },
  })
  useObjectEditorStore.setState({
    tabs: { 'object-tab': buildDirtyObjectEditorTab() },
  })
}
