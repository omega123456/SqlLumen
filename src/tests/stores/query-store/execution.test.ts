import { describe, it, expect, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useQueryStore } from '../../../stores/query-store'
import { ID_INT_COLUMNS, flat, firstWindowFor } from '../../helpers/query-test-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  BOOLEAN_ALIAS_COLUMNS,
  overrideCommands,
  patchResult,
  registerQueryStoreSetup,
} from '../../helpers/query-store-fixtures'
import {
  DEFAULT_QUERY_ROWS,
  DEFAULT_QUERY_TOTAL_ROWS,
  FAST_EXECUTION_TIME_MS,
  FRESH_EXECUTION_TIME_MS,
} from './store.fixtures'

registerQueryStoreSetup()

describe('useQueryStore — executeQuery', () => {
  it('sets running status then success', async () => {
    useQueryStore
      .getState()
      .setActiveBottomPanelItem(TEST_TAB_ID, { type: 'table-data', tabId: 'table-tab-1' })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT 1')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('success')
    expect(state.activeBottomPanelItem).toEqual({ type: 'result' })
    const result = flat(TEST_TAB_ID)
    expect(result.view.slot.queryId).toBe('q-mock')
    expect(result.view.slot.totalRows).toBe(DEFAULT_QUERY_TOTAL_ROWS)
    expect(result.view.slot.columns).toEqual(ID_INT_COLUMNS)
    expect(result.rows).toEqual(DEFAULT_QUERY_ROWS)
    expect(result.lastExecutedSql).toBe('SELECT 1')
  })

  it('sets error status on failure', async () => {
    ipc.override('execute_query', () => {
      throw new Error('Query failed: table not found')
    })
    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-error', 'SELECT * FROM bad_table')
    const state = useQueryStore.getState().getTabState('tab-error')
    expect(state.tabStatus).toBe('error')
    expect(flat('tab-error').errorMessage).toContain('table not found')
  })

  it('resets sortColumn, sortDirection, and selectedRowIndex on new query', async () => {
    const previousSelectedRowIndex = 5
    useQueryStore.getState().setContent('tab-reset', 'SELECT 1')
    patchResult('tab-reset', {
      view: {
        selection: { rowIndex: previousSelectedRowIndex },
        spec: { sort: { column: 'id', direction: 'asc' as const } },
      },
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-reset', 'SELECT 1')
    const result = flat('tab-reset')
    expect(result.view.spec.sort).toBeNull()
    expect(result.view.selection.rowIndex).toBeNull()
  })

  it('normalizes tinyint boolean aliases to integer rows on executeQuery', async () => {
    overrideCommands({
      execute_query: () => ({
        queryId: 'q-bool',
        columns: BOOLEAN_ALIAS_COLUMNS,
        totalRows: 1,
        executionTimeMs: FRESH_EXECUTION_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor([[true, false, 'flagged']]),
        autoLimitApplied: false,
      }),
      evict_results: () => null,
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-bool', 'SELECT is_active FROM flags')

    expect(flat('tab-bool').rows).toEqual([[1, 0, 'flagged']])
  })

  it('normalizes tinyint single-byte control strings to integer rows on executeQuery', async () => {
    overrideCommands({
      execute_query: () => ({
        queryId: 'q-tinyint-bytes',
        columns: BOOLEAN_ALIAS_COLUMNS,
        totalRows: 1,
        executionTimeMs: FRESH_EXECUTION_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor([['\u0001', '\u0000', 'flagged']]),
        autoLimitApplied: false,
      }),
      evict_results: () => null,
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-tinyint-bytes', 'SELECT flags')

    expect(flat('tab-tinyint-bytes').rows).toEqual([[1, 0, 'flagged']])
  })

  it('treats missing or non-array analyze_query_for_edit result as no edit tables', async () => {
    const errSpy = silenceConsole('error')
    overrideCommands({
      execute_query: () => ({
        queryId: 'q-analyze-null',
        columns: ID_INT_COLUMNS,
        totalRows: 1,
        executionTimeMs: 1,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),
        autoLimitApplied: false,
      }),
      analyze_query_for_edit: () => null,
      evict_results: () => null,
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-null-analyze', 'SELECT id FROM t')

    await vi.waitFor(() => {
      expect(flat('tab-null-analyze').isAnalyzingQuery).toBe(false)
    })

    expect(flat('tab-null-analyze').view.editTarget.tables).toEqual({})
    const analyzeErrors = errSpy.mock.calls.filter(
      (call) => typeof call[0] === 'string' && call[0].includes('analyze_query_for_edit')
    )
    expect(analyzeErrors).toEqual([])
  })

  it('returns early without executing when tab is already running', async () => {
    let executeCallCount = 0
    overrideCommands({
      execute_query: () => {
        executeCallCount++
        return {
          queryId: 'q-mock',
          columns: [{ name: 'id', dataType: 'INT' }],
          totalRows: 1,
          executionTimeMs: FRESH_EXECUTION_TIME_MS,
          affectedRows: 0,
          firstWindow: firstWindowFor([[1]]),
          autoLimitApplied: false,
        }
      },
      evict_results: () => null,
    })

    useQueryStore.getState().setContent('tab-guard', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-guard': {
          ...prev.tabs['tab-guard'],
          tabStatus: 'running' as const,
          executionStartedAt: Date.now(),
        },
      },
    }))

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-guard', 'SELECT 1')

    expect(executeCallCount).toBe(0)
    expect(useQueryStore.getState().getTabState('tab-guard').tabStatus).toBe('running')
  })

  it('shows every returned row when an explicit LIMIT leaves autoLimitApplied false', async () => {
    const returnedRowCount = 100
    const allRows = Array.from({ length: returnedRowCount }, (_, index) => [index + 1])
    overrideCommands({
      execute_query: () => ({
        queryId: 'q-limit-bug',
        columns: [{ name: 'id', dataType: 'INT' }],
        totalRows: returnedRowCount,
        executionTimeMs: FRESH_EXECUTION_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor(allRows),
        autoLimitApplied: false,
      }),
      evict_results: () => null,
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM users LIMIT 100')

    expect(flat(TEST_TAB_ID).rows).toEqual(allRows)
  })
})

describe('useQueryStore — multi-result execution', () => {
  it('switches back to result after executeMultiQuery completes', async () => {
    overrideCommands({
      execute_multi_query: () => ({
        results: [
          {
            columns: [{ name: 'id', dataType: 'INT' }],
            firstWindow: firstWindowFor([[1]]),
            totalRows: 1,
            executionTimeMs: FAST_EXECUTION_TIME_MS,
            affectedRows: 0,
            queryId: 'multi-1',
            autoLimitApplied: false,
            error: null,
            sourceSql: 'SELECT 1',
            reExecutable: true,
          },
          {
            columns: [{ name: 'name', dataType: 'VARCHAR' }],
            firstWindow: firstWindowFor([['alice']]),
            totalRows: 1,
            executionTimeMs: FAST_EXECUTION_TIME_MS,
            affectedRows: 0,
            queryId: 'multi-2',
            autoLimitApplied: false,
            error: null,
            sourceSql: 'SELECT 2',
            reExecutable: true,
          },
        ],
      }),
      evict_results: () => null,
    })

    useQueryStore.getState().setContent('tab-multi', 'SELECT 1; SELECT 2;')
    useQueryStore
      .getState()
      .setActiveBottomPanelItem('tab-multi', { type: 'table-data', tabId: 'table-tab-1' })

    await useQueryStore
      .getState()
      .executeMultiQuery(TEST_CONNECTION_ID, 'tab-multi', ['SELECT 1', 'SELECT 2'])

    const state = useQueryStore.getState().getTabState('tab-multi')
    expect(state.tabStatus).toBe('success')
    expect(state.activeBottomPanelItem).toEqual({ type: 'result' })
    expect(state.results.map((result) => result.view.slot.queryId)).toEqual(['multi-1', 'multi-2'])
  })
})
