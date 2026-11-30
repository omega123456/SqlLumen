import { requireDefined } from '../../../helpers/assertion-utils'
import { vi } from 'vitest'
import { act } from '@testing-library/react'
import { useConnectionStore } from '../../../../stores/connection-store'
import { resetWorkspaceStore, seedActiveWorkspaceTab } from '../../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../../stores/query-store'
import { useSchemaIndexStore } from '../../../../stores/schema-index-store'
import { useUpdateStore } from '../../../../stores/update-store'
import { tableSurfaceRef, useTableDataStore } from '../../../../stores/table-data-store'
import { beginRowAction } from '../../../../stores/data-view/row-action-progress'
import { readView, updateView } from '../../../../stores/data-view/route-registry'
import type { TableDataTabState } from '../../../../stores/table-data-store'
import type { TableDataTabPatch } from '../../../../stores/table-data-store/table-data-tab-state'
import { makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { makeTableDataTabState } from '../../../helpers/table-data-test-utils'
import { makeActiveConnection, resetConnectionStore } from '../../../helpers/connection-test-utils'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { tableTab } from '../../../helpers/workspace-tab-fixtures'
import { TABLE_COPY_ACTION } from './StatusBar.fixtures'

export const PENDING_WINDOW_START = 12000
export const PENDING_WINDOW_END = 13000
export const ANIMATION_FRAME_MS = 16
export const READY_FLASH_EXPIRE_MS = 2501
export const ERROR_FLASH_EXPIRE_MS = 3501

export function setupActiveConnection() {
  const conn = makeActiveConnection()
  useConnectionStore.setState({
    activeConnections: { [TEST_CONNECTION_ID]: conn },
    activeTabId: TEST_CONNECTION_ID,
  })
}

export function setupStandaloneTableTab() {
  setupActiveConnection()
  seedActiveWorkspaceTab(tableTab('table-1', { label: 'users', databaseName: 'mydb' }))
}

export const STATUS_BAR_TABLE_COLUMNS = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'bigint',
    isPrimaryKey: true,
    isNullable: false,
    isAutoIncrement: true,
  }),
  makeTableColumnMeta({ name: 'name', dataType: 'varchar', isNullable: true }),
]

export const STATUS_BAR_TABLE_ROW_COUNT = 3

export function startVisibleTableCopy(onCancel: () => void) {
  const ref = tableSurfaceRef('table-1')
  act(() => {
    beginRowAction(ref, { verb: 'Copying', total: TABLE_COPY_ACTION.total, onCancel: onCancel })
    const rowAction = requireDefined(readView(ref)?.rowAction, 'table rowAction')
    updateView(ref, { rowAction: { ...rowAction, done: TABLE_COPY_ACTION.done, visible: true } })
  })
}

export function makeStatusBarTableState(patch: TableDataTabPatch = {}): TableDataTabState {
  return makeTableDataTabState({
    ...patch,
    meta: { columns: STATUS_BAR_TABLE_COLUMNS, ...patch.meta },
    view: {
      ...patch.view,
      slot: { viewRowCount: STATUS_BAR_TABLE_ROW_COUNT, ...patch.view?.slot },
    },
  })
}

export function setUpStatusBarTest(): void {
  resetConnectionStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  useTableDataStore.setState({ tabs: {} })
  useSchemaIndexStore.setState({
    connections: {},
    profileToSessions: {},
    sessionToProfile: {},
  })
  resetSettingsStore({})
  useUpdateStore.setState({
    status: 'idle',
    availableVersion: null,
    downloadProgress: 0,
    errorMessage: null,
  })
}

export async function cleanUpStatusBarTest(): Promise<void> {
  await act(async () => {})
}

export function resetSchemaIndexingIndicator(): void {
  if (vi.isFakeTimers()) {
    act(() => {
      vi.runOnlyPendingTimers()
    })
  }
  vi.useRealTimers()
}
