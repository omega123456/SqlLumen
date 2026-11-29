import { describe, it, expect, beforeEach } from 'vitest'
import { ipc, overrideCommandsWithNullDefaults } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import {
  ID_INT_COLUMNS,
  firstWindowFor,
  makeTabState,
  withRows,
  rowsOf,
} from '../../helpers/query-test-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { registerQueryStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { LOWERED_ROW_LIMIT, NEWER_REPLACEMENT_ROWS, REEXECUTED_PAGE_ROWS } from './store.fixtures'
import {
  registerQueryTab,
  QUERY_STORE_MULTI_COMMANDS,
  setUpMultiResultTest,
} from './result-test-helpers'

registerQueryStoreSetup()

describe('multi-result actions', () => {
  beforeEach(() => {
    setUpMultiResultTest()
  })

  // ---------------------------------------------------------------------------
  // Stale re-execution discard: sortResults (sort-clear) on multi-result tabs
  // ---------------------------------------------------------------------------

  describe('useQueryStore — sortResults on a later result of a multi-result tab', () => {
    it('targets the active result index and leaves the other results untouched', async () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT 1; SELECT 2',
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            activeResultIndex: 1,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows([[1]]),
                view: {
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Bob'], ['Alice']]),
                view: {
                  slot: {
                    queryId: 'q2',
                    columns: [{ name: 'name', dataType: 'VARCHAR' }],
                    totalRows: 2,
                  },
                },
              }),
            ],
          }),
        },
      })
      ipc.override('set_result_view', () => ({
        viewVersion: 2,
        viewRowCount: 2,
        totalRows: 2,
        firstWindow: { offset: 0, rows: [['Alice'], ['Bob']], baseIndices: [1, 0] },
      }))

      await useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'name', direction: 'asc' })

      expect(ipc.payloads('set_result_view')[0]).toMatchObject({ resultIndex: 1, queryId: 'q2' })
      expect(rowsOf(TEST_TAB_ID, 1)).toEqual([['Alice'], ['Bob']])
      expect(rowsOf(TEST_TAB_ID, 0)).toEqual([[1]])
      expect(
        useQueryStore.getState().tabs[TEST_TAB_ID].results[0].view.spec.sort?.column ?? null
      ).toBeNull()
    })
  })

  // ---------------------------------------------------------------------------
  // Stale re-execution discard: changeRowLimit on multi-result tabs
  // ---------------------------------------------------------------------------

  describe('useQueryStore — changeRowLimit stale re-execution discard', () => {
    function setupMultiResultForPageSize() {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT 1; SELECT 2',
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows([[1]]),
                lastExecutedSql: 'SELECT 1',
                reExecutable: true,
                view: {
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
                lastExecutedSql: 'SELECT 2',
                reExecutable: true,
                view: {
                  slot: {
                    queryId: 'q2',
                    columns: [{ name: 'name', dataType: 'VARCHAR' }],
                    totalRows: 1,
                  },
                },
              }),
            ],
          }),
        },
      })
    }

    it('discards stale changeRowLimit re-execution when queryId changes during await', async () => {
      setupMultiResultForPageSize()
      const warnSpy = silenceConsole('warn')

      overrideCommandsWithNullDefaults(QUERY_STORE_MULTI_COMMANDS, {
        reexecute_single_result: () => {
          // Simulate a newer query replacing the results while re-exec is in flight
          useQueryStore.setState((prev) => {
            const tab = prev.tabs[TEST_TAB_ID]
            if (!tab) return prev
            const newResults = [...tab.results]
            newResults[0] = resultWith(
              {
                ...withRows(NEWER_REPLACEMENT_ROWS),
                view: { slot: { queryId: 'q1-replaced-newer' } },
              },
              newResults[0]
            )
            return {
              tabs: {
                ...prev.tabs,
                [TEST_TAB_ID]: { ...tab, results: newResults },
              },
            }
          })
          return {
            queryId: 'reexec-page-result',
            sourceSql: 'SELECT 1',
            columns: [{ name: 'id', dataType: 'INT' }],
            totalRows: 1,
            executionTimeMs: 5,
            affectedRows: 0,
            firstWindow: firstWindowFor(REEXECUTED_PAGE_ROWS),

            autoLimitApplied: false,
            error: null,
            reExecutable: true,
          }
        },
      })

      await useQueryStore
        .getState()
        .changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, LOWERED_ROW_LIMIT)

      // The stale result should have been discarded
      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(rowsOf(TEST_TAB_ID, 0)).toEqual(NEWER_REPLACEMENT_ROWS)
      expect(tab.results[0].view.slot.queryId).toBe('q1-replaced-newer')
      expect(warnSpy).not.toHaveBeenCalled()
    })

    it('applies changeRowLimit normally when queryId is unchanged', async () => {
      setupMultiResultForPageSize()

      overrideCommandsWithNullDefaults(QUERY_STORE_MULTI_COMMANDS, {
        reexecute_single_result: () => {
          return {
            queryId: 'new-q1',
            sourceSql: 'SELECT 1',
            columns: [{ name: 'id', dataType: 'INT' }],
            totalRows: 1,
            executionTimeMs: 5,
            affectedRows: 0,
            firstWindow: firstWindowFor(REEXECUTED_PAGE_ROWS),

            autoLimitApplied: false,
            error: null,
            reExecutable: true,
          }
        },
        analyze_query_for_edit: () => [],
      })

      await useQueryStore
        .getState()
        .changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, LOWERED_ROW_LIMIT)

      // The result should have been applied normally
      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(rowsOf(TEST_TAB_ID, 0)).toEqual(REEXECUTED_PAGE_ROWS)
      expect(tab.results[0].view.slot.queryId).toBe('new-q1')
      expect(tab.results[0].rowLimit).toBe(LOWERED_ROW_LIMIT)
    })
  })

  describe('useQueryStore — multi-result connection-aware completion', () => {
    it('activates only the first result when the connection is globally visible', async () => {
      resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
      registerQueryTab(TEST_CONNECTION_ID, 'tab-multi')

      await useQueryStore
        .getState()
        .executeMultiQuery(TEST_CONNECTION_ID, 'tab-multi', [
          'SELECT 1',
          'INSERT INTO t',
          'SELECT name',
        ])

      const results = useQueryStore.getState().tabs['tab-multi'].results
      expect(results[0].view.residency.rows.isActive).toBe(true)
      expect(results[1].view.residency.rows.isActive).toBe(false)
      expect(results[2].view.residency.rows.isActive).toBe(false)
    })

    it('keeps every result inactive when the connection is no longer visible', async () => {
      resetWorkspaceStore({ visibleConnectionSessionId: 'conn-other' })
      registerQueryTab(TEST_CONNECTION_ID, 'tab-multi-bg')

      await useQueryStore
        .getState()
        .executeMultiQuery(TEST_CONNECTION_ID, 'tab-multi-bg', [
          'SELECT 1',
          'INSERT INTO t',
          'SELECT name',
        ])

      const results = useQueryStore.getState().tabs['tab-multi-bg'].results
      expect(results.every((result) => result.view.residency.rows.isActive === false)).toBe(true)
      expect(results[0].view.residency.rows.status).toBe('resident')
      expect(results[0].view.residency.rows.inactiveSince).toBeTypeOf('number')
    })
  })
})
