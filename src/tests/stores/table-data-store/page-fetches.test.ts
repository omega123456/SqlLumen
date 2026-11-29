import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ipc, expectToast } from '../../ipc-mock'
import { loadTablePage, tablePageResponse } from '../../helpers/table-data-test-utils'
import { makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { rowsOf } from '../../helpers/query-test-utils'
import { DEFAULT_PAGE_SIZE } from '../../helpers/shared-ipc-fixtures'
import { getResultSurface } from '../../../lib/result-window-cache'
import { useTableDataStore } from '../../../stores/table-data-store'
import { routeOf } from '../../../stores/data-view/route-registry'
import { applyFilters, sortView } from '../../../stores/data-view/view-actions'
import {
  discardCurrentRow,
  insertDraftRow,
  startEditingRow,
  updateCellValue,
} from '../../../stores/data-view/edit-actions'
import { saveCurrentRow } from '../../../stores/data-view/row-save'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  BOOLEAN_ALIAS_ROWS,
  COLUMNS,
  CUSTOM_PAGE_SIZE,
  EXPECTED_SIMPLE_FOREIGN_KEY,
  FOREIGN_KEY_FIXTURES,
  INITIAL_ROW_COUNT,
  NORMALIZED_BOOLEAN_ROWS,
  PAGE,
  PAGE_ONE_QUERY_ID,
  PAGE_TWO_QUERY_ID,
  PRIMARY_KEY,
  ROWS,
  SECOND_PAGE_NUMBER,
  TEST_TABLE_DATABASE,
  TEST_TABLE_NAME,
  THIRD_PAGE_NUMBER,
  USERS_TABLE_KEY,
} from './table-data-store.fixtures'
import {
  TAB_ID,
  REF,
  tab,
  pageRequestNumbers,
  lastPageRequest,
  deferredPage,
  setUpTableDataStoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpTableDataStoreTest()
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
