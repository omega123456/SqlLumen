import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useQueryStore } from '../../../stores/query-store'
import { firstWindowFor } from '../../helpers/query-test-utils'
import { act } from '@testing-library/react'
import { registerQueryStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { FAST_EXECUTION_TIME_MS, FIRST_STATEMENT_CURSOR } from './store.fixtures'
import {
  TAB_ID,
  setupTabWithResult,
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

    it('marks results expired when restore finds missing backend cache', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const result = resultWith(
            {
              view: {
                residency: {
                  rows: {
                    status: 'evicted' as const,
                    isActive: false,
                    inactiveSince: Date.now(),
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

      ipc.override('touch_results', () => ({ status: 'missing' }))

      await act(async () => {
        await useQueryStore.getState().markResultSurfaceActive(TAB_ID, 0)
      })

      const result = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(result?.view.residency.isExpired).toBe(true)
      expect(result?.view.residency.rows.status).toBe('evicted')
      expect(ipc.payloads('fetch_result_window')).toEqual([])
    })

    it('resets restoring status back to evicted when restore fetch throws', async () => {
      const evictedInactiveSince = 999
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          return {
            tabs: {
              ...state.tabs,
              [TAB_ID]: {
                ...tab,
                results: [
                  resultWith(
                    {
                      view: {
                        residency: {
                          rows: {
                            status: 'evicted',
                            isActive: false,
                            inactiveSince: evictedInactiveSince,
                          },
                        },
                      },
                    },
                    tab.results[0]
                  ),
                ],
              },
            },
          }
        })
      })

      ipc.override('touch_results', () => ({ status: 'available' }))
      ipc.override('fetch_result_window', () => {
        throw new Error('restore failed')
      })

      await act(async () => {
        await useQueryStore.getState().markResultSurfaceActive(TAB_ID, 0)
      })

      const result = useQueryStore.getState().tabs[TAB_ID]?.results[0]
      expect(result?.view.residency.rows).toEqual({
        status: 'evicted',
        isActive: true,
        inactiveSince: null,
      })
    })

    it('retryExpiredResult uses the shared editor execution plan from selected text', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const results = [...tab.results]
          results[0] = resultWith(
            {
              lastExecutedSql: 'SELECT * FROM users',
              view: { residency: { isExpired: true } },
            },
            results[0]
          )
          return {
            tabs: {
              ...state.tabs,
              [TAB_ID]: {
                ...tab,
                content: 'SELECT * FROM users;\nSELECT * FROM orders WHERE id = 9;',
                selectedText: 'SELECT * FROM orders WHERE id = 9',
                cursorPosition: FIRST_STATEMENT_CURSOR,
                results: results,
              },
            },
          }
        })
      })

      const executeQuerySpy = vi.fn(() => ({
        queryId: 'q-retried',
        columns: [{ name: 'id', dataType: 'INT' }],
        totalRows: 1,
        executionTimeMs: FAST_EXECUTION_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),

        autoLimitApplied: false,
      }))

      ipc.override('execute_query', executeQuerySpy)

      await act(async () => {
        await useQueryStore.getState().retryExpiredResult(TAB_ID)
      })

      const tab = useQueryStore.getState().tabs[TAB_ID]
      expect(executeQuerySpy).toHaveBeenCalledOnce()
      expect(ipc.payloads('execute_query')).toEqual([
        expect.objectContaining({ sql: 'SELECT * FROM orders WHERE id = 9' }),
      ])
      expect(tab?.results[0]?.view.residency.isExpired).toBe(false)
    })

    it('retryExpiredResult keeps isExpired when no valid rerun plan is available', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const results = [...tab.results]
          results[0] = resultWith(
            {
              lastExecutedSql: null,
              view: { residency: { isExpired: true } },
            },
            results[0]
          )
          return {
            tabs: {
              ...state.tabs,
              [TAB_ID]: {
                ...tab,
                content: '   ',
                selectedText: '',
                cursorPosition: null,
                results: results,
              },
            },
          }
        })
      })

      await act(async () => {
        await useQueryStore.getState().retryExpiredResult(TAB_ID)
      })

      expect(ipc.payloads('execute_query')).toEqual([])
      expect(useQueryStore.getState().tabs[TAB_ID]?.results[0]?.view.residency.isExpired).toBe(true)
    })

    it('retryExpiredResult keeps isExpired when rerun fails', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const results = [...tab.results]
          results[0] = resultWith({ view: { residency: { isExpired: true } } }, results[0])
          return { tabs: { ...state.tabs, [TAB_ID]: { ...tab, results } } }
        })
      })

      ipc.override('execute_query', () => {
        throw new Error('connection dropped')
      })

      await act(async () => {
        await useQueryStore.getState().retryExpiredResult(TAB_ID)
      })

      const tab = useQueryStore.getState().tabs[TAB_ID]
      expect(tab?.results.every((item) => item.view.residency.isExpired)).toBe(true)
      expect(tab?.results[0]?.resultStatus).toBe('error')
    })
  })
})
