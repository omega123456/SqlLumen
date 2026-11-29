import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useQueryStore } from '../../../stores/query-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { firstWindowFor, rowsOf, hasNoLoadedRows } from '../../helpers/query-test-utils'
import { act, waitFor } from '@testing-library/react'
import { registerQueryStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { CACHE_TTL_ELAPSED_MS } from './store.fixtures'
import {
  TAB_ID,
  CONN_ID,
  FILTER_EQ_ID_2,
  setupTabWithResult,
  setupMultiResultTab,
  setUpExpiredResultTest,
  cleanUpExpiredResultTest,
} from './result-test-helpers'

registerQueryStoreSetup()

describe('expired results', () => {
  describe('query-store expired result handling', () => {
    beforeEach(() => {
      setUpExpiredResultTest()
    })
    afterEach(() => {
      cleanUpExpiredResultTest()
    })

    it('validateActiveTabResults marks expired when touch_results returns expired', async () => {
      setupTabWithResult()

      ipc.override('touch_results', () => ({ status: 'expired' }))

      act(() => {
        useQueryStore.getState().validateActiveTabResults(TAB_ID)
      })

      await waitFor(() => {
        const tab = useQueryStore.getState().tabs[TAB_ID]
        expect(tab?.results.every((result) => result.view.residency.isExpired)).toBe(true)
      })
    })

    it('evicts inactive result rows after the configured TTL', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.getState().markResultSurfaceInactive(TAB_ID, 0)
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(CACHE_TTL_ELAPSED_MS)
      })

      const result = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      // Only the page cache is dropped; counts and view metadata stay.
      expect(rowsOf(TAB_ID)).toEqual([])
      expect(hasNoLoadedRows(TAB_ID, 0)).toBe(true)
      expect(result?.view.slot.viewRowCount).toBe(1)
      expect(result?.view.residency.rows.status).toBe('evicted')
      expect(result?.view.residency.evictedAt).toBeTypeOf('number')
      expect(result?.view.residency.isExpired).toBe(false)
    })

    it('evicts a filtered result like any other, keeping its view spec', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const result = resultWith(
            {
              view: { spec: { filters: FILTER_EQ_ID_2 } },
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

      act(() => {
        useQueryStore.getState().markResultSurfaceInactive(TAB_ID, 0)
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(CACHE_TTL_ELAPSED_MS)
      })

      const result = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(result?.view.residency.rows.status).toBe('evicted')
      expect(result?.view.spec.filters).toEqual(FILTER_EQ_ID_2)
      expect(hasNoLoadedRows(TAB_ID, 0)).toBe(true)
      expect(result?.view.residency.evictedAt).toBeTypeOf('number')
    })

    it('does not evict rows for results with dirty edits', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const result = resultWith(
            {
              view: {
                edit: {
                  state: {
                    rowKey: { id: 1 },
                    originalValues: { id: 1 },
                    currentValues: { id: 2 },
                    modifiedColumns: new Set(['id']),
                    isNewRow: false,
                    insertEligibleColumns: new Set<string>(),
                  },
                },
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

      act(() => {
        useQueryStore.getState().markResultSurfaceInactive(TAB_ID, 0)
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(CACHE_TTL_ELAPSED_MS)
      })

      const result = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(rowsOf(TAB_ID)).toEqual([[1]])
      expect(result?.view.residency.rows.status).toBe('resident')
    })

    it('validateActiveTabResults leaves tab available when touch_results returns available', async () => {
      setupMultiResultTab()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          return {
            tabs: {
              ...state.tabs,
              [TAB_ID]: {
                ...tab,
                results: tab.results.map((result) =>
                  resultWith(
                    {
                      view: { residency: { isExpired: true } },
                    },
                    result
                  )
                ),
              },
            },
          }
        })
      })

      ipc.override('touch_results', () => ({ status: 'available' }))

      act(() => {
        useQueryStore.getState().validateActiveTabResults(TAB_ID)
      })

      await waitFor(() => {
        expect(
          useQueryStore
            .getState()
            .tabs[TAB_ID]?.results.every((result) => result.view.residency.isExpired)
        ).toBe(true)
      })
    })

    it('keeps a background query completion resident-but-inactive and TTL-eligible', async () => {
      // The query tab belongs to CONN_ID, but a different connection is now the
      // globally visible connection, so the completion must not become active.
      act(() => {
        useWorkspaceStore.setState({ visibleConnectionSessionId: 'conn-other-visible' })
      })

      ipc.override('execute_query', () => ({
        queryId: 'q-bg',
        columns: [{ name: 'id', dataType: 'INT' }],
        totalRows: 1,
        executionTimeMs: 5,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),
        autoLimitApplied: false,
      }))

      await act(async () => {
        await useQueryStore.getState().executeQuery(CONN_ID, TAB_ID, 'SELECT id FROM users')
      })

      const completed = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(completed?.view.residency.rows.status).toBe('resident')
      expect(completed?.view.residency.rows.isActive).toBe(false)
      expect(completed?.view.residency.rows.inactiveSince).toBeTypeOf('number')
      expect(rowsOf(TAB_ID)).toEqual([[1]])

      // The background completion is on the normal inactive TTL lifecycle.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(CACHE_TTL_ELAPSED_MS)
      })

      const evicted = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(rowsOf(TAB_ID)).toEqual([])
      expect(evicted?.view.residency.rows.status).toBe('evicted')
    })
  })
})
