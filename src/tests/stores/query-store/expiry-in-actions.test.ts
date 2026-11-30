import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { firstWindowFor } from '../../helpers/query-test-utils'
import { act } from '@testing-library/react'
import { registerQueryStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import {
  FAST_EXECUTION_TIME_MS,
  LOWERED_ROW_LIMIT,
  REEXECUTE_EXECUTION_TIME_MS,
  RETRIED_REEXECUTE_ROWS,
} from './store.fixtures'
import {
  TAB_ID,
  CONN_ID,
  TEST_EDIT_TABLE_INFO,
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

    it('retryExpiredResult uses the statement at cursor for multi-result tabs', async () => {
      setupMultiResultTab()
      let resolveReexecute:
        | ((value: {
            sourceSql: string
            reExecutable: boolean
            columns: { name: string; dataType: string }[]
            firstWindow: { offset: number; rows: unknown[][]; baseIndices: number[] }
            totalRows: number
            executionTimeMs: number
            affectedRows: number
            autoLimitApplied: boolean
            queryId: string
            error: null
          }) => void)
        | null = null

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const results = [...tab.results]
          results[0] = resultWith({ view: { residency: { isExpired: true } } }, results[0])
          return { tabs: { ...state.tabs, [TAB_ID]: { ...tab, results } } }
        })
      })

      ipc.override(
        'reexecute_single_result',
        () =>
          new Promise((resolve) => {
            resolveReexecute = resolve
          })
      )

      await act(async () => {
        const retryPromise = useQueryStore.getState().retryExpiredResult(TAB_ID)
        expect(useQueryStore.getState().tabs[TAB_ID]?.tabStatus).toBe('running')
        resolveReexecute?.({
          sourceSql: 'SELECT * FROM users',
          reExecutable: true,
          columns: [{ name: 'id', dataType: 'INT' }],
          firstWindow: firstWindowFor(RETRIED_REEXECUTE_ROWS),
          totalRows: 1,
          executionTimeMs: REEXECUTE_EXECUTION_TIME_MS,
          affectedRows: 0,

          autoLimitApplied: false,
          queryId: 'q-reexec-1',
          error: null,
        })
        await retryPromise
      })

      expect(ipc.payloads('reexecute_single_result')[0]).toMatchObject({
        sql: 'SELECT * FROM users',
        resultIndex: 0,
      })
      expect(useQueryStore.getState().tabs[TAB_ID]?.results[0]?.view.residency.isExpired).toBe(
        false
      )
    })

    it('sortResults sets isExpired when error contains results_expired', async () => {
      setupMultiResultTab()

      ipc.override('set_result_view', () => {
        throw new Error('results_expired: Results expired.')
      })

      await act(async () => {
        await useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB_ID), { column: 'id', direction: 'asc' })
      })

      const tab = useQueryStore.getState().tabs[TAB_ID]
      expect(tab?.results.every((result) => result.view.residency.isExpired)).toBe(true)
      expect(tab?.results.some((result) => result.view.spec.applying === 'sort')).toBe(false)
    })

    it('changeRowLimit sets all tab results expired when re-execution returns results_expired', async () => {
      setupMultiResultTab()

      ipc.override('reexecute_single_result', () => {
        throw new Error('results_expired: Results expired.')
      })

      await act(async () => {
        await useQueryStore.getState().changeRowLimit(CONN_ID, TAB_ID, LOWERED_ROW_LIMIT)
      })

      expect(
        useQueryStore
          .getState()
          .tabs[TAB_ID]?.results.every((result) => result.view.residency.isExpired)
      ).toBe(true)
    })

    it('saveCurrentRow marks the whole tab expired when cache sync reports results_expired', async () => {
      const editedIdValue = 2
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const result = resultWith(
            {
              view: {
                editTarget: {
                  tableName: 'db.users',
                  boundIndexByName: new Map([['id', 0]]),
                  bindings: new Map([[0, 'id']]),
                  tables: {
                    'db.users': TEST_EDIT_TABLE_INFO,
                  },
                },
                slot: { connectionId: CONN_ID },
                edit: {
                  rowIndex: 0,
                  baseIndex: 0,
                  state: {
                    rowKey: { id: 1 },
                    originalValues: { id: 1 },
                    currentValues: { id: editedIdValue },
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
              [TAB_ID]: { ...tab, results: [result] },
            },
          }
        })
      })

      ipc.override('update_table_row', () => undefined)
      ipc.override('update_result_cell', () => {
        throw new Error('results_expired: Results expired.')
      })

      await act(async () => {
        const saved = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TAB_ID))
        expect(saved).toBe(true)
      })

      expect(
        useQueryStore
          .getState()
          .tabs[TAB_ID]?.results.every((result) => result.view.residency.isExpired)
      ).toBe(true)
    })

    it('successful executeQuery sets isExpired to false', async () => {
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

      ipc.override('execute_query', () => ({
        queryId: 'q-fresh',
        columns: [{ name: 'id', dataType: 'INT' }],
        totalRows: 1,
        executionTimeMs: FAST_EXECUTION_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),

        autoLimitApplied: false,
      }))

      await act(async () => {
        await useQueryStore.getState().executeQuery(CONN_ID, TAB_ID, 'SELECT 1')
      })

      const tab = useQueryStore.getState().tabs[TAB_ID]
      expect(tab?.results[0]?.view.residency.isExpired).toBe(false)
    })
  })
})
