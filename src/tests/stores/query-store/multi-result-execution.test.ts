import { describe, it, expect, beforeEach, vi } from 'vitest'
import { overrideCommandsWithNullDefaults } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { ID_INT_COLUMNS, makeTabState, withRows, rowsOf } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  overrideNamedCommands,
  registerQueryStoreSetup,
  resultWith,
} from '../../helpers/query-store-fixtures'
import {
  MULTI_QUERY_NAME_ROWS,
  NAMES_RESULT_INDEX,
  MULTI_QUERY_NAME_TOTAL_ROWS,
  MULTI_QUERY_RESULT_SUMMARIES,
  TWO_ID_ROWS,
} from './store.fixtures'
import {
  resultSummary,
  QUERY_STORE_MULTI_COMMANDS,
  multiQueryResult,
  setUpMultiResultTest,
} from './result-test-helpers'

registerQueryStoreSetup()

describe('multi-result actions', () => {
  beforeEach(() => {
    setUpMultiResultTest()
  })

  describe('useQueryStore — executeMultiQuery', () => {
    it('populates one result per statement with its own columns, rows and affected rows', async () => {
      useQueryStore
        .getState()
        .setContent(TEST_TAB_ID, 'SELECT 1; INSERT INTO t; SELECT name FROM users')

      await useQueryStore
        .getState()
        .executeMultiQuery(TEST_CONNECTION_ID, TEST_TAB_ID, [
          'SELECT 1',
          'INSERT INTO t VALUES (1)',
          'SELECT name FROM users',
        ])

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.tabStatus).toBe('success')
      expect(tab.results.map(resultSummary)).toEqual(MULTI_QUERY_RESULT_SUMMARIES)
      expect(tab.activeResultIndex).toBe(0)

      const [selectResult, dmlResult, namesResult] = tab.results
      expect(selectResult.resultStatus).toBe('success')
      expect(selectResult.view.slot.columns).toEqual([{ name: 'id', dataType: 'INT' }])
      expect(rowsOf(TEST_TAB_ID, 0)).toEqual([[1]])
      expect(selectResult.view.slot.queryId).toBe('mq1')
      expect(selectResult.lastExecutedSql).toBe('SELECT 1')
      expect(selectResult.reExecutable).toBe(true)

      expect(dmlResult.resultStatus).toBe('success')
      expect(dmlResult.view.slot.columns).toEqual([])
      expect(rowsOf(TEST_TAB_ID, 1)).toEqual([])
      expect(dmlResult.affectedRows).toBe(1)

      expect(namesResult.resultStatus).toBe('success')
      expect(namesResult.view.slot.columns).toEqual([{ name: 'name', dataType: 'VARCHAR' }])
      expect(rowsOf(TEST_TAB_ID, NAMES_RESULT_INDEX)).toEqual(MULTI_QUERY_NAME_ROWS)
      expect(namesResult.view.slot.totalRows).toBe(MULTI_QUERY_NAME_TOTAL_ROWS)
    })

    it('sets tab status to error on IPC failure', async () => {
      overrideCommandsWithNullDefaults(QUERY_STORE_MULTI_COMMANDS, {
        execute_multi_query: () => {
          throw new Error('Connection lost')
        },
      })

      useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1; SELECT 2')

      await useQueryStore
        .getState()
        .executeMultiQuery(TEST_CONNECTION_ID, TEST_TAB_ID, ['SELECT 1', 'SELECT 2'])

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.tabStatus).toBe('error')
      expect(tab.results).toEqual([
        expect.objectContaining({ resultStatus: 'error', errorMessage: 'Connection lost' }),
      ])
    })

    it('does not execute when tab is already running', async () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
      // Set status to running manually
      useQueryStore.setState((prev) => ({
        tabs: {
          ...prev.tabs,
          [TEST_TAB_ID]: { ...prev.tabs[TEST_TAB_ID], tabStatus: 'running' },
        },
      }))

      const spy = vi.fn()
      overrideNamedCommands(QUERY_STORE_MULTI_COMMANDS, () => {
        spy()
        return multiQueryResult
      })

      await useQueryStore
        .getState()
        .executeMultiQuery(TEST_CONNECTION_ID, TEST_TAB_ID, ['SELECT 1'])

      expect(spy).not.toHaveBeenCalled()
    })
  })

  describe('useQueryStore — executeCallQuery', () => {
    it('populates results from CALL statement', async () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, 'CALL my_proc()')

      await useQueryStore
        .getState()
        .executeCallQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'CALL my_proc()')

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.tabStatus).toBe('success')
      expect(tab.results.map(resultSummary)).toEqual(MULTI_QUERY_RESULT_SUMMARIES)
      expect(tab.activeResultIndex).toBe(0)
    })

    it('sets error on IPC failure', async () => {
      overrideCommandsWithNullDefaults(QUERY_STORE_MULTI_COMMANDS, {
        execute_call_query: () => {
          throw new Error('Proc not found')
        },
      })

      useQueryStore.getState().setContent(TEST_TAB_ID, 'CALL my_proc()')

      await useQueryStore
        .getState()
        .executeCallQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'CALL my_proc()')

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.tabStatus).toBe('error')
      expect(tab.results[0].errorMessage).toBe('Proc not found')
    })
  })

  describe('useQueryStore — per-result isolation', () => {
    it('selecting a row and switching view mode only affect the active result', () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows(TWO_ID_ROWS),
                view: {
                  mode: 'grid',
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 2 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
                view: {
                  mode: 'grid',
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

      useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 1)
      useQueryStore.getState().setViewMode(activeQuerySurfaceRef(TEST_TAB_ID), 'form')

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.results[0].view.selection.rowIndex).toBe(1)
      expect(tab.results[0].view.mode).toBe('form')
      expect(tab.results[1].view.selection.rowIndex).toBeNull()
      expect(tab.results[1].view.mode).toBe('grid')
    })
  })

  describe('useQueryStore — isCallSql', () => {
    it('detects CALL statements', async () => {
      const { isCallSql } = await import('../../../stores/query-store')
      expect(isCallSql('CALL my_proc()')).toBe(true)
      expect(isCallSql('  CALL my_proc()')).toBe(true)
      expect(isCallSql('-- comment\nCALL my_proc()')).toBe(true)
      expect(isCallSql('SELECT 1')).toBe(false)
      expect(isCallSql('INSERT INTO t VALUES (1)')).toBe(false)
    })
  })

  describe('useQueryStore — hasAnyUnsavedEdits', () => {
    it('returns false when no results have edits', async () => {
      const { hasAnyUnsavedEdits } = await import('../../../stores/query-store')
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({ resultStatus: 'success' }),
              resultWith({ resultStatus: 'success' }),
            ],
          }),
        },
      })

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(hasAnyUnsavedEdits(tab)).toBe(false)
    })

    it('returns true when any result has modified columns', async () => {
      const { hasAnyUnsavedEdits } = await import('../../../stores/query-store')
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({ resultStatus: 'success' }),
              resultWith({
                resultStatus: 'success',
                view: {
                  edit: {
                    state: {
                      rowKey: { id: 1 },
                      originalValues: { name: 'Alice' },
                      currentValues: { name: 'Bob' },
                      modifiedColumns: new Set(['name']),
                      isNewRow: false,
                    },
                  },
                },
              }),
            ],
          }),
        },
      })

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(hasAnyUnsavedEdits(tab)).toBe(true)
    })

    it('returns false for undefined tab', async () => {
      const { hasAnyUnsavedEdits } = await import('../../../stores/query-store')
      expect(hasAnyUnsavedEdits(undefined)).toBe(false)
    })
  })
})
