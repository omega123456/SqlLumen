import { describe, it, expect, beforeEach, vi } from 'vitest'
import { milliseconds } from 'date-fns'
import { ipc, expectToast } from '../ipc-mock'
import { loadTablePage, tablePageResponse } from '../helpers/table-data-test-utils'
import { makeTableColumnMeta } from '../helpers/column-meta-fixtures'
import { resetWorkspaceStore } from '../helpers/workspace-test-utils'
import { rowsOf } from '../helpers/query-test-utils'
import { DEFAULT_PAGE_SIZE } from '../helpers/shared-ipc-fixtures'
import { useToastStore, _resetToastTimeoutsForTests } from '../../stores/toast-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { frontendCacheLifecycle } from '../../lib/frontend-cache-lifecycle'
import { getResultSurface } from '../../lib/result-window-cache'
import { envelopeForBytes } from '../../lib/blob-utils'
import { tableSurfaceRef, useTableDataStore } from '../../stores/table-data-store'
import { routeOf } from '../../stores/data-view/route-registry'
import { applyFilters, setSelectedRow, sortView } from '../../stores/data-view/view-actions'
import {
  discardCurrentRow,
  insertDraftRow,
  startEditingRow,
  updateCellValue,
} from '../../stores/data-view/edit-actions'
import { saveCurrentRow } from '../../stores/data-view/row-save'
import { deleteRows } from '../../stores/data-view/row-deletion'
import type { TablePageResult } from '../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../helpers/test-constants'
import {
  AFTER_APPEND_ROW_COUNT,
  AFTER_DELETE_VIEW_VERSION,
  APPEND_CHARLIE_RESPONSE,
  APPENDED_ROW_INDEX,
  BINARY_PRIMARY_KEY_BYTES,
  BOOLEAN_ALIAS_ROWS,
  CHARLIE_ROW,
  COLUMNS,
  CUSTOM_PAGE_SIZE,
  EXPECTED_SIMPLE_FOREIGN_KEY,
  FOREIGN_KEY_FIXTURES,
  INACTIVE_EVICTION_MINUTES,
  INITIAL_ROW_COUNT,
  INSERTED_CHARLIE_ID,
  NORMALIZED_BOOLEAN_ROWS,
  PAGE,
  PAGE_ONE_QUERY_ID,
  PAGE_TWO_QUERY_ID,
  PRIMARY_KEY,
  REPEAT_JUMP_NONCE,
  RESIDENCY_WINDOW_RESPONSE,
  ROWS,
  ROWS_WITH_CHARLIE,
  SECOND_PAGE_NUMBER,
  TEST_TABLE_DATABASE,
  TEST_TABLE_NAME,
  THIRD_PAGE_NUMBER,
  USERS_TABLE_KEY,
} from './table-data-store.fixtures'

const TAB_ID = TEST_TAB_ID
const REF = tableSurfaceRef(TAB_ID)
const INACTIVE_EVICTION_DELAY_MS = milliseconds({ minutes: INACTIVE_EVICTION_MINUTES })

function tab() {
  return useTableDataStore.getState().tabs[TAB_ID]
}

function pageRequestNumbers(): unknown[] {
  return ipc.payloads<Record<string, unknown>>('fetch_table_page').map((request) => request.page)
}

function lastPageRequest() {
  const requests = ipc.payloads('fetch_table_page')
  return requests[requests.length - 1]
}

function showTableTab(visibleConnectionId: string) {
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

function deferredPage() {
  let resolvePage: (page: TablePageResult) => void = () => {}
  let rejectPage: (reason: Error) => void = () => {}
  const pending = new Promise<TablePageResult>((resolve, reject) => {
    resolvePage = resolve
    rejectPage = reject
  })
  return { pending, resolvePage, rejectPage }
}

beforeEach(() => {
  vi.useRealTimers()
  frontendCacheLifecycle.cleanup()
  useTableDataStore.setState({ tabs: {}, columnJumpRequests: {}, highlightedColumnByTab: {} })
  showTableTab(TEST_CONNECTION_ID)
  useToastStore.setState({ toasts: [] })
  _resetToastTimeoutsForTests()
  ipc.override('get_table_foreign_keys', () => [])
})

describe('useTableDataStore — column jumps', () => {
  it('keeps a pre-init request and increments the nonce for repeat jumps', async () => {
    const store = useTableDataStore.getState()

    store.requestColumnJump(TAB_ID, 'name')
    await loadTablePage(TAB_ID, PAGE)
    expect(useTableDataStore.getState().columnJumpRequests[TAB_ID]).toEqual({
      columnName: 'name',
      nonce: 1,
    })

    store.requestColumnJump(TAB_ID, 'name')
    expect(useTableDataStore.getState().columnJumpRequests[TAB_ID]?.nonce).toBe(REPEAT_JUMP_NONCE)
  })

  it('consumes a request into the highlight and clears it', () => {
    const store = useTableDataStore.getState()
    store.requestColumnJump(TAB_ID, 'name')
    store.consumeColumnJump(TAB_ID)

    expect(useTableDataStore.getState().columnJumpRequests[TAB_ID]).toBeUndefined()
    expect(useTableDataStore.getState().highlightedColumnByTab[TAB_ID]).toBe('name')

    store.clearColumnHighlight(TAB_ID)
    expect(useTableDataStore.getState().highlightedColumnByTab[TAB_ID]).toBeNull()
  })
})

describe('useTableDataStore — page fetches', () => {
  it('loads page 1 into a result slot and seeds the window cache with an identity edit target', async () => {
    await loadTablePage(TAB_ID, PAGE)

    expect(lastPageRequest()).toMatchObject({
      connectionId: TEST_CONNECTION_ID,
      tabId: TAB_ID,
      database: TEST_TABLE_DATABASE,
      table: TEST_TABLE_NAME,
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      sortColumn: null,
      filterModel: null,
    })
    expect(tab().page).toMatchObject({
      currentPage: 1,
      fetchedRowCount: INITIAL_ROW_COUNT,
      isLoading: false,
    })
    expect(tab().meta.primaryKey).toEqual(PRIMARY_KEY)
    expect(tab().view.slot).toMatchObject({
      queryId: PAGE_ONE_QUERY_ID,
      viewRowCount: INITIAL_ROW_COUNT,
    })
    expect(rowsOf(TAB_ID, 0)).toEqual(ROWS)
    expect(getResultSurface(TAB_ID, 0)?.slot.queryId).toBe(PAGE_ONE_QUERY_ID)
    expect(tab().view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(tab().view.editTarget.bindings).toEqual(
      new Map([
        [0, 'id'],
        [1, 'name'],
      ])
    )
  })

  it('leaves the edit target empty for a table without a key', async () => {
    await loadTablePage(TAB_ID, { ...PAGE, primaryKey: null })

    expect(tab().view.editTarget.tableName).toBeNull()
  })

  it('normalizes boolean alias cells to integers when loading a page', async () => {
    const columns = [
      COLUMNS[0],
      makeTableColumnMeta({ name: 'is_admin', dataType: 'TINYINT', isBooleanAlias: true }),
    ]
    await loadTablePage(TAB_ID, {
      columns: columns,
      rows: BOOLEAN_ALIAS_ROWS,
    })

    expect(rowsOf(TAB_ID, 0)).toEqual(NORMALIZED_BOOLEAN_ROWS)
  })

  it('selects the first or last row of a page reached from form navigation', async () => {
    await loadTablePage(TAB_ID, PAGE)

    await useTableDataStore
      .getState()
      .fetchPage(TAB_ID, { page: SECOND_PAGE_NUMBER, select: 'first' })
    expect(lastPageRequest()).toMatchObject({ page: SECOND_PAGE_NUMBER })
    expect(tab().view.selection.rowIndex).toBe(0)

    await useTableDataStore.getState().fetchPage(TAB_ID, { page: 1, select: 'last' })
    expect(tab().view.selection.rowIndex).toBe(1)
  })

  it('records a failed fetch as the page error but ignores a superseded fetch', async () => {
    await loadTablePage(TAB_ID, PAGE)

    ipc.override('fetch_table_page', () => {
      throw new Error('table_page_superseded: a newer fetch replaced this page')
    })
    await useTableDataStore.getState().refreshData(TAB_ID)
    expect(tab().page.error).toBeNull()
    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'info',
      message:
        '[table-data] superseded page fetch ignored: table_page_superseded: a newer fetch replaced this page',
    })

    ipc.override('fetch_table_page', () => {
      throw new Error('Access denied')
    })
    await useTableDataStore.getState().refreshData(TAB_ID)
    expect(tab().page).toMatchObject({ isLoading: false })
    expect(tab().page.error).toContain('Access denied')
  })

  it('closes a clean edit when a fetch starts and starts no edit until the new page lands', async () => {
    await loadTablePage(TAB_ID, PAGE)
    startEditingRow(REF, 0)
    const page = deferredPage()
    ipc.override('fetch_table_page', () => page.pending)

    const fetching = useTableDataStore.getState().refreshData(TAB_ID)
    expect(tab().view.edit.state).toBeNull()
    startEditingRow(REF, 1)
    insertDraftRow(REF)
    expect(tab().view.edit.state).toBeNull()
    expect(tab().view.edit.draftRow).toBeNull()

    page.resolvePage(tablePageResponse({ ...PAGE, queryId: PAGE_TWO_QUERY_ID }))
    await fetching
    startEditingRow(REF, 1)
    expect(tab().view.edit.rowIndex).toBe(1)
  })

  it('drops a fetch that completes after the tab was cleaned up and evicts its slot', async () => {
    const page = deferredPage()
    ipc.override('fetch_table_page', () => page.pending)
    useTableDataStore.getState().initTab(TAB_ID, {
      connectionId: TEST_CONNECTION_ID,
      database: TEST_TABLE_DATABASE,
      table: TEST_TABLE_NAME,
      isView: false,
    })
    const fetching = useTableDataStore.getState().fetchPage(TAB_ID, { page: 1, select: null })

    useTableDataStore.getState().cleanupTab(TAB_ID)
    page.resolvePage(tablePageResponse(PAGE))
    await fetching

    expect(tab()).toBeUndefined()
    expect(ipc.payloads('evict_results')).toEqual([
      { connectionId: TEST_CONNECTION_ID, tabId: TAB_ID },
    ])
  })

  it('refetches page 1 in SQL when the sort, filters or page size change', async () => {
    await loadTablePage(TAB_ID, PAGE)
    await useTableDataStore.getState().fetchPage(TAB_ID, { page: THIRD_PAGE_NUMBER, select: null })

    await sortView(REF, { column: 'name', direction: 'desc' })
    expect(lastPageRequest()).toMatchObject({ page: 1, sortColumn: 'name', sortDirection: 'desc' })

    applyFilters(REF, [{ column: 'name', operator: '==', value: 'Bob' }])
    await vi.waitFor(() =>
      expect(lastPageRequest()).toMatchObject({
        page: 1,
        filterModel: [{ column: 'name', operator: '==', value: 'Bob' }],
      })
    )
    await vi.waitFor(() => expect(tab().page.isLoading).toBe(false))

    await useTableDataStore.getState().setPageSize(TAB_ID, CUSTOM_PAGE_SIZE)
    expect(lastPageRequest()).toMatchObject({ page: 1, pageSize: CUSTOM_PAGE_SIZE })
    expect(tab().view.spec.sort).toEqual({ column: 'name', direction: 'desc' })
  })
})

describe('useTableDataStore — foreign keys', () => {
  it('keeps single-column foreign keys and loads the page when the lookup fails', async () => {
    ipc.override('get_table_foreign_keys', () => FOREIGN_KEY_FIXTURES)
    await loadTablePage(TAB_ID, PAGE)

    await vi.waitFor(() => expect(tab().meta.foreignKeys).toEqual([EXPECTED_SIMPLE_FOREIGN_KEY]))
    expect(tab().view.editTarget.foreignKeys).toEqual([EXPECTED_SIMPLE_FOREIGN_KEY])

    ipc.override('get_table_foreign_keys', () => {
      throw new Error('FK fetch error')
    })
    await useTableDataStore.getState().loadTableData(TAB_ID)

    expect(tab().meta.foreignKeys).toEqual([])
    expect(rowsOf(TAB_ID, 0)).toEqual(ROWS)
    expect(tab().page.error).toBeNull()
  })
})

describe('useTableDataStore — rows inserted on the table route', () => {
  async function saveInsertedRow() {
    ipc.override('insert_table_row', () => [
      ['id', INSERTED_CHARLIE_ID],
      ['name', 'Charlie'],
    ])
    insertDraftRow(REF)
    updateCellValue(REF, 1, 'Charlie')
    return saveCurrentRow(REF)
  }

  it('appends the inserted row to the slot and selects it instead of re-running the page', async () => {
    await loadTablePage(TAB_ID, PAGE)
    ipc.override('append_result_row', () => APPEND_CHARLIE_RESPONSE)

    await expect(saveInsertedRow()).resolves.toBe(true)

    expect(ipc.payloads('append_result_row')).toEqual([
      expect.objectContaining({
        tabId: TAB_ID,
        resultIndex: 0,
        queryId: PAGE_ONE_QUERY_ID,
        baseViewVersion: 1,
        row: CHARLIE_ROW,
      }),
    ])
    expect(pageRequestNumbers()).toEqual([1])
    expect(rowsOf(TAB_ID, 0)).toEqual(ROWS_WITH_CHARLIE)
    expect(tab().view.selection.rowIndex).toBe(APPENDED_ROW_INDEX)
    expect(tab().view.slot.viewRowCount).toBe(AFTER_APPEND_ROW_COUNT)
  })

  it('reloads the current page when the slot refuses the appended row', async () => {
    await loadTablePage(TAB_ID, PAGE)
    ipc.override('append_result_row', () => {
      throw new Error('view_superseded: current=2')
    })

    await saveInsertedRow()

    await vi.waitFor(() => expect(pageRequestNumbers()).toEqual([1, 1]))
  })

  it('warns that the saved row is not shown when the page is at the row ceiling', async () => {
    await loadTablePage(TAB_ID, PAGE)
    ipc.override('append_result_row', () => {
      throw new Error('row_ceiling_reached: ceiling=2')
    })

    await expect(saveInsertedRow()).resolves.toBe(true)

    await expectToast('warning', "The page is at the row limit, so the new row isn't shown.")
    expect(pageRequestNumbers()).toEqual([1])
    expect(useToastStore.getState().toasts.map((toast) => toast.variant)).not.toContain('success')
  })
})

describe('useTableDataStore — expired pages', () => {
  it('refetches the current page once it expires, but not while an edit is dirty', async () => {
    await loadTablePage(TAB_ID, PAGE)
    routeOf(REF).lifecycle.onExpired(REF)
    await vi.waitFor(() => expect(pageRequestNumbers()).toEqual([1, 1]))
    await vi.waitFor(() => expect(tab().view.residency.rows.status).not.toBe('restoring'))

    insertDraftRow(REF)
    updateCellValue(REF, 1, 'Draft')

    routeOf(REF).lifecycle.onExpired(REF)
    expect(tab().view.residency.isExpired).toBe(true)
    expect(pageRequestNumbers()).toEqual([1, 1])

    discardCurrentRow(REF)

    await vi.waitFor(() => expect(pageRequestNumbers()).toEqual([1, 1, 1]))
    await vi.waitFor(() => expect(tab().view.residency.isExpired).toBe(false))
    expect(lastPageRequest()).toMatchObject({ page: 1 })
  })

  it('refetches a page that expired during an edit once the row is saved', async () => {
    await loadTablePage(TAB_ID, PAGE)
    startEditingRow(REF, 0)
    updateCellValue(REF, 1, 'Alicia')
    routeOf(REF).lifecycle.onExpired(REF)
    ipc.override('update_table_row', () => undefined)
    ipc.override('update_result_cell', () => {
      throw new Error('disk full')
    })

    await expect(saveCurrentRow(REF)).resolves.toBe(true)

    await expectToast('warning', 'cache may be stale. Reload the table to refresh.')
    await vi.waitFor(() => expect(pageRequestNumbers()).toEqual([1, 1]))
  })
})

describe('useTableDataStore — rows deleted on the table route', () => {
  it('tells the user to reload the table when the slot cannot drop the deleted row', async () => {
    await loadTablePage(TAB_ID, PAGE)
    setSelectedRow(REF, 0)
    ipc.override('delete_table_row', () => undefined)
    ipc.override('remove_result_rows', () => {
      throw new Error('cache write failed')
    })

    await expect(deleteRows(REF)).resolves.toBe(1)

    await expectToast(
      'error',
      "1 row deleted, but the result couldn't be updated. Reload the table to refresh."
    )
  })

  it('deletes a row with a binary primary key by its bytes, not its hex text', async () => {
    const binaryKeyColumns = [
      makeTableColumnMeta({
        name: 'id',
        dataType: 'VARBINARY',
        isPrimaryKey: true,
        isBinary: true,
      }),
      makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR', isNullable: true }),
    ]
    await loadTablePage(TAB_ID, {
      columns: binaryKeyColumns,
      rows: [['0x0102', 'Alice']],
      primaryKey: { ...PRIMARY_KEY, hasAutoIncrement: false },
    })
    setSelectedRow(REF, 0)
    ipc.override('delete_table_row', () => undefined)
    ipc.override('remove_result_rows', () => ({
      viewVersion: AFTER_DELETE_VIEW_VERSION,
      viewRowCount: 0,
      totalRows: 0,
    }))

    await expect(deleteRows(REF)).resolves.toBe(1)

    expect(ipc.payloads('delete_table_row')).toEqual([
      expect.objectContaining({
        primaryKeyValues: { id: envelopeForBytes(BINARY_PRIMARY_KEY_BYTES) },
      }),
    ])
  })

  it('never tombstones a page that was refetched while its rows were being deleted', async () => {
    await loadTablePage(TAB_ID, PAGE)
    setSelectedRow(REF, 0)
    let finishDelete: () => void = () => {}
    ipc.override('delete_table_row', () => new Promise<void>((resolve) => (finishDelete = resolve)))
    ipc.override('remove_result_rows', () => {
      throw new Error('stale_query')
    })

    const deletion = deleteRows(REF)
    await vi.waitFor(() =>
      expect(ipc.payloads('delete_table_row')).toEqual([
        expect.objectContaining({ primaryKeyValues: { id: 1 } }),
      ])
    )
    ipc.override('fetch_table_page', () =>
      tablePageResponse({ ...PAGE, queryId: PAGE_TWO_QUERY_ID })
    )
    await useTableDataStore.getState().refreshData(TAB_ID)
    finishDelete()
    await deletion

    expect(ipc.payloads('remove_result_rows')).toEqual([
      expect.objectContaining({ queryId: PAGE_ONE_QUERY_ID }),
    ])
    expect(tab().view.slot.viewVersion).toBe(1)
    await expectToast(
      'error',
      "1 row deleted, but the result couldn't be updated. Reload the table to refresh."
    )
  })
})

describe('useTableDataStore — row residency', () => {
  it('starts the eviction timer for a page that lands hidden and restores it through a window read', async () => {
    vi.useFakeTimers()
    showTableTab('conn-2')
    await loadTablePage(TAB_ID, PAGE)

    expect(tab().view.residency.rows).toEqual({
      status: 'resident',
      isActive: false,
      inactiveSince: expect.any(Number),
    })
    expect(frontendCacheLifecycle.hasInactiveTimer('table-data:tab-1')).toBe(true)

    await vi.advanceTimersByTimeAsync(INACTIVE_EVICTION_DELAY_MS)
    expect(tab().view.residency.rows.status).toBe('evicted')
    expect(rowsOf(TAB_ID, 0)).toEqual([])
    vi.useRealTimers()

    ipc.override('fetch_result_window', () => RESIDENCY_WINDOW_RESPONSE)
    await useTableDataStore.getState().markTableDataSurfaceActive(TAB_ID)

    expect(tab().view.residency.rows).toMatchObject({ status: 'resident', isActive: true })
    expect(rowsOf(TAB_ID, 0)).toEqual(ROWS)
    expect(pageRequestNumbers()).toEqual([1])
  })
})

describe('useTableDataStore — cancelLoad', () => {
  it('issues cancel_query once and reports the interrupted fetch as a cancellation', async () => {
    await loadTablePage(TAB_ID, PAGE)
    await useTableDataStore.getState().cancelLoad(TAB_ID)
    expect(ipc.payloads('cancel_query')).toEqual([])

    const page = deferredPage()
    ipc.override('fetch_table_page', () => page.pending)
    ipc.override('cancel_query', () => true)
    const fetching = useTableDataStore.getState().refreshData(TAB_ID)

    await useTableDataStore.getState().cancelLoad(TAB_ID)
    await useTableDataStore.getState().cancelLoad(TAB_ID)

    expect(ipc.payloads('cancel_query')).toEqual([
      expect.objectContaining({ connectionId: TEST_CONNECTION_ID, tabId: TAB_ID }),
    ])
    expect(tab().page.isCancelling).toBe(true)
    await expectToast('success', 'Query cancelled')

    page.rejectPage(new Error('Data query failed: query execution was interrupted'))
    await fetching

    expect(tab().page).toMatchObject({
      error: 'Query cancelled by user',
      isLoading: false,
      isCancelling: false,
    })
  })

  it('clears isCancelling when no running query is found and lets the fetch finish', async () => {
    await loadTablePage(TAB_ID, PAGE)
    const page = deferredPage()
    ipc.override('fetch_table_page', () => page.pending)
    ipc.override('cancel_query', () => false)
    const fetching = useTableDataStore.getState().refreshData(TAB_ID)

    await useTableDataStore.getState().cancelLoad(TAB_ID)
    expect(tab().page.isCancelling).toBe(false)

    page.resolvePage(tablePageResponse(PAGE))
    await fetching
    expect(tab().page).toMatchObject({ isLoading: false, error: null })
  })
})
