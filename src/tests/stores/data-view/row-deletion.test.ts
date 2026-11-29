import { describe, it, expect, vi } from 'vitest'
import { ipc, expectToast } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef, type ResultPatch } from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import { flat, withRows } from '../../helpers/query-test-utils'
import { patchResult, registerQueryStoreSetup } from '../../helpers/query-store-fixtures'
import { DEFAULT_ROW_CEILING } from '../../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'
import {
  ALL_THREE_ROWS_RANGE,
  CONCURRENT_SORT_VIEW_VERSION,
  DELETE_QUERY_ID,
  DELETED_TWO_ROWS_COUNT,
  DELETION_ROWS,
  EXPECTED_DELETE_FIRST_AND_THIRD_PRIMARY_KEYS,
  EXPECTED_DOUBLE_SUPERSEDED_VERSIONS,
  EXPECTED_REMOVE_FIRST_AND_THIRD_PAYLOAD,
  EXPECTED_SUPERSEDED_RETRY_VERSIONS,
  FIRST_AND_THIRD_RANGES,
  INITIAL_ROW_COUNT,
  NEXT_VIEW_VERSION,
  PROGRESS_THRESHOLD_MS,
  RETRIED_VIEW_VERSION,
  SECOND_DELETE_CALL_NUMBER,
  SECOND_ROW_ID,
  SORTED_BASE_INDICES,
  SORTED_FIRST_ROW,
  SORTED_WINDOW_RESPONSE,
} from './row-deletion.fixtures'

const USERS_SELECT_SQL = 'SELECT id, name FROM users'
const DELETE_TAB_ID = 'tab-del'
const DELETE_SELECTED_ALL_TAB_ID = 'tab-del-sel'
const DELETE_CAS_TAB_ID = 'tab-del-cas'
const DELETE_LATE_TAB_ID = 'tab-del-late'
const DELETE_STALE_TAB_ID = 'tab-del-stale'
const DELETE_DOUBLE_CAS_TAB_ID = 'tab-del-cas2'
const DELETE_READONLY_TAB_ID = 'tab-del-ro'
const DELETE_NO_PK_TAB_ID = 'tab-del-nopk'
const DELETE_NO_CONN_TAB_ID = 'tab-del-noconn'
const DELETE_NO_KEY_COL_TAB_ID = 'tab-del-nokey'
const DELETE_OLD_VIEW_TAB_ID = 'tab-del-old'
const DELETE_CAP_TAB_ID = 'tab-del-cap'
const DELETE_LOAD_FAIL_TAB_ID = 'tab-del-load'
const DELETE_EXPIRED_TAB_ID = 'tab-del-exp'
const DELETE_PARTIAL_ERR_TAB_ID = 'tab-del-err'
const DELETE_FIRST_ERR_TAB_ID = 'tab-del-first-err'
const DELETE_SELECTED_ONLY_TAB_ID = 'tab-del-selected'
const DELETE_EMPTY_TAB_ID = 'tab-del-empty'
const DELETE_PROGRESS_TAB_ID = 'tab-del-progress'

registerQueryStoreSetup()

describe('deleteResultRows', () => {
  const editMetadata = {
    users: {
      database: TEST_DATABASE,
      table: 'users',
      columns: [],
      primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
      foreignKeys: [],
    },
  }

  function setupEditableResult(tabId: string, overrides: ResultPatch = {}) {
    useQueryStore.getState().setContent(tabId, USERS_SELECT_SQL)
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        [tabId]: { ...prev.tabs[tabId], connectionId: TEST_CONNECTION_ID },
      },
    }))
    patchResult(tabId, {
      view: {
        slot: {
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
          ],
          queryId: DELETE_QUERY_ID,
          totalRows: INITIAL_ROW_COUNT,
          viewVersion: 1,
          connectionId: TEST_CONNECTION_ID,
        },
        selection: { rowIndex: 1 },
        editTarget: {
          tableName: 'users',
          tables: editMetadata,
          boundIndexByName: new Map([
            ['id', 0],
            ['name', 1],
          ]),
        },
        checked: {
          ranges: FIRST_AND_THIRD_RANGES,
          viewVersion: 1,
        },
      },
      ...withRows(DELETION_ROWS),
      latestKnownViewVersion: 1,
      lastExecutedSql: USERS_SELECT_SQL,
    })
    patchResult(tabId, overrides)
  }

  function removedResponse() {
    ipc.overridePayload<{ baseIndices: number[] }>('remove_result_rows', (args) => {
      const removed = args.baseIndices.length
      const remainingRows = INITIAL_ROW_COUNT - removed
      return {
        viewVersion: NEXT_VIEW_VERSION,
        viewRowCount: remainingRows,
        totalRows: remainingRows,
      }
    })
  }

  it('deletes checked rows by key, tombstones exactly those base indices, and never re-runs', async () => {
    ipc.override('delete_table_row', () => undefined)
    removedResponse()
    setupEditableResult(DELETE_TAB_ID)

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_TAB_ID))

    expect(count).toBe(DELETED_TWO_ROWS_COUNT)
    expect(ipc.payloads<Record<string, unknown>>('delete_table_row')).toEqual(
      EXPECTED_DELETE_FIRST_AND_THIRD_PRIMARY_KEYS.map((expected) =>
        expect.objectContaining(expected)
      )
    )
    expect(ipc.payloads('remove_result_rows')).toEqual([EXPECTED_REMOVE_FIRST_AND_THIRD_PAYLOAD])
    expect(ipc.payloads('execute_query')).toEqual([])
    expect(ipc.payloads('reexecute_single_result')).toEqual([])

    const result = flat(DELETE_TAB_ID)
    expect(result.view.slot.totalRows).toBe(1)
    expect(result.view.slot.viewRowCount).toBe(1)
    expect(result.view.slot.viewVersion).toBe(NEXT_VIEW_VERSION)
    expect(result.view.selection.rowIndex).toBeNull()
    expect(result.view.checked.ranges).toEqual([])
    await expectToast('success', 'Rows deleted')
  })

  it('resolves unloaded checked rows (header select-all) to base indices before deleting', async () => {
    ipc.override('delete_table_row', () => undefined)
    removedResponse()
    setupEditableResult(DELETE_SELECTED_ALL_TAB_ID, {
      ...withRows(SORTED_FIRST_ROW),
      view: {
        slot: { viewRowCount: INITIAL_ROW_COUNT },
        checked: { ranges: ALL_THREE_ROWS_RANGE },
      },
    })
    ipc.override('fetch_result_window', () => SORTED_WINDOW_RESPONSE)

    await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_SELECTED_ALL_TAB_ID))

    expect(ipc.payloads('fetch_result_window')).toEqual([
      expect.objectContaining({ queryId: DELETE_QUERY_ID }),
    ])
    expect(ipc.payloads('remove_result_rows')).toEqual([
      expect.objectContaining({ baseIndices: SORTED_BASE_INDICES }),
    ])
  })

  it('retries a superseded tombstone write once against the current version', async () => {
    ipc.override('delete_table_row', () => undefined)
    let attempt = 0
    ipc.override('remove_result_rows', () => {
      attempt += 1
      if (attempt === 1) throw new Error('view_superseded: current=5')
      return { viewVersion: RETRIED_VIEW_VERSION, viewRowCount: 1, totalRows: 1 }
    })
    setupEditableResult(DELETE_CAS_TAB_ID)

    await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_CAS_TAB_ID))

    const calls = ipc.payloads<Record<string, unknown>>('remove_result_rows')
    expect(calls.map((call) => call.baseViewVersion)).toEqual(EXPECTED_SUPERSEDED_RETRY_VERSIONS)
    expect(flat(DELETE_CAS_TAB_ID).view.slot.viewVersion).toBe(RETRIED_VIEW_VERSION)
  })

  it('never repaints a tombstone response older than the view already painted', async () => {
    ipc.override('delete_table_row', () => {
      patchResult(DELETE_LATE_TAB_ID, {
        view: { slot: { viewVersion: CONCURRENT_SORT_VIEW_VERSION } },
        latestKnownViewVersion: CONCURRENT_SORT_VIEW_VERSION,
      })
      return undefined
    })
    ipc.override('remove_result_rows', () => ({
      viewVersion: NEXT_VIEW_VERSION,
      viewRowCount: 1,
      totalRows: 1,
    }))
    setupEditableResult(DELETE_LATE_TAB_ID)

    await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_LATE_TAB_ID))

    const result = flat(DELETE_LATE_TAB_ID)
    expect(result.view.slot.viewVersion).toBe(CONCURRENT_SORT_VIEW_VERSION)
    expect(result.view.checked.ranges).toEqual([])
    expect(result.view.edit.state).toBeNull()
    await expectToast('success', 'Rows deleted')
  })

  it('marks the result stale with the Refresh failed toast when remove_result_rows fails', async () => {
    ipc.override('delete_table_row', () => undefined)
    ipc.override('remove_result_rows', () => {
      throw new Error('cache write failed')
    })
    setupEditableResult(DELETE_STALE_TAB_ID)

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_STALE_TAB_ID))

    expect(count).toBe(DELETED_TWO_ROWS_COUNT)
    expect(flat(DELETE_STALE_TAB_ID).view.edit.isStale).toBe(true)
    expect(flat(DELETE_STALE_TAB_ID).view.checked.ranges).toEqual([])
    await expectToast(
      'error',
      "2 rows deleted, but the result couldn't be updated. Re-run the query to refresh."
    )
    expect(ipc.payloads('execute_query')).toEqual([])
  })

  it('treats a second superseded refusal like any other tombstone failure', async () => {
    ipc.override('delete_table_row', () => undefined)
    ipc.override('remove_result_rows', () => {
      throw new Error('view_superseded: current=9')
    })
    setupEditableResult(DELETE_DOUBLE_CAS_TAB_ID)

    await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_DOUBLE_CAS_TAB_ID))

    const calls = ipc.payloads<Record<string, unknown>>('remove_result_rows')
    expect(calls.map((call) => call.baseViewVersion)).toEqual(EXPECTED_DOUBLE_SUPERSEDED_VERSIONS)
    expect(flat(DELETE_DOUBLE_CAS_TAB_ID).view.edit.isStale).toBe(true)
  })

  it('refuses to delete and warns when the result is not in edit mode', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_READONLY_TAB_ID, {
      view: { editTarget: { tableName: null } },
    })

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_READONLY_TAB_ID))

    expect(count).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    await expectToast('error', 'Enable edit mode')
  })

  it('refuses when the table has no key, or there is no edit connection', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_NO_PK_TAB_ID, {
      view: { editTarget: { tables: { users: { ...editMetadata.users, primaryKey: null } } } },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_NO_PK_TAB_ID))
    ).toBe(0)
    await expectToast('error', 'no primary or unique key')

    setupEditableResult(DELETE_NO_CONN_TAB_ID, {
      view: { slot: { connectionId: '' } },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_NO_CONN_TAB_ID))
    ).toBe(0)
    await expectToast('error', 'No active connection')
    expect(ipc.payloads('delete_table_row')).toEqual([])
  })

  it('refuses to delete when the key columns are absent from the result set', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_NO_KEY_COL_TAB_ID, {
      view: { editTarget: { boundIndexByName: new Map([['name', 1]]) } },
    })

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_NO_KEY_COL_TAB_ID))

    expect(count).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    await expectToast('error', 'key columns')
  })

  it('deletes nothing for checked ranges of an older view, or above the 10,000-row cap', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_OLD_VIEW_TAB_ID, {
      view: { checked: { viewVersion: 0 } },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_OLD_VIEW_TAB_ID))
    ).toBe(0)
    expect(flat(DELETE_OLD_VIEW_TAB_ID).view.checked.ranges).toEqual([])

    setupEditableResult(DELETE_CAP_TAB_ID, {
      view: {
        slot: { viewRowCount: DEFAULT_ROW_CEILING },
        checked: { ranges: [[0, DEFAULT_ROW_CEILING]] },
      },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_CAP_TAB_ID))
    ).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    expect(ipc.payloads('fetch_result_window')).toEqual([])
  })

  it('shows Delete failed and deletes nothing when the checked rows cannot be loaded', async () => {
    ipc.override('delete_table_row', () => undefined)
    ipc.override('fetch_result_window', () => {
      throw new Error('offline')
    })
    setupEditableResult(DELETE_LOAD_FAIL_TAB_ID, {
      ...withRows([]),
      view: {
        slot: { viewRowCount: INITIAL_ROW_COUNT },
        checked: { ranges: ALL_THREE_ROWS_RANGE },
      },
    })

    expect(
      await useQueryStore
        .getState()
        .deleteResultRows(activeQuerySurfaceRef(DELETE_LOAD_FAIL_TAB_ID))
    ).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    await expectToast('error', 'offline')
  })

  it('routes results_expired while loading checked rows to the expired block', async () => {
    ipc.override('fetch_result_window', () => {
      throw new Error('results_expired: gone')
    })
    setupEditableResult(DELETE_EXPIRED_TAB_ID, {
      ...withRows([]),
      view: {
        slot: { viewRowCount: INITIAL_ROW_COUNT },
        checked: { ranges: ALL_THREE_ROWS_RANGE },
      },
    })

    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_EXPIRED_TAB_ID))
    ).toBe(0)
    expect(flat(DELETE_EXPIRED_TAB_ID).view.residency.isExpired).toBe(true)
  })

  it('stops on the first failed delete and tombstones only the deleted subset', async () => {
    let callCount = 0
    ipc.override('delete_table_row', () => {
      callCount += 1
      if (callCount === SECOND_DELETE_CALL_NUMBER) throw new Error('FK constraint')
      return undefined
    })
    removedResponse()
    useToastStore.setState({ toasts: [] })
    setupEditableResult(DELETE_PARTIAL_ERR_TAB_ID)

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_PARTIAL_ERR_TAB_ID))

    expect(count).toBe(1)
    expect(ipc.payloads('remove_result_rows')).toEqual([
      expect.objectContaining({ baseIndices: [0] }),
    ])
    const result = flat(DELETE_PARTIAL_ERR_TAB_ID)
    expect(result.view.edit.saveError).toBe('FK constraint')
    await expectToast('error', 'FK constraint')
    expect(
      useToastStore
        .getState()
        .toasts.some((toast) => toast.variant === 'success' && toast.title === 'Rows deleted')
    ).toBe(false)
  })

  it('records the error and tombstones nothing when the first delete fails', async () => {
    ipc.override('delete_table_row', () => {
      throw new Error('access denied')
    })
    setupEditableResult(DELETE_FIRST_ERR_TAB_ID)

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_FIRST_ERR_TAB_ID))

    expect(count).toBe(0)
    expect(ipc.payloads('remove_result_rows')).toEqual([])
    const result = flat(DELETE_FIRST_ERR_TAB_ID)
    expect(result.rows).toEqual(DELETION_ROWS)
    expect(result.view.edit.saveError).toBe('access denied')
    await expectToast('error', 'access denied')
  })

  it('deletes the selected row when nothing is checked', async () => {
    ipc.override('delete_table_row', () => undefined)
    removedResponse()
    setupEditableResult(DELETE_SELECTED_ONLY_TAB_ID, {
      view: { checked: { ranges: [] } },
    })

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_SELECTED_ONLY_TAB_ID))

    expect(count).toBe(1)
    expect(ipc.payloads<Record<string, unknown>>('delete_table_row')).toEqual([
      expect.objectContaining({ primaryKeyValues: { id: SECOND_ROW_ID } }),
    ])
    expect(ipc.payloads('remove_result_rows')).toEqual([
      expect.objectContaining({ baseIndices: [1] }),
    ])
  })

  it('no-ops when nothing is checked and no row is selected', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_EMPTY_TAB_ID, {
      view: { checked: { ranges: [] }, selection: { rowIndex: null } },
    })

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_EMPTY_TAB_ID))
    expect(count).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    expect(flat(DELETE_EMPTY_TAB_ID).rows).toEqual(DELETION_ROWS)
  })

  it('reports "Deleting… done of n" progress through beginRowAction after 1 s', async () => {
    vi.useFakeTimers()
    try {
      let release: (() => void) | undefined
      ipc.override(
        'delete_table_row',
        () =>
          new Promise<void>((resolve) => {
            release = resolve
          })
      )
      removedResponse()
      setupEditableResult(DELETE_PROGRESS_TAB_ID, {
        view: { checked: { ranges: [[0, 1]] } },
      })

      const deletion = useQueryStore
        .getState()
        .deleteResultRows(activeQuerySurfaceRef(DELETE_PROGRESS_TAB_ID))
      await vi.advanceTimersByTimeAsync(0)
      expect(flat(DELETE_PROGRESS_TAB_ID).view.rowAction).toMatchObject({
        verb: 'Deleting',
        total: 1,
        visible: false,
        cancellable: false,
      })
      await vi.advanceTimersByTimeAsync(PROGRESS_THRESHOLD_MS)
      expect(flat(DELETE_PROGRESS_TAB_ID).view.rowAction?.visible).toBe(true)
      release?.()
      await vi.advanceTimersByTimeAsync(0)
      await deletion
      expect(flat(DELETE_PROGRESS_TAB_ID).view.rowAction).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
