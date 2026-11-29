import { vi } from 'vitest'
import { milliseconds } from 'date-fns'
import { ipc } from '../../ipc-mock'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { frontendCacheLifecycle } from '../../../lib/frontend-cache-lifecycle'
import { tableSurfaceRef, useTableDataStore } from '../../../stores/table-data-store'
import type { TablePageResult } from '../../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  INACTIVE_EVICTION_MINUTES,
  TEST_TABLE_DATABASE,
  TEST_TABLE_NAME,
} from './table-data-store.fixtures'

export const TAB_ID = TEST_TAB_ID
export const REF = tableSurfaceRef(TAB_ID)
export const INACTIVE_EVICTION_DELAY_MS = milliseconds({ minutes: INACTIVE_EVICTION_MINUTES })

export function tab() {
  return useTableDataStore.getState().tabs[TAB_ID]
}

export function pageRequestNumbers(): unknown[] {
  return ipc.payloads<Record<string, unknown>>('fetch_table_page').map((request) => request.page)
}

export function lastPageRequest() {
  const requests = ipc.payloads('fetch_table_page')
  return requests[requests.length - 1]
}

export function showTableTab(visibleConnectionId: string) {
  resetWorkspaceStore({ visibleConnectionSessionId: visibleConnectionId })
  useWorkspaceStore.setState({
    tabsByConnection: {
      [TEST_CONNECTION_ID]: [
        {
          id: TAB_ID,
          type: 'table-data',
          label: TEST_TABLE_NAME,
          connectionId: TEST_CONNECTION_ID,
          databaseName: TEST_TABLE_DATABASE,
          objectName: TEST_TABLE_NAME,
          objectType: 'table',
        },
      ],
    },
    activeTabByConnection: { [TEST_CONNECTION_ID]: TAB_ID },
  })
}

export function deferredPage() {
  let resolvePage: (page: TablePageResult) => void = () => {}
  let rejectPage: (reason: Error) => void = () => {}
  const pending = new Promise<TablePageResult>((resolve, reject) => {
    resolvePage = resolve
    rejectPage = reject
  })
  return { pending, resolvePage, rejectPage }
}

export function setUpTableDataStoreTest(): void {
  vi.useRealTimers()
  frontendCacheLifecycle.cleanup()
  useTableDataStore.setState({ tabs: {}, columnJumpRequests: {}, highlightedColumnByTab: {} })
  showTableTab(TEST_CONNECTION_ID)
  useToastStore.setState({ toasts: [] })
  _resetToastTimeoutsForTests()
  ipc.override('get_table_foreign_keys', () => [])
}
