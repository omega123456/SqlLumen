import { describe, it, expect } from 'vitest'
import { act } from '@testing-library/react'
import { ipc } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef, querySurfaceRef } from '../../../stores/query-store'
import { retryWindow } from '../../../stores/data-view/view-actions'
import { getResultSurface, requestVisibleRange } from '../../../lib/result-window-cache'
import { rowsOf } from '../../helpers/query-test-utils'
import { registerQueryEditStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  LARGE_VIEW_ROW_COUNT,
  OUT_OF_RANGE_RESULT_INDEX,
  PEOPLE_BASE_INDICES_ALL,
  PEOPLE_CHARLIE_BASE_INDICES,
  PEOPLE_CHARLIE_ONLY_ROWS,
  PEOPLE_FILTER_A,
  PEOPLE_FILTERED_BASE_INDICES,
  PEOPLE_FILTERED_ROW_COUNT,
  PEOPLE_FILTERED_ROWS,
  PEOPLE_ROWS,
  PEOPLE_TOTAL_ROWS,
  STALE_REPLACEMENT_VIEW_VERSION,
  UNLOADED_VISIBLE_RANGE,
  VIEW_VERSION_2,
  VIEW_VERSION_3,
  peopleViewResponse,
} from './edit.fixtures'
import {
  deferSetResultView,
  firstQueryResult,
  flushViewMicrotasks,
  registerPeopleViewSetup,
} from './view-test-helpers'

registerQueryEditStoreSetup()

describe('result view filter and sort', () => {
  const TAB = TEST_TAB_ID
  const CONN = TEST_CONNECTION_ID

  registerPeopleViewSetup()

  describe('applyQueryFilters', () => {
    it('sends the whole view spec with the latest known version and paints the first window', async () => {
      ipc.override('set_result_view', () =>
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
      )

      await act(async () => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
        expect(firstQueryResult().view.spec.applying).toBe('filter')
        await flushViewMicrotasks()
      })

      expect(ipc.payloads('set_result_view')).toEqual([
        {
          connectionId: CONN,
          tabId: TAB,
          resultIndex: 0,
          queryId: 'q-1',
          baseViewVersion: 1,
          viewSpec: { sort: null, filters: PEOPLE_FILTER_A },
        },
      ])
      const painted = firstQueryResult()
      expect(painted.view.spec.applying).not.toBe('filter')
      expect(painted.view.spec.filters).toEqual(PEOPLE_FILTER_A)
      expect(painted.view.slot.viewVersion).toBe(VIEW_VERSION_2)
      expect(painted.view.slot.viewRowCount).toBe(PEOPLE_FILTERED_ROW_COUNT)
      expect(painted.view.slot.totalRows).toBe(PEOPLE_TOTAL_ROWS)
      expect(rowsOf(TAB)).toEqual(PEOPLE_FILTERED_ROWS)
      expect(painted.view.checked.ranges).toEqual([])
      expect(painted.view.checked.viewVersion).toBe(VIEW_VERSION_2)
      expect(painted.view.selection.rowIndex).toBeNull()
      expect(ipc.payloads('execute_query')).toEqual([])
    })

    it('keeps the current sort when filtering', async () => {
      act(() => {
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...state.tabs[TAB],
              results: [
                resultWith(
                  {
                    view: { spec: { sort: { column: 'name', direction: 'desc' } } },
                  },
                  firstQueryResult()
                ),
              ],
            },
          },
        }))
      })
      ipc.override('set_result_view', () =>
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_CHARLIE_ONLY_ROWS, PEOPLE_CHARLIE_BASE_INDICES)
      )

      await act(async () => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
        await flushViewMicrotasks()
      })

      expect(ipc.payloads('set_result_view')).toEqual([
        expect.objectContaining({
          viewSpec: { sort: { column: 'name', direction: 'desc' }, filters: PEOPLE_FILTER_A },
        }),
      ])
      expect(firstQueryResult().view.spec.sort?.column).toBe('name')
    })

    it('clearing filters restores the unfiltered view in Rust without a re-run', async () => {
      ipc.override('set_result_view', () =>
        peopleViewResponse(VIEW_VERSION_3, PEOPLE_ROWS, PEOPLE_BASE_INDICES_ALL)
      )

      await act(async () => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), [])
        await flushViewMicrotasks()
      })

      expect(ipc.payloads('set_result_view')).toEqual([
        expect.objectContaining({
          viewSpec: { sort: null, filters: [] },
        }),
      ])
      expect(firstQueryResult().view.spec.filters).toEqual([])
      expect(rowsOf(TAB)).toEqual(PEOPLE_ROWS)
      expect(ipc.payloads('execute_query')).toEqual([])
      expect(ipc.payloads('reexecute_single_result')).toEqual([])
    })

    it('ignores an out-of-range result index', () => {
      useQueryStore
        .getState()
        .applyQueryFilters(querySurfaceRef(TAB, OUT_OF_RANGE_RESULT_INDEX), PEOPLE_FILTER_A)
      useQueryStore.getState().applyQueryFilters(querySurfaceRef('missing', 0), PEOPLE_FILTER_A)
      expect(ipc.payloads('set_result_view')).toEqual([])
    })
  })

  describe('sortResults', () => {
    it('shows the sorting overlay while the view request is pending', async () => {
      const pending = deferSetResultView()
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
      })
      expect(firstQueryResult().view.spec.applying).toBe('sort')
      await act(async () => {
        pending[0].resolve(peopleViewResponse(VIEW_VERSION_2, PEOPLE_ROWS, PEOPLE_BASE_INDICES_ALL))
        await sortPromise
      })
      expect(firstQueryResult().view.spec.applying).not.toBe('sort')
    })

    it('discards a response for a result that was replaced meanwhile', async () => {
      const pending = deferSetResultView()
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
      })
      act(() => {
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...state.tabs[TAB],
              results: [
                resultWith(
                  {
                    view: { slot: { queryId: 'q-new' } },
                  },
                  firstQueryResult()
                ),
              ],
            },
          },
        }))
      })
      await act(async () => {
        pending[0].resolve(
          peopleViewResponse(
            STALE_REPLACEMENT_VIEW_VERSION,
            PEOPLE_CHARLIE_ONLY_ROWS,
            PEOPLE_CHARLIE_BASE_INDICES
          )
        )
        await sortPromise
      })
      expect(firstQueryResult().view.slot.viewVersion).toBe(1)
      expect(firstQueryResult().view.spec.sort).toBeNull()
    })
  })

  describe('window retry', () => {
    it('retryResultWindow clears the failed range and refetches it', async () => {
      ipc.override('fetch_result_window', () => {
        throw new Error('offline')
      })
      act(() => {
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...state.tabs[TAB],
              results: [
                resultWith(
                  {
                    view: { slot: { viewRowCount: LARGE_VIEW_ROW_COUNT } },
                  },
                  firstQueryResult()
                ),
              ],
            },
          },
        }))
      })
      useQueryStore.setState((state) => state)
      const surface = getResultSurface(TAB, 0)
      expect(surface).toBeDefined()
      await act(async () => {
        requestVisibleRange(TAB, 0, UNLOADED_VISIBLE_RANGE)
        await flushViewMicrotasks()
      })
      act(() => {
        retryWindow(activeQuerySurfaceRef(TAB))
      })
      expect(firstQueryResult().view.window.failedRange).toBeNull()
    })
  })
})
