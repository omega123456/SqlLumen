import { DEFAULT_KEEPALIVE_INTERVAL_SECONDS } from '../../../components/connections-page/profile/connection-editor-state'
import { resultWith } from '../../helpers/query-store-fixtures'
import { _resetListenersSetup } from '../../../stores/connection-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../stores/query-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { ipc } from '../../ipc-mock'
import type { ActiveConnection, SavedConnection, ConnectionGroup } from '../../../types/connection'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import {
  makeActiveConnection as buildActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import { tauriTestWindow } from '../../helpers/tauri-window-test-utils'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'

export function makeActiveConnection(
  sessionId: string,
  profileId: string,
  name: string
): ActiveConnection {
  return buildActiveConnection({
    id: sessionId,
    profile: makeSavedConnection({
      id: profileId,
      name: name,
      host: 'localhost',
      defaultDatabase: TEST_DATABASE,
      color: null,
      keepaliveIntervalSecs: DEFAULT_KEEPALIVE_INTERVAL_SECONDS,
    }),
    sessionDatabase: TEST_DATABASE,
    serverVersion: '8.0.0',
  })
}

export function dirtyQueryResult(queryId: string) {
  return resultWith({
    resultStatus: 'success' as const,
    view: {
      slot: { queryId: queryId },
      edit: {
        state: {
          rowKey: { id: 1 },
          originalValues: { name: 'Alice' },
          currentValues: { name: 'Bob' },
          modifiedColumns: new Set(['name']),
          isNewRow: false,
        },
        rowIndex: 0,
      },
    },
  })
}

export function setUpConnectionStoreTest(): void {
  resetConnectionStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  useTableDataStore.setState({ tabs: {} })
  useObjectEditorStore.setState({ tabs: {} })
  _resetListenersSetup()

  ipc.override('close_connection', () => null)
  ipc.override('evict_results', () => null)
  ipc.override('log_frontend', () => undefined)
  ipc.override('build_schema_index', () => undefined)
  ipc.override('get_index_status', () => ({ status: 'ready' }))
  ipc.override('invalidate_schema_index', () => undefined)
  ipc.override('semantic_search', () => [])
  ipc.override('list_indexed_tables', () => [])
}

export const mockSavedConnection: SavedConnection = makeSavedConnection({
  id: TEST_CONNECTION_ID,
  name: 'Test DB',
  host: 'localhost',
  defaultDatabase: 'mydb',
  color: null,
  keepaliveIntervalSecs: DEFAULT_KEEPALIVE_INTERVAL_SECONDS,
})

export const mockSavedConnection2: SavedConnection = {
  ...mockSavedConnection,
  id: 'conn-2',
  name: 'Staging DB',
}

export const mockGroup: ConnectionGroup = {
  id: 'grp-1',
  name: 'Production',
  parentId: null,
  sortOrder: 0,
  createdAt: '2025-01-01T00:00:00Z',
  color: null,
}

export function setUpConnectionSessionsTest(): void {
  resetConnectionStore()
  resetWorkspaceStore()
  useToastStore.setState({ toasts: [] })
  _resetToastTimeoutsForTests()
  _resetListenersSetup()
  const targetWindow = tauriTestWindow()
  const tauriInternals = targetWindow.__TAURI_INTERNALS__
  if (!tauriInternals?.transformCallback) {
    targetWindow.__TAURI_INTERNALS__ = {
      ...tauriInternals,
      transformCallback: () => 'mock-callback-id',
    }
  }
}
