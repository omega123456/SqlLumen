import { describe, it, expect } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef, type ResultPatch } from '../../../stores/query-store'
import {
  ID_INT_COLUMNS,
  baseIndicesOf,
  flat,
  makeTabState,
  rowsOf,
  withRows,
} from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  BOOLEAN_ALIAS_COLUMNS,
  registerQueryStoreSetup,
  resultWith,
} from '../../helpers/query-store-fixtures'
import {
  ASCENDING_SORT_BASE_INDICES,
  ASCENDING_SORT_WINDOW,
  BASE_ORDER_WINDOW,
  DEFAULT_QUERY_ROWS,
  SORTABLE_CHECKED_RANGES,
  UNSORTED_ID_ROWS,
} from './store.fixtures'

registerQueryStoreSetup()

describe('useQueryStore — sortResults', () => {
  function seedSortable(tabId: string) {
    useQueryStore.getState().setContent(tabId, 'SELECT id FROM t')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        [tabId]: {
          ...prev.tabs[tabId],
          connectionId: TEST_CONNECTION_ID,
          tabStatus: 'success',
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: {
                  columns: [{ name: 'id', dataType: 'INT' }],
                  queryId: 'q-sort',
                  totalRows: 3,
                  viewVersion: 1,
                },
                checked: { ranges: SORTABLE_CHECKED_RANGES, viewVersion: 1 },
              },
              latestKnownViewVersion: 1,
              lastExecutedSql: 'SELECT id FROM t',
              ...withRows(UNSORTED_ID_ROWS),
            }),
          ],
        },
      },
    }))
  }

  function setupSortableTab(overrides: ResultPatch = {}) {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          content: 'CALL proc()',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith(
              overrides,
              resultWith({
                view: {
                  slot: {
                    queryId: 'q1',
                    columns: ID_INT_COLUMNS,
                    totalRows: 3,
                  },
                  spec: { sort: { column: 'id', direction: 'asc' as const } },
                },
                resultStatus: 'success',
                ...withRows(UNSORTED_ID_ROWS),
                lastExecutedSql: 'SELECT id FROM t',
              })
            ),
          ],
        }),
      },
    })
  }

  it('sorts through set_result_view and paints the sorted first window', async () => {
    seedSortable(TEST_TAB_ID)
    ipc.override('set_result_view', () => ({
      viewVersion: 2,
      viewRowCount: 3,
      totalRows: 3,
      firstWindow: ASCENDING_SORT_WINDOW,
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'asc' })

    expect(ipc.payloads('set_result_view')[0]).toMatchObject({
      queryId: 'q-sort',
      baseViewVersion: 1,
      viewSpec: { sort: { column: 'id', direction: 'asc' }, filters: [] },
    })
    const result = flat(TEST_TAB_ID)
    expect(result.view.spec.sort).toEqual({ column: 'id', direction: 'asc' })
    expect(result.rows).toEqual(DEFAULT_QUERY_ROWS)
    expect(baseIndicesOf(TEST_TAB_ID)).toEqual(ASCENDING_SORT_BASE_INDICES)
    expect(result.view.checked.ranges).toEqual([])
    expect(ipc.calls('sort_results')).toEqual([])
  })

  it('clearing the sort restores base order in Rust with no execute command', async () => {
    seedSortable(TEST_TAB_ID)
    ipc.override('set_result_view', () => ({
      viewVersion: 3,
      viewRowCount: 3,
      totalRows: 3,
      firstWindow: BASE_ORDER_WINDOW,
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: null })

    expect(ipc.payloads('set_result_view')[0]).toMatchObject({
      viewSpec: { sort: null, filters: [] },
    })
    expect(ipc.payloads('execute_query')).toEqual([])
    expect(ipc.payloads('reexecute_single_result')).toEqual([])
    const result = flat(TEST_TAB_ID)
    expect(result.view.spec.sort).toBeNull()
    expect(result.rows).toEqual(UNSORTED_ID_ROWS)
  })

  it('normalizes tinyint boolean aliases in the sorted window', async () => {
    useQueryStore.getState().setContent('tab-bool', 'SELECT * FROM flags')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-bool': {
          ...prev.tabs['tab-bool'],
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: {
                  columns: BOOLEAN_ALIAS_COLUMNS,
                  queryId: 'q-bool',
                  totalRows: 1,
                  viewVersion: 1,
                },
              },
              ...withRows([[1, 0, 'x']]),
            }),
          ],
        },
      },
    }))
    ipc.override('set_result_view', () => ({
      viewVersion: 2,
      viewRowCount: 1,
      totalRows: 1,
      firstWindow: { offset: 0, rows: [[true, false, 'x']], baseIndices: [0] },
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef('tab-bool'), { column: 'label', direction: 'desc' })

    expect(flat('tab-bool').rows).toEqual([[1, 0, 'x']])
  })

  it('ignores a sort request for an unknown tab', async () => {
    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef('missing'), { column: 'id', direction: 'asc' })
    expect(ipc.payloads('set_result_view')).toEqual([])
  })

  it('skips the state update if the tab was cleaned up during the sort', async () => {
    seedSortable(TEST_TAB_ID)
    let release: (() => void) | undefined
    ipc.override(
      'set_result_view',
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              viewVersion: 2,
              viewRowCount: 3,
              totalRows: 3,
              firstWindow: ASCENDING_SORT_WINDOW,
            })
        })
    )
    const sortPromise = useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'asc' })
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, TEST_TAB_ID)
    release?.()
    await sortPromise
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
  })

  it('clears the sort of a non-re-executable (CALL) result in Rust without a re-run', async () => {
    setupSortableTab({ reExecutable: false })
    ipc.override('set_result_view', () => ({
      viewVersion: 2,
      viewRowCount: 3,
      totalRows: 3,
      firstWindow: BASE_ORDER_WINDOW,
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: null })

    const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tab.results[0].view.spec.sort).toBeNull()
    expect(rowsOf(TEST_TAB_ID, 0)).toEqual(UNSORTED_ID_ROWS)
    expect(ipc.payloads('reexecute_single_result')).toEqual([])
    expect(ipc.payloads('execute_call_query')).toEqual([])
  })

  it('handles a sort IPC error by keeping the previous view and showing the band', async () => {
    setupSortableTab({ reExecutable: true })
    ipc.override('set_result_view', () => {
      throw new Error('Sort failed')
    })

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'desc' })

    const result = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
    expect(result.view.spec.sort?.direction).toBe('asc')
    expect(result.view.spec.error).toBe('Sort failed')
  })
})
