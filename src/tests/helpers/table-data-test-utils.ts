import { useConnectionStore } from '../../stores/connection-store'
import { useTableDataStore } from '../../stores/table-data-store'
import type { TableDataSource, TableDataTabState } from '../../stores/table-data-store'
import { createDefaultTabState } from '../../stores/table-data-store/table-data-tab-state'
import { patchedTableDataTab } from '../../stores/table-data-store/table-data-reducers'
import type { TableDataTabPatch } from '../../stores/table-data-store/table-data-tab-state'
import type { PrimaryKeyInfo, TableDataColumnMeta, TablePageResult } from '../../types/schema'
import { ipc } from '../ipc-mock'
import { makeActiveConnection, makeSavedConnection } from './connection-test-utils'
import { firstWindowFor } from './query-test-utils'
import { DEFAULT_PAGE_SIZE, DEFAULT_ROW_CEILING } from './shared-ipc-fixtures'
import { TEST_CONNECTION_ID } from './test-constants'
import { seedVisibleConnection } from './workspace-test-utils'

export function setupTestConnection(readOnly = false): void {
  seedVisibleConnection(TEST_CONNECTION_ID)
  useConnectionStore.setState({
    activeConnections: {
      [TEST_CONNECTION_ID]: makeActiveConnection({
        id: TEST_CONNECTION_ID,
        profile: makeSavedConnection({ id: TEST_CONNECTION_ID, readOnly: readOnly }),
      }),
    },
    activeTabId: TEST_CONNECTION_ID,
  })
}

export const TEST_TABLE: TableDataSource = {
  connectionId: TEST_CONNECTION_ID,
  database: 'mydb',
  table: 'users',
  isView: false,
}

export function makeTableDataTabState(
  patch: TableDataTabPatch = {},
  table: TableDataSource = TEST_TABLE
): TableDataTabState {
  const tab = createDefaultTabState(table)
  return patchedTableDataTab(tab, {
    ...patch,
    page: { pageSize: DEFAULT_PAGE_SIZE, ...patch.page },
  })
}

export interface ResidentTableTabSeedOptions {
  isActive?: boolean
  inactiveSince?: number | null
  viewRowCount?: number
  table?: TableDataSource
}

const DEFAULT_INACTIVE_SINCE_MS = 123

function defaultInactiveSince(isActive: boolean): number | null {
  return isActive ? null : DEFAULT_INACTIVE_SINCE_MS
}

export function seedResidentTableTab(
  tabId: string,
  options: ResidentTableTabSeedOptions = {}
): void {
  const isActive = options.isActive ?? false
  const inactiveSince =
    options.inactiveSince === undefined ? defaultInactiveSince(isActive) : options.inactiveSince
  const tabState = makeTableDataTabState(
    {
      view: {
        residency: {
          rows: {
            status: 'resident',
            isActive: isActive,
            inactiveSince: inactiveSince,
          },
        },
        slot:
          options.viewRowCount === undefined ? undefined : { viewRowCount: options.viewRowCount },
      },
    },
    options.table ?? TEST_TABLE
  )
  useTableDataStore.setState((state) => ({
    tabs: {
      ...state.tabs,
      [tabId]: tabState,
    },
  }))
}

export interface TablePageFixture {
  columns: TableDataColumnMeta[]
  rows: unknown[][]
  primaryKey?: PrimaryKeyInfo | null
  currentPage?: number
  pageSize?: number
  queryId?: string
}

const DEFAULT_EXECUTION_TIME_MS = 5

export function tablePageResponse(fixture: TablePageFixture): TablePageResult {
  return {
    queryId: fixture.queryId ?? 'table-page-1',
    columns: fixture.columns,
    primaryKey: fixture.primaryKey ?? null,
    currentPage: fixture.currentPage ?? 1,
    pageSize: fixture.pageSize ?? DEFAULT_PAGE_SIZE,
    executionTimeMs: DEFAULT_EXECUTION_TIME_MS,
    viewRowCount: fixture.rows.length,
    viewVersion: 1,
    totalRows: fixture.rows.length,
    rowCeiling: DEFAULT_ROW_CEILING,
    firstWindow: firstWindowFor(fixture.rows),
  }
}

export async function loadTablePage(
  tabId: string,
  fixture: TablePageFixture,
  table: TableDataSource = TEST_TABLE
): Promise<void> {
  ipc.override('fetch_table_page', () => tablePageResponse(fixture))
  useTableDataStore.getState().initTab(tabId, table)
  await useTableDataStore.getState().loadTableData(tabId)
}
