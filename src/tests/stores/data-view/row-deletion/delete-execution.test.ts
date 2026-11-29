import { describe, it, expect, vi } from 'vitest'
import { ipc, expectToast } from '../../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../../stores/query-store'
import { flat, withRows } from '../../../helpers/query-test-utils'
import { patchResult, registerQueryStoreSetup } from '../../../helpers/query-store-fixtures'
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
  INITIAL_ROW_COUNT,
  NEXT_VIEW_VERSION,
  PROGRESS_THRESHOLD_MS,
  RETRIED_VIEW_VERSION,
  SECOND_ROW_ID,
  SORTED_BASE_INDICES,
  SORTED_FIRST_ROW,
  SORTED_WINDOW_RESPONSE,
} from './row-deletion.fixtures'
import { setupEditableResult, stubRemovedResponse } from './test-helpers'

const DELETE_TAB_ID = 'tab-del'
const DELETE_SELECTED_ALL_TAB_ID = 'tab-del-sel'
const DELETE_CAS_TAB_ID = 'tab-del-cas'
const DELETE_LATE_TAB_ID = 'tab-del-late'
const DELETE_STALE_TAB_ID = 'tab-del-stale'
const DELETE_DOUBLE_CAS_TAB_ID = 'tab-del-cas2'
const DELETE_SELECTED_ONLY_TAB_ID = 'tab-del-selected'
const DELETE_EMPTY_TAB_ID = 'tab-del-empty'
const DELETE_PROGRESS_TAB_ID = 'tab-del-progress'

registerQueryStoreSetup()

describe('deleteResultRows execution', () => {
  it('deletes checked rows by key, tombstones exactly those base indices, and never re-runs', async () => {
    ipc.override('delete_table_row', () => undefined)
    stubRemovedResponse()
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
    stubRemovedResponse()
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

  it('deletes the selected row when nothing is checked', async () => {
    ipc.override('delete_table_row', () => undefined)
    stubRemovedResponse()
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
      stubRemovedResponse()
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
