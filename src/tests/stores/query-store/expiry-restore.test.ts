import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useQueryStore } from '../../../stores/query-store'
import { rowsOf } from '../../helpers/query-test-utils'
import { act, waitFor } from '@testing-library/react'
import { registerQueryStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import { RESTORED_SECOND_RESULT_ROWS, SECOND_RESULT_ROWS } from './store.fixtures'
import {
  TAB_ID,
  CONN_ID,
  SECOND_RESULT_WINDOW_REQUEST,
  FILTER_EQ_ID_2,
  setupTabWithResult,
  setupMultiResultTab,
  setUpExpiredResultTest,
  cleanUpExpiredResultTest,
} from './result-test-helpers'

const EVICTED_AT_MS = 1234
const FILTERED_VIEW_VERSION = 3
const EVICTED_INACTIVE_SINCE = 123

interface DeferredWindow {
  resolve?: (value: Record<string, unknown>) => void
}

function evictFilteredFirstResult(): void {
  act(() => {
    useQueryStore.setState((state) => {
      const tab = state.tabs[TAB_ID]
      if (!tab) return state
      const result = resultWith(
        {
          view: {
            residency: {
              evictedAt: EVICTED_AT_MS,
              rows: {
                status: 'evicted' as const,
                isActive: false,
                inactiveSince: Date.now(),
              },
            },
            spec: { filters: FILTER_EQ_ID_2 },
            slot: { viewVersion: FILTERED_VIEW_VERSION },
          },
        },
        tab.results[0]
      )
      return {
        tabs: {
          ...state.tabs,
          [TAB_ID]: {
            ...tab,
            results: [result],
          },
        },
      }
    })
  })
}

function evictActiveSecondResult(): void {
  act(() => {
    useQueryStore.setState((state) => {
      const tab = state.tabs[TAB_ID]
      if (!tab) return state
      const results = [...tab.results]
      results[1] = resultWith(
        {
          view: {
            residency: {
              rows: {
                status: 'evicted',
                isActive: false,
                inactiveSince: EVICTED_INACTIVE_SINCE,
              },
            },
          },
        },
        results[1]
      )
      return {
        tabs: {
          ...state.tabs,
          [TAB_ID]: { ...tab, results: results, activeResultIndex: 1 },
        },
      }
    })
  })
}

function deferSecondResultWindow(): DeferredWindow {
  const deferred: DeferredWindow = {}
  ipc.override('touch_results', () => ({ status: 'available' }))
  ipc.override(
    'fetch_result_window',
    () =>
      new Promise((resolve) => {
        deferred.resolve = resolve
      })
  )
  return deferred
}

function resolveRestoredSecondWindow(deferred: DeferredWindow): void {
  if (!deferred.resolve) {
    throw new Error('Expected fetch_result_window resolver')
  }
  deferred.resolve({
    offset: 0,
    rows: RESTORED_SECOND_RESULT_ROWS,
    baseIndices: [0],
    viewRowCount: 1,
    viewVersion: 0,
  })
}

registerQueryStoreSetup()

describe('expired results', () => {
  describe('query-store expired result handling', () => {
    beforeEach(() => {
      setUpExpiredResultTest()
    })
    afterEach(() => {
      cleanUpExpiredResultTest()
    })

    it('restores an evicted result by refetching its visible window (no re-run, view kept)', async () => {
      setupTabWithResult()

      evictFilteredFirstResult()

      ipc.override('touch_results', () => ({ status: 'available' }))
      const filteredWindow = {
        offset: 0,
        rows: SECOND_RESULT_ROWS,
        baseIndices: [1],
        viewRowCount: 1,
        viewVersion: FILTERED_VIEW_VERSION,
      }
      ipc.override('fetch_result_window', () => filteredWindow)

      await act(async () => {
        await useQueryStore.getState().markResultSurfaceActive(TAB_ID, 0)
      })

      const result = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(result?.view.residency.rows.status).toBe('resident')
      expect(result?.view.residency.rows.isActive).toBe(true)
      expect(result?.view.residency.evictedAt).toBeNull()
      expect(rowsOf(TAB_ID)).toEqual(SECOND_RESULT_ROWS)
      expect(result?.view.spec.filters).toEqual(FILTER_EQ_ID_2)
      expect(ipc.payloads('touch_results')).toEqual([{ connectionId: CONN_ID, tabId: TAB_ID }])
      expect(ipc.payloads('fetch_result_window')[0]).toMatchObject({
        connectionId: CONN_ID,
        tabId: TAB_ID,
        queryId: 'q-test-1',
        resultIndex: 0,
        viewVersion: FILTERED_VIEW_VERSION,
        offset: 0,
        limit: FIRST_WINDOW_ROWS,
      })
      expect(ipc.payloads('execute_query')).toEqual([])
      expect(ipc.payloads('set_result_view')).toEqual([])
    })

    it('preserves the latest inactive visibility state when restore finishes after switching away', async () => {
      setupMultiResultTab()

      evictActiveSecondResult()

      const deferred = deferSecondResultWindow()

      const restorePromise = useQueryStore.getState().markResultSurfaceActive(TAB_ID, 1)
      await waitFor(() => {
        expect(ipc.payloads('fetch_result_window')).toEqual([SECOND_RESULT_WINDOW_REQUEST])
      })
      act(() => {
        useQueryStore.getState().markResultSurfaceInactive(TAB_ID, 1)
      })
      resolveRestoredSecondWindow(deferred)
      await restorePromise

      const result = useQueryStore.getState().tabs[TAB_ID]?.results[1]
      expect(rowsOf(TAB_ID, 1)).toEqual(RESTORED_SECOND_RESULT_ROWS)
      expect(result?.view.residency.rows).toEqual({
        status: 'resident',
        isActive: false,
        inactiveSince: expect.any(Number),
      })
    })

    it('does not mark a resident active result as restoring while another result is being restored', async () => {
      setupMultiResultTab()

      evictActiveSecondResult()

      const deferred = deferSecondResultWindow()

      const restorePromise = useQueryStore.getState().markResultSurfaceActive(TAB_ID, 1)
      await waitFor(() => {
        expect(ipc.payloads('fetch_result_window')).toEqual([SECOND_RESULT_WINDOW_REQUEST])
      })

      act(() => {
        useQueryStore.getState().setActiveResultIndex(TAB_ID, 0)
      })

      const activeResult = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(activeResult?.view.residency.rows.status).toBe('resident')
      expect(useQueryStore.getState().tabs[TAB_ID]?.tabStatus).toBe('restoring')

      resolveRestoredSecondWindow(deferred)
      await restorePromise
    })

    it('restores the newly active evicted result in a multi-result tab', async () => {
      setupMultiResultTab()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const results = [...tab.results]
          results[1] = resultWith(
            {
              view: {
                residency: {
                  rows: {
                    status: 'evicted',
                    isActive: false,
                    inactiveSince: Date.now(),
                  },
                },
              },
            },
            results[1]
          )
          return {
            tabs: {
              ...state.tabs,
              [TAB_ID]: { ...tab, results },
            },
          }
        })
      })

      ipc.override('touch_results', () => ({ status: 'available' }))
      ipc.override('fetch_result_window', () => ({
        offset: 0,
        rows: RESTORED_SECOND_RESULT_ROWS,
        baseIndices: [0],
        viewRowCount: 1,
        viewVersion: 0,
      }))

      await act(async () => {
        useQueryStore.getState().setActiveResultIndex(TAB_ID, 1)
        await waitFor(() => {
          const result = useQueryStore.getState().tabs[TAB_ID]?.results[1]
          expect(result?.view.residency.rows.status).toBe('resident')
        })
      })

      const tab = useQueryStore.getState().tabs[TAB_ID]
      expect(tab?.activeResultIndex).toBe(1)
      expect(rowsOf(TAB_ID, 1)).toEqual(RESTORED_SECOND_RESULT_ROWS)
      expect(tab?.results[0]?.view.residency.rows.isActive).toBe(false)
      expect(tab?.results[1]?.view.residency.rows.isActive).toBe(true)
    })
  })
})
