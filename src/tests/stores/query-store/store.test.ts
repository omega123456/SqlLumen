import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc, expectToast, overrideIpcCommands, overrideNamedIpcCommands } from '../../ipc-mock'
import {
  useQueryStore,
  DEFAULT_RESULT_STATE,
  RESULT_EXPORT_POLL_MS,
  activeQuerySurfaceRef,
  type ResultPatch,
  type SingleResultState,
} from '../../../stores/query-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import {
  ID_INT_COLUMNS,
  baseIndicesOf,
  flat,
  firstWindowFor,
  makeTabState,
  withRows,
  rowsOf,
  hasNoLoadedRows,
} from '../../helpers/query-test-utils'
import { seedResidentTableTab } from '../../helpers/table-data-test-utils'
import {
  makeEditTable,
  makePrimaryKey,
  makeTableColumnMeta,
} from '../../helpers/column-meta-fixtures'
import { silenceConsole } from '../../helpers/console-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { act, waitFor } from '@testing-library/react'
import { useSettingsStore } from '../../../stores/settings-store'
import type { FilterCondition } from '../../../types/schema'
import {
  BOOLEAN_ALIAS_COLUMNS,
  QUERY_STORE_COMMANDS,
  overrideCommands,
  overrideNamedCommands,
  patchResult,
  registerQueryStoreSetup,
  resultWith,
} from '../../helpers/query-store-fixtures'
import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import {
  ASCENDING_SORT_BASE_INDICES,
  ASCENDING_SORT_WINDOW,
  BASE_ORDER_WINDOW,
  CACHE_TTL_ELAPSED_MS,
  CANCELLED_ROWS_WRITTEN,
  DEFAULT_QUERY_ROWS,
  DEFAULT_QUERY_TOTAL_ROWS,
  EXCEL_SHEET_LIMIT_ROWS_WRITTEN,
  EXPORT_BYTES_PER_ROW,
  EXPORT_COMPLETED_ROWS_WRITTEN,
  EXPORT_POLL_ROWS_WRITTEN,
  FAILED_ROWS_WRITTEN,
  FRESH_EXECUTION_TIME_MS,
  FRESH_TOTAL_TIME_MS,
  INACTIVE_TAB_ROWS_WRITTEN,
  LOWERED_ROW_LIMIT,
  MEDIUM_ROW_LIMIT,
  MULTI_QUERY_NAME_ROWS,
  NAMES_RESULT_INDEX,
  MULTI_QUERY_NAME_TOTAL_ROWS,
  MULTI_QUERY_RESULT,
  MULTI_QUERY_RESULT_SUMMARIES,
  NEGATIVE_RESULT_INDEX,
  NEWER_REPLACEMENT_ROWS,
  OUT_OF_RANGE_RESULT_INDEX,
  POLLS_AFTER_COMPLETION,
  POLLS_WHILE_RUNNING,
  RAISED_ROW_LIMIT,
  REEXECUTED_PAGE_ROWS,
  REEXECUTED_TOTAL_ROWS,
  RERUN_ROWS_WRITTEN,
  RESTORED_SECOND_RESULT_ROWS,
  RETRIED_REEXECUTE_ROWS,
  ROW_LIMIT_TOTAL_TIME_MS,
  SECOND_RESULT_ROWS,
  SMALL_ROW_LIMIT,
  SORTABLE_CHECKED_RANGES,
  SORT_PRESERVED_TOTAL_TIME_MS,
  TWO_ID_ROWS,
  UNSORTED_ID_ROWS,
} from './store.fixtures'

registerQueryStoreSetup()

function resultSummary(result: SingleResultState) {
  return { queryId: result.view.slot.queryId, resultStatus: result.resultStatus }
}

function registerQueryTab(connectionId: string, tabId: string): void {
  useWorkspaceStore.setState({
    tabsByConnection: {
      [connectionId]: [
        { id: tabId, type: 'query-editor', label: 'Query', connectionId: connectionId },
      ],
    },
    activeTabByConnection: { [connectionId]: tabId },
  })
}

describe('useQueryStore — getTabState', () => {
  it('returns the default tab state and flat view for an unknown tab', () => {
    const state = useQueryStore.getState().getTabState('unknown')
    expect(state.tabStatus).toBe('idle')
    expect(state.content).toBe('')
    expect(state.activeBottomPanelItem).toEqual({ type: 'result' })
    expect(state.executionStartedAt).toBeNull()
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)

    const unknownTab = flat('unknown')
    expect(unknownTab.view.slot.columns).toEqual([])
    expect(unknownTab.view.mode).toBe('grid')
    expect(unknownTab.view.spec.sort).toBeNull()
    expect(unknownTab.view.selection.rowIndex).toBeNull()
    expect(unknownTab.view.prompts.isExportOpen).toBe(false)
    expect(unknownTab.lastExecutedSql).toBeNull()
  })
})

describe('useQueryStore — activeBottomPanelItem', () => {
  function setupBottomPanelQueryTab(options: {
    visible: boolean
    activeBottomPanelItem?: { type: 'table-data'; tabId: string } | { type: 'result' }
  }): void {
    useQueryStore.setState({
      tabs: {
        'tab-bottom-panel': makeTabState({
          content: 'SELECT 1',
          connectionId: TEST_CONNECTION_ID,
          activeBottomPanelItem: options.activeBottomPanelItem ?? { type: 'result' },
        }),
      },
    })
    if (options.visible) {
      resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
      registerQueryTab(TEST_CONNECTION_ID, 'tab-bottom-panel')
      return
    }
    resetWorkspaceStore()
    useWorkspaceStore.setState({
      tabsByConnection: {
        [TEST_CONNECTION_ID]: [
          {
            id: 'tab-bottom-panel',
            type: 'query-editor',
            label: 'Query 1',
            connectionId: TEST_CONNECTION_ID,
          },
          {
            id: 'tab-visible',
            type: 'query-editor',
            label: 'Query 2',
            connectionId: TEST_CONNECTION_ID,
          },
        ],
      },
      activeTabByConnection: { [TEST_CONNECTION_ID]: 'tab-visible' },
    })
  }

  it('sets the active bottom panel item for a tab', () => {
    setupBottomPanelQueryTab({ visible: true })
    seedResidentTableTab('table-tab-1', { isActive: false, inactiveSince: 123 })

    useQueryStore
      .getState()
      .setActiveBottomPanelItem('tab-bottom-panel', { type: 'table-data', tabId: 'table-tab-1' })

    expect(useQueryStore.getState().getTabState('tab-bottom-panel').activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: 'table-tab-1',
    })
    expect(useTableDataStore.getState().tabs['table-tab-1']?.view.residency.rows).toEqual({
      status: 'resident',
      isActive: true,
      inactiveSince: null,
    })
  })

  it('does not touch a bottom-panel table-data item when the query tab is hidden', () => {
    setupBottomPanelQueryTab({ visible: false })

    useQueryStore
      .getState()
      .setActiveBottomPanelItem('tab-bottom-panel', { type: 'table-data', tabId: 'table-tab-1' })

    expect(useQueryStore.getState().getTabState('tab-bottom-panel').activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: 'table-tab-1',
    })
    expect(useTableDataStore.getState().tabs['table-tab-1']).toBeUndefined()
  })

  it('does not activate a hidden bottom-panel table-data item', () => {
    setupBottomPanelQueryTab({ visible: false })
    seedResidentTableTab('table-tab-1', { isActive: false, inactiveSince: 123 })

    useQueryStore
      .getState()
      .setActiveBottomPanelItem('tab-bottom-panel', { type: 'table-data', tabId: 'table-tab-1' })

    expect(useTableDataStore.getState().tabs['table-tab-1']?.view.residency.rows).toEqual({
      status: 'resident',
      isActive: false,
      inactiveSince: 123,
    })
  })

  it('marks the previous visible table-data item inactive when switching back to results', () => {
    setupBottomPanelQueryTab({
      visible: true,
      activeBottomPanelItem: { type: 'table-data', tabId: 'table-tab-1' },
    })
    seedResidentTableTab('table-tab-1', {
      isActive: true,
      inactiveSince: null,
      viewRowCount: 1,
    })

    useQueryStore.getState().setActiveBottomPanelItem('tab-bottom-panel', { type: 'result' })

    expect(useTableDataStore.getState().tabs['table-tab-1']?.view.residency.rows).toEqual({
      status: 'resident',
      isActive: false,
      inactiveSince: expect.any(Number),
    })
  })
})

describe('useQueryStore — setContent', () => {
  it('updates content for tab', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.content).toBe('SELECT 1')
  })
})

describe('useQueryStore — setFilePath', () => {
  it('updates filePath for tab', () => {
    useQueryStore.getState().setFilePath(TEST_TAB_ID, '/path/to/file.sql')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.filePath).toBe('/path/to/file.sql')
  })
})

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
    // Set up tab with existing sort/selection state
    useQueryStore.getState().setContent('tab-reset', 'SELECT 1')
    patchResult('tab-reset', {
      view: {
        selection: { rowIndex: 5 },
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
        executionTimeMs: 10,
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
        executionTimeMs: 10,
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
          executionTimeMs: 10,
          affectedRows: 0,
          firstWindow: firstWindowFor([[1]]),

          autoLimitApplied: false,
        }
      },
      evict_results: () => null,
    })

    // Set up a tab already in running state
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

    // Should not have called the IPC
    expect(executeCallCount).toBe(0)
    // Status should still be running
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
        executionTimeMs: 10,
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
            executionTimeMs: 5,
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
            executionTimeMs: 5,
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

// fetchPage tests removed — fetchPage action was removed in Phase 1

describe('useQueryStore — cleanupTab', () => {
  it('removes tab state', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, TEST_TAB_ID)
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
  })
})

describe('useQueryStore — cleanupConnection', () => {
  it('removes all specified tab states', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    useQueryStore.getState().setContent('tab-2', 'SELECT 2')
    useQueryStore.getState().cleanupConnection(TEST_CONNECTION_ID, [TEST_TAB_ID, 'tab-2'])
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
    expect(useQueryStore.getState().tabs['tab-2']).toBeUndefined()
  })
})

describe('useQueryStore — setCursorPosition', () => {
  it('sets cursor position for a tab', () => {
    useQueryStore.getState().setCursorPosition(TEST_TAB_ID, { lineNumber: 5, column: 10 })
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.cursorPosition).toEqual({ lineNumber: 5, column: 10 })
  })

  it('updates cursor position for an existing tab', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    useQueryStore.getState().setCursorPosition(TEST_TAB_ID, { lineNumber: 1, column: 1 })
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.cursorPosition).toEqual({
      lineNumber: 1,
      column: 1,
    })

    useQueryStore.getState().setCursorPosition(TEST_TAB_ID, { lineNumber: 3, column: 5 })
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.cursorPosition).toEqual({
      lineNumber: 3,
      column: 5,
    })
  })
})

describe('useQueryStore — stale query guard', () => {
  it('skips state update if tab was cleaned up during executeQuery', async () => {
    // Use a controlled promise so we can cleanup the tab mid-flight
    let resolveQuery: ((value: unknown) => void) | null = null
    overrideCommands({
      execute_query: () =>
        new Promise((resolve) => {
          resolveQuery = resolve
        }),
      evict_results: () => null,
    })

    useQueryStore.getState().setContent('tab-stale', 'SELECT 1')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-stale', 'SELECT 1')

    // Tab is in running state
    expect(useQueryStore.getState().tabs['tab-stale']?.tabStatus).toBe('running')

    // Simulate tab close
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale')
    expect(useQueryStore.getState().tabs['tab-stale']).toBeUndefined()

    // Resolve the query
    resolveQuery!({
      queryId: 'q-mock',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: 1,
      executionTimeMs: 10,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),

      autoLimitApplied: false,
    })
    await promise

    // Tab state should still be undefined (guard prevented the write)
    expect(useQueryStore.getState().tabs['tab-stale']).toBeUndefined()
  })

  it('skips state update on error if tab was cleaned up during executeQuery', async () => {
    let rejectQuery: ((reason: unknown) => void) | null = null
    overrideCommands({
      execute_query: () =>
        new Promise((_resolve, reject) => {
          rejectQuery = reject
        }),
      evict_results: () => null,
    })

    useQueryStore.getState().setContent('tab-stale2', 'SELECT bad')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-stale2', 'SELECT bad')

    // Simulate tab close
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale2')

    // Reject the query
    rejectQuery!(new Error('Query failed'))
    await promise

    // Tab state should still be undefined
    expect(useQueryStore.getState().tabs['tab-stale2']).toBeUndefined()
  })
})

describe('useQueryStore — export dialog', () => {
  it('opens and closes the export dialog', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    patchResult(TEST_TAB_ID, {})

    useQueryStore.getState().openExportDialog(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(flat(TEST_TAB_ID).view.prompts.isExportOpen).toBe(true)

    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(flat(TEST_TAB_ID).view.prompts.isExportOpen).toBe(false)
  })
})

describe('useQueryStore — sortResults', () => {
  function seedSortable(tabId: string) {
    useQueryStore.getState().setContent(tabId, 'SELECT id FROM t')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        [tabId]: {
          ...prev.tabs[tabId],
          connectionId: TEST_CONNECTION_ID,
          tabStatus: 'success',
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: {
                  columns: [{ name: 'id', dataType: 'INT' }],
                  queryId: 'q-sort',
                  totalRows: 3,
                  viewVersion: 1,
                },
                checked: { ranges: SORTABLE_CHECKED_RANGES, viewVersion: 1 },
              },
              latestKnownViewVersion: 1,
              lastExecutedSql: 'SELECT id FROM t',
              ...withRows(UNSORTED_ID_ROWS),
            }),
          ],
        },
      },
    }))
  }

  it('sorts through set_result_view and paints the sorted first window', async () => {
    seedSortable(TEST_TAB_ID)
    ipc.override('set_result_view', () => ({
      viewVersion: 2,
      viewRowCount: 3,
      totalRows: 3,
      firstWindow: ASCENDING_SORT_WINDOW,
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'asc' })

    expect(ipc.payloads('set_result_view')[0]).toMatchObject({
      queryId: 'q-sort',
      baseViewVersion: 1,
      viewSpec: { sort: { column: 'id', direction: 'asc' }, filters: [] },
    })
    const result = flat(TEST_TAB_ID)
    expect(result.view.spec.sort).toEqual({ column: 'id', direction: 'asc' })
    expect(result.rows).toEqual(DEFAULT_QUERY_ROWS)
    expect(baseIndicesOf(TEST_TAB_ID)).toEqual(ASCENDING_SORT_BASE_INDICES)
    // Checked ranges belong to the old view and are cleared.
    expect(result.view.checked.ranges).toEqual([])
    expect(ipc.calls('sort_results')).toEqual([])
  })

  it('clearing the sort restores base order in Rust with no execute command', async () => {
    seedSortable(TEST_TAB_ID)
    ipc.override('set_result_view', () => ({
      viewVersion: 3,
      viewRowCount: 3,
      totalRows: 3,
      firstWindow: BASE_ORDER_WINDOW,
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: null })

    expect(ipc.payloads('set_result_view')[0]).toMatchObject({
      viewSpec: { sort: null, filters: [] },
    })
    expect(ipc.payloads('execute_query')).toEqual([])
    expect(ipc.payloads('reexecute_single_result')).toEqual([])
    const result = flat(TEST_TAB_ID)
    expect(result.view.spec.sort).toBeNull()
    expect(result.rows).toEqual(UNSORTED_ID_ROWS)
  })

  it('normalizes tinyint boolean aliases in the sorted window', async () => {
    useQueryStore.getState().setContent('tab-bool', 'SELECT * FROM flags')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-bool': {
          ...prev.tabs['tab-bool'],
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: {
                  columns: BOOLEAN_ALIAS_COLUMNS,
                  queryId: 'q-bool',
                  totalRows: 1,
                  viewVersion: 1,
                },
              },
              ...withRows([[1, 0, 'x']]),
            }),
          ],
        },
      },
    }))
    ipc.override('set_result_view', () => ({
      viewVersion: 2,
      viewRowCount: 1,
      totalRows: 1,
      firstWindow: { offset: 0, rows: [[true, false, 'x']], baseIndices: [0] },
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef('tab-bool'), { column: 'label', direction: 'desc' })

    expect(flat('tab-bool').rows).toEqual([[1, 0, 'x']])
  })

  it('ignores a sort request for an unknown tab', async () => {
    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef('missing'), { column: 'id', direction: 'asc' })
    expect(ipc.payloads('set_result_view')).toEqual([])
  })

  it('skips the state update if the tab was cleaned up during the sort', async () => {
    seedSortable(TEST_TAB_ID)
    let release: (() => void) | undefined
    ipc.override(
      'set_result_view',
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              viewVersion: 2,
              viewRowCount: 3,
              totalRows: 3,
              firstWindow: ASCENDING_SORT_WINDOW,
            })
        })
    )
    const sortPromise = useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'asc' })
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, TEST_TAB_ID)
    release?.()
    await sortPromise
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
  })

  function setupSortableTab(overrides: ResultPatch = {}) {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          content: 'CALL proc()',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith(
              overrides,
              resultWith({
                view: {
                  slot: {
                    queryId: 'q1',
                    columns: ID_INT_COLUMNS,
                    totalRows: 3,
                  },
                  spec: { sort: { column: 'id', direction: 'asc' as const } },
                },
                resultStatus: 'success',
                ...withRows(UNSORTED_ID_ROWS),
                lastExecutedSql: 'SELECT id FROM t',
              })
            ),
          ],
        }),
      },
    })
  }

  it('clears the sort of a non-re-executable (CALL) result in Rust without a re-run', async () => {
    setupSortableTab({ reExecutable: false })
    ipc.override('set_result_view', () => ({
      viewVersion: 2,
      viewRowCount: 3,
      totalRows: 3,
      firstWindow: BASE_ORDER_WINDOW,
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: null })

    const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tab.results[0].view.spec.sort).toBeNull()
    expect(rowsOf(TEST_TAB_ID, 0)).toEqual(UNSORTED_ID_ROWS)
    expect(ipc.payloads('reexecute_single_result')).toEqual([])
    expect(ipc.payloads('execute_call_query')).toEqual([])
  })

  it('handles a sort IPC error by keeping the previous view and showing the band', async () => {
    setupSortableTab({ reExecutable: true })
    ipc.override('set_result_view', () => {
      throw new Error('Sort failed')
    })

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'desc' })

    const result = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
    expect(result.view.spec.sort?.direction).toBe('asc')
    expect(result.view.spec.error).toBe('Sort failed')
  })
})

describe('useQueryStore — changeRowLimit', () => {
  it('re-executes query with new page size', async () => {
    const executeFn = vi.fn(() => ({
      queryId: 'q-new',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: REEXECUTED_TOTAL_ROWS,
      executionTimeMs: 5,
      affectedRows: 0,
      firstWindow: firstWindowFor(TWO_ID_ROWS),
      autoLimitApplied: false,
    }))

    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') return executeFn()
      if (cmd === 'evict_results') return null
      return null
    })

    // Set up tab with lastExecutedSql
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT id FROM t')
    patchResult(TEST_TAB_ID, {
      lastExecutedSql: 'SELECT id FROM t',
      resultStatus: 'success' as const,
      view: { slot: { queryId: 'q-old' }, selection: { rowIndex: 3 } },
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        [TEST_TAB_ID]: {
          ...prev.tabs[TEST_TAB_ID],
          tabStatus: 'success' as const,
        },
      },
    }))

    await useQueryStore.getState().changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, RAISED_ROW_LIMIT)
    const result = flat(TEST_TAB_ID)
    expect(result.resultStatus).toBe('success')
    expect(result.rowLimit).toBe(RAISED_ROW_LIMIT)
    expect(result.view.slot.queryId).toBe('q-new')
    expect(result.view.slot.totalRows).toBe(REEXECUTED_TOTAL_ROWS)
    expect(result.rows).toEqual(TWO_ID_ROWS)

    expect(result.view.spec.sort).toBeNull()
    expect(result.view.selection.rowIndex).toBeNull()
  })

  it('normalizes tinyint boolean aliases when changeRowLimit re-executes the query', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') {
        return {
          queryId: 'q-new-bool',
          columns: BOOLEAN_ALIAS_COLUMNS,
          totalRows: 1,
          executionTimeMs: 5,
          affectedRows: 0,
          firstWindow: firstWindowFor([[false, true, 'resized']]),

          autoLimitApplied: false,
        }
      }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-bool-size', 'SELECT is_active FROM t')
    patchResult('tab-bool-size', {
      lastExecutedSql: 'SELECT is_active FROM t',
      resultStatus: 'success' as const,
      view: { slot: { queryId: 'q-old' } },
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-bool-size': {
          ...prev.tabs['tab-bool-size'],
          tabStatus: 'success' as const,
        },
      },
    }))

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-bool-size', MEDIUM_ROW_LIMIT)

    const result = flat('tab-bool-size')
    expect(result.rows).toEqual([[0, 1, 'resized']])
    expect(result.rowLimit).toBe(MEDIUM_ROW_LIMIT)
  })

  it('does nothing when no lastExecutedSql', async () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, '')
    await useQueryStore.getState().changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, RAISED_ROW_LIMIT)
    // Should not throw; status should remain unchanged
    expect(useQueryStore.getState().getTabState(TEST_TAB_ID).tabStatus).toBe('idle')
  })

  it('sets error status on IPC failure', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') throw new Error('Query failed')
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    patchResult(TEST_TAB_ID, {
      lastExecutedSql: 'SELECT 1',
      resultStatus: 'success' as const,
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        [TEST_TAB_ID]: {
          ...prev.tabs[TEST_TAB_ID],
          tabStatus: 'success' as const,
        },
      },
    }))

    await useQueryStore.getState().changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, RAISED_ROW_LIMIT)
    const result = flat(TEST_TAB_ID)
    expect(result.resultStatus).toBe('error')
    expect(result.errorMessage).toContain('Query failed')
  })

  it('skips state update if tab was cleaned up during changeRowLimit', async () => {
    let resolveQuery: ((value: unknown) => void) | null = null
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') {
        return new Promise((resolve) => {
          resolveQuery = resolve
        })
      }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-stale-ps', 'SELECT id FROM t')
    patchResult('tab-stale-ps', {
      lastExecutedSql: 'SELECT id FROM t',
      resultStatus: 'success' as const,
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-stale-ps': {
          ...prev.tabs['tab-stale-ps'],
          tabStatus: 'success' as const,
        },
      },
    }))

    const promise = useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-stale-ps', RAISED_ROW_LIMIT)

    // Simulate tab close mid-flight
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale-ps')
    expect(useQueryStore.getState().tabs['tab-stale-ps']).toBeUndefined()

    // Resolve the query
    resolveQuery!({
      queryId: 'q-new',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: 10,
      executionTimeMs: 5,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),

      autoLimitApplied: false,
    })
    await promise

    // Tab should remain undefined
    expect(useQueryStore.getState().tabs['tab-stale-ps']).toBeUndefined()
  })

  it('skips error update if tab was cleaned up during failed changeRowLimit', async () => {
    let rejectQuery: ((reason: unknown) => void) | null = null
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') {
        return new Promise((_resolve, reject) => {
          rejectQuery = reject
        })
      }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-stale-ps2', 'SELECT 1')
    patchResult('tab-stale-ps2', {
      lastExecutedSql: 'SELECT 1',
      resultStatus: 'success' as const,
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-stale-ps2': {
          ...prev.tabs['tab-stale-ps2'],
          tabStatus: 'success' as const,
        },
      },
    }))

    const promise = useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-stale-ps2', SMALL_ROW_LIMIT)

    // Simulate tab close mid-flight
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale-ps2')

    // Reject the query
    rejectQuery!(new Error('Timeout'))
    await promise

    // Tab should remain undefined (error handler guard prevents write-back)
    expect(useQueryStore.getState().tabs['tab-stale-ps2']).toBeUndefined()
  })

  it('writes an error result when re-execution fails and the query id is unchanged', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') throw new Error('re-exec failed')
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-ps-error-state', 'SELECT 1')
    patchResult('tab-ps-error-state', {
      lastExecutedSql: 'SELECT 1',
      resultStatus: 'success' as const,
      view: { slot: { queryId: 'q-stable' } },
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-ps-error-state': {
          ...prev.tabs['tab-ps-error-state'],
          tabStatus: 'success' as const,
        },
      },
    }))

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-ps-error-state', MEDIUM_ROW_LIMIT)

    const state = flat('tab-ps-error-state')
    expect(state.resultStatus).toBe('error')
    expect(state.errorMessage).toBe('re-exec failed')
  })

  it('shows warning toast for non-reExecutable results', async () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          content: 'CALL proc()',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1]]),
              reExecutable: false,
              lastExecutedSql: 'CALL proc()',
              view: {
                slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
              },
            }),
          ],
        }),
      },
    })

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, LOWERED_ROW_LIMIT)

    // Page size should NOT have changed (non-reExecutable)
    const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tab.results[0].rowLimit).toBe(DEFAULT_RESULT_STATE.rowLimit)
  })
})

describe('useQueryStore — executeQuery execution timing', () => {
  it('sets executionStartedAt when entering running state', async () => {
    let resolveQuery: ((value: unknown) => void) | null = null
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') {
        return new Promise((resolve) => {
          resolveQuery = resolve
        })
      }
      if (cmd === 'evict_results') return null
      return null
    })

    const beforeMs = Date.now()
    useQueryStore.getState().setContent('tab-timing', 'SELECT 1')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-timing', 'SELECT 1')

    // While running, executionStartedAt should be set
    const runningState = useQueryStore.getState().getTabState('tab-timing')
    expect(runningState.tabStatus).toBe('running')
    expect(runningState.executionStartedAt).not.toBeNull()
    expect(runningState.executionStartedAt!).toBeGreaterThanOrEqual(beforeMs)
    expect(runningState.executionStartedAt!).toBeLessThanOrEqual(Date.now())

    // Resolve the query
    resolveQuery!({
      queryId: 'q-mock',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: 1,
      executionTimeMs: 10,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),

      autoLimitApplied: false,
    })
    await promise

    // After success, executionStartedAt should be cleared
    const successState = useQueryStore.getState().getTabState('tab-timing')
    expect(successState.tabStatus).toBe('success')
    expect(successState.executionStartedAt).toBeNull()
  })

  it('clears executionStartedAt on error', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, () => {
      throw new Error('Query failed')
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-err-timing', 'SELECT bad')
    const state = useQueryStore.getState().getTabState('tab-err-timing')
    expect(state.tabStatus).toBe('error')
    expect(state.executionStartedAt).toBeNull()
  })

  it('resets cancel flags at start of executeQuery', async () => {
    // Pre-set cancel flags
    useQueryStore.getState().setContent('tab-cancel-reset', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-cancel-reset': {
          ...prev.tabs['tab-cancel-reset'],
          isCancelling: true,
          wasCancelled: true,
          runExport: null,
        },
      },
    }))

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-cancel-reset', 'SELECT 1')
    const state = useQueryStore.getState().getTabState('tab-cancel-reset')
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)
  })

  it('shows friendly message when query was cancelled', async () => {
    let rejectQuery: ((reason: unknown) => void) | null = null
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') {
        return new Promise((_resolve, reject) => {
          rejectQuery = reject
        })
      }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-cancelled', 'SELECT 1')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-cancelled', 'SELECT SLEEP(100)')

    // Simulate setting wasCancelled while query is running
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-cancelled': {
          ...prev.tabs['tab-cancelled'],
          wasCancelled: true,
          runExport: null,
        },
      },
    }))

    // Reject with a MySQL error
    rejectQuery!(new Error('Query execution was interrupted'))
    await promise

    const state = useQueryStore.getState().getTabState('tab-cancelled')
    expect(state.tabStatus).toBe('error')
    expect(flat('tab-cancelled').errorMessage).toBe('Query cancelled by user')
    // isCancelling and wasCancelled should be cleared after completion
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)
  })
})

describe('useQueryStore — changeRowLimit execution timing', () => {
  it('sets executionStartedAt when entering running state', async () => {
    let resolveQuery: ((value: unknown) => void) | null = null
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') {
        return new Promise((resolve) => {
          resolveQuery = resolve
        })
      }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-ps-timing', 'SELECT 1')
    patchResult('tab-ps-timing', {
      lastExecutedSql: 'SELECT 1',
      resultStatus: 'success' as const,
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-ps-timing': {
          ...prev.tabs['tab-ps-timing'],
          tabStatus: 'success' as const,
        },
      },
    }))

    const beforeMs = Date.now()
    const promise = useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-ps-timing', RAISED_ROW_LIMIT)

    // While running, executionStartedAt should be set
    const runningState = useQueryStore.getState().getTabState('tab-ps-timing')
    expect(runningState.tabStatus).toBe('running')
    expect(runningState.executionStartedAt).not.toBeNull()
    expect(runningState.executionStartedAt!).toBeGreaterThanOrEqual(beforeMs)

    // Resolve
    resolveQuery!({
      queryId: 'q-new',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: 10,
      executionTimeMs: 5,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),

      autoLimitApplied: false,
    })
    await promise

    // After success, executionStartedAt should be cleared
    const successState = useQueryStore.getState().getTabState('tab-ps-timing')
    expect(successState.tabStatus).toBe('success')
    expect(successState.executionStartedAt).toBeNull()
  })

  it('clears executionStartedAt on error', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query') throw new Error('Query failed')
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-ps-err-timing', 'SELECT 1')
    patchResult('tab-ps-err-timing', {
      lastExecutedSql: 'SELECT 1',
      resultStatus: 'success' as const,
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-ps-err-timing': {
          ...prev.tabs['tab-ps-err-timing'],
          tabStatus: 'success' as const,
        },
      },
    }))

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-ps-err-timing', RAISED_ROW_LIMIT)

    const state = useQueryStore.getState().getTabState('tab-ps-err-timing')
    expect(state.tabStatus).toBe('error')
    expect(state.executionStartedAt).toBeNull()
  })
})

describe('useQueryStore — cancelQuery', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    _resetToastTimeoutsForTests()
  })

  it('sets flags correctly and shows success toast when kill was issued', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'cancel_query') return true
      if (cmd === 'execute_query') {
        return {
          queryId: 'q-mock',
          columns: [{ name: 'id', dataType: 'INT' }],
          totalRows: 1,
          executionTimeMs: 10,
          affectedRows: 0,
          firstWindow: firstWindowFor([[1]]),

          autoLimitApplied: false,
        }
      }
      if (cmd === 'evict_results') return null
      return null
    })

    // Set up a tab in running state
    useQueryStore.getState().setContent('tab-cancel', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-cancel': {
          ...prev.tabs['tab-cancel'],
          tabStatus: 'running' as const,
        },
      },
    }))

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-cancel')

    const state = useQueryStore.getState().getTabState('tab-cancel')
    // isCancelling stays true after successful kill — button stays disabled
    // until executeQuery completes and clears it
    expect(state.isCancelling).toBe(true)
    expect(state.wasCancelled).toBe(true) // stays true for error handler

    await expectToast('success', 'Query cancelled')
  })

  it('resets flags on no-op (query already finished) with no toast', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'cancel_query') return false
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-noop', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-noop': {
          ...prev.tabs['tab-noop'],
          tabStatus: 'running' as const,
        },
      },
    }))

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-noop')

    const state = useQueryStore.getState().getTabState('tab-noop')
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false) // reset on no-op

    // No toast should be shown
    const toasts = useToastStore.getState().toasts
    expect(toasts).toEqual([])
  })

  it('resets flags and shows error toast on IPC error', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'cancel_query') throw new Error('Connection lost')
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-cancel-err', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-cancel-err': {
          ...prev.tabs['tab-cancel-err'],
          tabStatus: 'running' as const,
        },
      },
    }))

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-cancel-err')

    const state = useQueryStore.getState().getTabState('tab-cancel-err')
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false) // reset on error

    await expectToast('error', 'Cancel failed')
  })

  it('prevents double-cancel when isCancelling is already true', async () => {
    let cancelCallCount = 0
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'cancel_query') {
        cancelCallCount++
        return true
      }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-dbl', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-dbl': {
          ...prev.tabs['tab-dbl'],
          tabStatus: 'running' as const,
          isCancelling: true,
        },
      },
    }))

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-dbl')

    // Should not have called the IPC
    expect(cancelCallCount).toBe(0)
  })

  it('does nothing when the tab does not exist', async () => {
    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'nonexistent')

    expect(ipc.payloads('cancel_query')).toEqual([])
  })

  it('does not create ghost tab state if tab was closed during cancel IPC', async () => {
    let resolveCancelPromise: ((value: unknown) => void) | null = null
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'cancel_query') {
        return new Promise((resolve) => {
          resolveCancelPromise = resolve
        })
      }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-ghost', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-ghost': {
          ...prev.tabs['tab-ghost'],
          tabStatus: 'running' as const,
        },
      },
    }))

    const promise = useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-ghost')

    // Simulate tab close while cancel IPC is in flight
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-ghost')
    expect(useQueryStore.getState().tabs['tab-ghost']).toBeUndefined()

    // Resolve the cancel IPC
    resolveCancelPromise!(true)
    await promise

    // Tab should remain undefined — no ghost entry created
    expect(useQueryStore.getState().tabs['tab-ghost']).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
// setTabStatus
// ---------------------------------------------------------------------------

describe('useQueryStore — setTabStatus', () => {
  beforeEach(() => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
  })

  it('sets tabStatus to a standard ExecutionStatus', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('success')
  })

  it('sets tabStatus to ai-pending and saves prevTabStatus', () => {
    // Start from idle (default)
    expect(useQueryStore.getState().getTabState(TEST_TAB_ID).tabStatus).toBe('idle')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('ai-pending')
    expect(state.prevTabStatus).toBe('idle')
  })

  it('preserves prevTabStatus when transitioning from success to ai-pending', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('ai-pending')
    expect(state.prevTabStatus).toBe('success')
  })

  it('does not overwrite prevTabStatus when moving between AI states', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    // prevTabStatus should be 'success'
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-reviewing')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('ai-reviewing')
    // prevTabStatus should still be 'success' — not 'ai-pending'
    expect(state.prevTabStatus).toBe('success')
  })

  it('restores from ai-pending to prevTabStatus', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    // Now restore
    const prev = useQueryStore.getState().getTabState(TEST_TAB_ID).prevTabStatus
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, prev)
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('success')
  })
})

describe('useQueryStore — totalTimeMs propagation', () => {
  it('captures totalTimeMs from execute_query on a fresh result', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query')
        return {
          queryId: 'q-total',
          columns: [{ name: 'id', dataType: 'INT' }],
          totalRows: 3,
          executionTimeMs: FRESH_EXECUTION_TIME_MS,
          totalTimeMs: FRESH_TOTAL_TIME_MS,
          affectedRows: 0,
          firstWindow: firstWindowFor(DEFAULT_QUERY_ROWS),
          autoLimitApplied: false,
        }
      return null
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-total', 'SELECT id FROM t')

    const result = flat('tab-total')
    expect(result.executionTimeMs).toBe(FRESH_EXECUTION_TIME_MS)
    expect(result.totalTimeMs).toBe(FRESH_TOTAL_TIME_MS)
  })

  it('keeps totalTimeMs when clearing a sort (no re-execute)', async () => {
    useQueryStore.getState().setContent('tab-sort-total', 'SELECT 1')
    patchResult('tab-sort-total', {
      view: {
        slot: { queryId: 'q-old' },
        spec: { sort: { column: 'id', direction: 'asc' as const } },
      },
      lastExecutedSql: 'SELECT id FROM t',
      totalTimeMs: SORT_PRESERVED_TOTAL_TIME_MS,
      resultStatus: 'success' as const,
    })
    ipc.override('set_result_view', () => ({
      viewVersion: 2,
      viewRowCount: 0,
      totalRows: 0,
      firstWindow: { offset: 0, rows: [], baseIndices: [] },
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef('tab-sort-total'), { column: 'id', direction: null })

    expect(flat('tab-sort-total').totalTimeMs).toBe(SORT_PRESERVED_TOTAL_TIME_MS)
    expect(ipc.payloads('execute_query')).toEqual([])
  })

  it('preserves totalTimeMs after changeRowLimit re-executes', async () => {
    overrideNamedCommands(QUERY_STORE_COMMANDS, (cmd) => {
      if (cmd === 'execute_query')
        return {
          queryId: 'q-limit-total',
          columns: [{ name: 'id', dataType: 'INT' }],
          totalRows: 100,
          executionTimeMs: 5,
          totalTimeMs: ROW_LIMIT_TOTAL_TIME_MS,
          affectedRows: 0,
          firstWindow: firstWindowFor(TWO_ID_ROWS),
          autoLimitApplied: false,
        }
      if (cmd === 'evict_results') return null
      return null
    })

    useQueryStore.getState().setContent('tab-limit-total', 'SELECT id FROM t')
    patchResult('tab-limit-total', {
      lastExecutedSql: 'SELECT id FROM t',
      resultStatus: 'success' as const,
      view: { slot: { queryId: 'q-old' } },
    })
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-limit-total': { ...prev.tabs['tab-limit-total'], tabStatus: 'success' as const },
      },
    }))

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-limit-total', RAISED_ROW_LIMIT)

    expect(flat('tab-limit-total').totalTimeMs).toBe(ROW_LIMIT_TOTAL_TIME_MS)
  })
})

describe('useQueryStore — connection-aware async completion', () => {
  it('marks a completed result active when its connection is globally visible', async () => {
    resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
    registerQueryTab(TEST_CONNECTION_ID, 'tab-visible')

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-visible', 'SELECT id FROM t')

    const residency = flat('tab-visible').view.residency.rows
    expect(residency.isActive).toBe(true)
    expect(residency.inactiveSince).toBeNull()
    expect(flat('tab-visible').rows).toEqual(DEFAULT_QUERY_ROWS)
  })

  it('keeps a completed result resident-but-inactive when the connection is no longer visible', async () => {
    resetWorkspaceStore({ visibleConnectionSessionId: 'conn-other' })
    // The query tab belongs to conn-1, but conn-other is now globally visible.
    registerQueryTab(TEST_CONNECTION_ID, 'tab-bg')

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-bg', 'SELECT id FROM t')

    const residency = flat('tab-bg').view.residency.rows
    expect(residency.status).toBe('resident')
    expect(residency.isActive).toBe(false)
    expect(typeof residency.inactiveSince).toBe('number')
    // Rows remain resident for immediate reuse / TTL eligibility.
    expect(flat('tab-bg').rows).toEqual(DEFAULT_QUERY_ROWS)
  })
})

// ---------------------------------------------------------------------------
// Streaming full export job (Phase 2, D22): owned and polled by the store.
// ---------------------------------------------------------------------------

describe('full export job', () => {
  const TAB = 'tab-export'
  const CONN = 'conn-export'
  const REQUEST = {
    connectionId: CONN,
    resultIndex: 0,
    format: 'csv' as const,
    filePath: '/tmp/all.csv',
    includeHeaders: true,
  }
  const TRUNCATED_EXPORT_START_PAYLOAD = {
    connectionId: CONN,
    tabId: TAB,
    resultIndex: 0,
    queryId: 'q-truncated',
    format: 'csv',
    filePath: '/tmp/all.csv',
    includeHeaders: true,
    tableName: null,
  }

  type Progress = {
    status: 'running' | 'completed' | 'cancelled' | 'failed'
    rowsWritten: number
    bytesWritten: number
    elapsedMs: number
    stoppedAtSheetLimit: boolean
    error: string | null
  }
  let progress: Progress

  const running = (rowsWritten: number): Progress => ({
    status: 'running',
    rowsWritten: rowsWritten,
    bytesWritten: rowsWritten * EXPORT_BYTES_PER_ROW,
    elapsedMs: 1_000,
    stoppedAtSheetLimit: false,
    error: null,
  })

  function seedTruncatedTab(tabId = TAB, exportDialogOpen = true) {
    useQueryStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [tabId]: {
          ...makeTabState({ connectionId: CONN, tabStatus: 'success' }),
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q-truncated', totalRows: 5, viewRowCount: 5 },
                prompts: { isExportOpen: exportDialogOpen, exportScope: 'allRows' },
              },
              truncated: true,
              rowCeiling: 5,
            }),
          ],
        },
      },
    }))
  }

  const job = (tabId = TAB) => useQueryStore.getState().exportJobs[tabId]
  const progressCalls = () => ipc.calls('get_result_export_progress').length

  beforeEach(() => {
    vi.useFakeTimers()
    _resetToastTimeoutsForTests()
    useToastStore.setState({ toasts: [] })
    useQueryStore.setState({ exportJobs: {} })
    progress = running(0)
    ipc.override('start_result_export', () => 'job-1')
    ipc.override('get_result_export_progress', () => progress)
    ipc.override('cancel_result_export', () => null)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function startAndFirstPoll(tabId = TAB) {
    await useQueryStore.getState().startFullExport(tabId, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
  }

  it('starts the export for the result, polls progress, and completes with a toast', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    expect(ipc.payloads('start_result_export')).toEqual([TRUNCATED_EXPORT_START_PAYLOAD])
    expect(job()).toMatchObject({ jobId: 'job-1', status: 'running', queryId: 'q-truncated' })
    expect(job()?.progress?.rowsWritten).toBe(0)

    progress = running(EXPORT_POLL_ROWS_WRITTEN)
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    expect(job()?.progress?.rowsWritten).toBe(EXPORT_POLL_ROWS_WRITTEN)

    progress = { ...running(EXPORT_COMPLETED_ROWS_WRITTEN), status: 'completed' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    expect(job()).toBeUndefined()
    expect(flat(TAB).view.prompts.isExportOpen).toBe(false)
    await expectToast('success', 'Export completed')
    await expectToast('success', '250,000 rows saved to /tmp/all.csv')

    // Polling stopped.
    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_AFTER_COMPLETION)
    expect(progressCalls()).toBe(calls)
  })

  it('mentions the Excel sheet limit and a failed database restore', async () => {
    seedTruncatedTab()
    progress = {
      ...running(EXCEL_SHEET_LIMIT_ROWS_WRITTEN),
      status: 'completed',
      stoppedAtSheetLimit: true,
      error: "The session couldn't switch back to database 'crm': denied",
    }
    await startAndFirstPoll()

    await expectToast('success', "Stopped at Excel's 1,048,576-row limit.")
    await expectToast('warning', "couldn't switch back to database 'crm'")
  })

  it('keeps polling and never cancels when the dialog closes on a tab switch', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()
    // ResultPanel closes the dialog whenever its tab goes inactive.
    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))

    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_WHILE_RUNNING)
    expect(progressCalls()).toBeGreaterThan(calls)
    expect(ipc.calls('cancel_result_export')).toEqual([])
    expect(job()?.status).toBe('running')

    // Completion while the tab is inactive still shows the toast.
    progress = { ...running(INACTIVE_TAB_ROWS_WRITTEN), status: 'completed' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    await expectToast('success', '42 rows saved to /tmp/all.csv')
    expect(job()).toBeUndefined()
  })

  it('cleanupTab cancels a running export and stops polling', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    useQueryStore.getState().cleanupTab(CONN, TAB)
    await vi.advanceTimersByTimeAsync(0)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-1' }])
    expect(job()).toBeUndefined()
    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_WHILE_RUNNING)
    expect(progressCalls()).toBe(calls)
  })

  it('cleanupConnection stops polling and drops the job without cancelling', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    useQueryStore.getState().cleanupConnection(CONN, [TAB])
    expect(job()).toBeUndefined()
    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_WHILE_RUNNING)
    expect(progressCalls()).toBe(calls)
    expect(ipc.calls('cancel_result_export')).toEqual([])
  })

  it('survives a re-run in the same tab and still shows its completion toast', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    await useQueryStore.getState().executeQuery(CONN, TAB, 'SELECT id FROM t')
    expect(flat(TAB).view.slot.queryId).toBe('q-mock')
    expect(job()).toMatchObject({ jobId: 'job-1', status: 'running', queryId: 'q-truncated' })

    progress = { ...running(RERUN_ROWS_WRITTEN), status: 'completed' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    await expectToast('success', '9 rows saved to /tmp/all.csv')
  })

  it('a failure shows showErrorToast and keeps the state while the dialog is open', async () => {
    seedTruncatedTab()
    progress = {
      ...running(FAILED_ROWS_WRITTEN),
      status: 'failed',
      error: 'Query failed: Deadlock found',
    }
    await startAndFirstPoll()

    await expectToast('error', 'Export failed')
    expect(job()).toMatchObject({ status: 'failed', error: 'Query failed: Deadlock found' })

    // Closing the dialog dismisses the finished job.
    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))
    expect(job()).toBeUndefined()
  })

  it('a failure while the dialog is closed only toasts', async () => {
    seedTruncatedTab(TAB, false)
    progress = { ...running(FAILED_ROWS_WRITTEN), status: 'failed', error: null }
    await startAndFirstPoll()
    await expectToast('error', 'The export stopped unexpectedly.')
    expect(job()).toBeUndefined()
  })

  it('cancel sends cancel_result_export once and ends in the cancelled state', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    await useQueryStore.getState().cancelFullExport(TAB)
    await useQueryStore.getState().cancelFullExport(TAB)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-1' }])
    expect(job()?.cancelRequested).toBe(true)

    progress = { ...running(CANCELLED_ROWS_WRITTEN), status: 'cancelled' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    expect(job()).toMatchObject({ status: 'cancelled', cancelRequested: false })
  })

  it('a failed cancel shows a toast and re-enables Cancel export', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()
    ipc.override('cancel_result_export', () => {
      throw new Error('no pool')
    })

    await useQueryStore.getState().cancelFullExport(TAB)
    await expectToast('error', 'Cancel failed')
    expect(job()?.cancelRequested).toBe(false)
  })

  it('a cancel while starting is sent as soon as the job id arrives', async () => {
    seedTruncatedTab()
    let resolveStart: (id: string) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((resolve) => (resolveStart = resolve))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    await useQueryStore.getState().cancelFullExport(TAB)
    expect(ipc.calls('cancel_result_export')).toEqual([])
    expect(job()).toMatchObject({ status: 'running', jobId: null, cancelRequested: true })
    progress = { ...running(0), status: 'cancelled' }
    resolveStart('job-queued')
    await started
    await vi.advanceTimersByTimeAsync(0)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-queued' }])
    // The job is tracked and polled to its end, so the dialog can close and a
    // new export can start (it used to stay "Cancelling…" with no job id).
    expect(ipc.calls('get_result_export_progress')).toEqual([{ jobId: 'job-queued' }])
    expect(job()).toMatchObject({
      jobId: 'job-queued',
      status: 'cancelled',
      cancelRequested: false,
    })

    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))
    expect(job()).toBeUndefined()
    progress = running(0)
    ipc.override('start_result_export', () => 'job-1')
    await startAndFirstPoll()
    expect(ipc.payloads('start_result_export')).toEqual([
      TRUNCATED_EXPORT_START_PAYLOAD,
      TRUNCATED_EXPORT_START_PAYLOAD,
    ])
    expect(job()).toMatchObject({ jobId: 'job-1', status: 'running' })
  })

  it('a start that fails after a cancel was queued ends in the failed state', async () => {
    seedTruncatedTab()
    let rejectStart: (error: Error) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((_, reject) => (rejectStart = reject))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    await useQueryStore.getState().cancelFullExport(TAB)
    rejectStart(new Error('Connection lost'))
    await started
    expect(job()).toMatchObject({ status: 'failed', error: 'Connection lost', jobId: null })
    await expectToast('error', 'Export failed')
    expect(ipc.calls('cancel_result_export')).toEqual([])
  })

  it('a start that fails after its tab closed is only logged', async () => {
    seedTruncatedTab()
    let rejectStart: (error: Error) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((_, reject) => (rejectStart = reject))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    useQueryStore.getState().cleanupTab(CONN, TAB)
    rejectStart(new Error('Connection lost'))
    await started
    expect(job()).toBeUndefined()
    expect(useToastStore.getState().toasts).toEqual([])
    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'info',
      message: expect.stringContaining('start_result_export failed after its job was dropped'),
    })
  })

  it('closing the tab while starting cancels the job once it starts', async () => {
    seedTruncatedTab()
    let resolveStart: (id: string) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((resolve) => (resolveStart = resolve))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    useQueryStore.getState().cleanupTab(CONN, TAB)
    resolveStart('job-late')
    await started
    await vi.advanceTimersByTimeAsync(0)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-late' }])
    expect(job()).toBeUndefined()
    expect(progressCalls()).toBe(0)
  })

  it('a refused start fails with a toast; an expired result routes to the expired block', async () => {
    seedTruncatedTab()
    ipc.override('start_result_export', () => {
      throw new Error("Full export isn't available for this result.")
    })
    await useQueryStore.getState().startFullExport(TAB, REQUEST)
    expect(job()).toMatchObject({
      status: 'failed',
      jobId: null,
      error: "Full export isn't available for this result.",
    })
    await expectToast('error', 'Export failed')

    ipc.override('start_result_export', () => {
      throw new Error('results_expired: Results expired. Re-run the query.')
    })
    await useQueryStore.getState().startFullExport(TAB, REQUEST)
    expect(job()).toBeUndefined()
    expect(flat(TAB).view.residency.isExpired).toBe(true)
    expect(flat(TAB).view.prompts.isExportOpen).toBe(false)
  })

  it('a progress poll failure fails the job', async () => {
    seedTruncatedTab()
    ipc.override('get_result_export_progress', () => {
      throw new Error("Export job 'job-1' not found")
    })
    await startAndFirstPoll()
    await expectToast('error', "Export job 'job-1' not found")
    expect(job()?.status).toBe('failed')
  })

  it('ignores a second start while an export runs', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()
    await useQueryStore.getState().startFullExport(TAB, REQUEST)
    expect(ipc.payloads('start_result_export')).toEqual([TRUNCATED_EXPORT_START_PAYLOAD])
  })
})

describe('multi-result actions', () => {
  /**
   * Tests for multi-query store actions: executeMultiQuery, executeCallQuery,
   * setActiveResultIndex, and per-result isolation.
   */

  const overrideCommands = overrideIpcCommands
  const overrideNamedCommands = overrideNamedIpcCommands

  const QUERY_STORE_MULTI_COMMANDS = [
    'analyze_query_for_edit',
    'cancel_query',
    'evict_results',
    'execute_call_query',
    'execute_multi_query',
    'fetch_cached_rows',
    'reexecute_single_result',
    'sort_results',
  ] as const

  const multiQueryResult = MULTI_QUERY_RESULT

  beforeEach(() => {
    useQueryStore.setState({ tabs: {} })
    resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
    _resetToastTimeoutsForTests()
    overrideCommands({
      execute_multi_query: () => multiQueryResult,
      execute_call_query: () => multiQueryResult,
      analyze_query_for_edit: () => [],
      evict_results: () => null,
    })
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
      overrideNamedCommands(QUERY_STORE_MULTI_COMMANDS, (cmd) => {
        if (cmd === 'execute_multi_query') throw new Error('Connection lost')
        return null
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
      overrideNamedCommands(QUERY_STORE_MULTI_COMMANDS, (cmd) => {
        if (cmd === 'execute_call_query') throw new Error('Proc not found')
        return null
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

  describe('useQueryStore — setActiveResultIndex', () => {
    function setupMultiResult() {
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
                view: {
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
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

    it('switches the active result index and ignores out-of-bounds, negative and unknown tabs', () => {
      setupMultiResult()
      const tabBefore = useQueryStore.getState().tabs[TEST_TAB_ID]
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...tabBefore,
            results: tabBefore.results.map((result) =>
              resultWith(
                {
                  view: { checked: { ranges: [[0, 1]] } },
                },
                result
              )
            ),
          },
        },
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].results[1].view.checked.ranges).toEqual([])

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, OUT_OF_RANGE_RESULT_INDEX)
      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, NEGATIVE_RESULT_INDEX)
      useQueryStore.getState().setActiveResultIndex('nonexistent', 0)

      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(useQueryStore.getState().tabs['nonexistent']).toBeUndefined()
    })

    it('flat() returns data for the active result', () => {
      setupMultiResult()
      // Initial: activeResultIndex=0
      expect(flat(TEST_TAB_ID).view.slot.queryId).toBe('q1')

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      expect(flat(TEST_TAB_ID).view.slot.queryId).toBe('q2')
      expect(flat(TEST_TAB_ID).view.slot.columns).toEqual([{ name: 'name', dataType: 'VARCHAR' }])
    })

    it('does not touch result residency when switching results on a hidden query tab', () => {
      setupMultiResult()
      resetWorkspaceStore()
      useWorkspaceStore.setState({
        tabsByConnection: {
          [TEST_CONNECTION_ID]: [
            {
              id: TEST_TAB_ID,
              type: 'query-editor',
              label: 'Query 1',
              connectionId: TEST_CONNECTION_ID,
            },
            {
              id: 'tab-2',
              type: 'query-editor',
              label: 'Query 2',
              connectionId: TEST_CONNECTION_ID,
            },
          ],
        },
        activeTabByConnection: {
          [TEST_CONNECTION_ID]: 'tab-2',
        },
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)

      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(ipc.payloads('touch_results')).toEqual([])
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

  // ---------------------------------------------------------------------------
  // Additional coverage: setActiveResultIndex edge cases
  // ---------------------------------------------------------------------------

  describe('useQueryStore — setActiveResultIndex (deferred analysis & edit discard)', () => {
    function setupMultiResultForAnalysis() {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT 1; SELECT name FROM users',
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows([[1]]),
                isAnalyzed: true,
                lastExecutedSql: 'SELECT 1',
                reExecutable: true,
                view: {
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
                isAnalyzed: false,
                lastExecutedSql: 'SELECT name FROM users',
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

    it('triggers deferred analysis when switching to an unanalyzed SELECT result', async () => {
      setupMultiResultForAnalysis()
      const analyzeHandler = vi.fn().mockResolvedValue([])
      overrideNamedCommands(QUERY_STORE_MULTI_COMMANDS, (cmd) => {
        if (cmd === 'analyze_query_for_edit') return analyzeHandler()
        return null
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.activeResultIndex).toBe(1)

      // Allow the fire-and-forget analysis to settle
      await vi.waitFor(() => {
        expect(analyzeHandler).toHaveBeenCalled()
      })
    })

    it('ignores deferred analysis errors when the switched result was replaced before failure resolves', async () => {
      setupMultiResultForAnalysis()

      overrideNamedCommands(QUERY_STORE_MULTI_COMMANDS, (cmd) => {
        if (cmd === 'analyze_query_for_edit') {
          useQueryStore.setState((prev) => {
            const tab = prev.tabs[TEST_TAB_ID]
            if (!tab) return prev
            const nextResults = [...tab.results]
            nextResults[1] = resultWith(
              {
                view: { slot: { queryId: 'q2-newer' } },
              },
              nextResults[1]
            )
            return {
              tabs: {
                ...prev.tabs,
                [TEST_TAB_ID]: { ...tab, results: nextResults },
              },
            }
          })
          throw new Error('analysis exploded')
        }
        return null
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)

      await Promise.resolve()
      await Promise.resolve()

      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].results[1].view.slot.queryId).toBe(
        'q2-newer'
      )
    })

    it('discards clean editState when switching result', () => {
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
                view: {
                  edit: {
                    state: {
                      rowKey: { id: 1 },
                      originalValues: { id: 1 },
                      currentValues: { id: 1 },
                      modifiedColumns: new Set<string>(),
                      isNewRow: false,
                    },
                    rowIndex: 0,
                  },
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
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

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.activeResultIndex).toBe(1)
      // The clean editState should have been discarded
      expect(tab.results[0].view.edit.state).toBeNull()
      expect(tab.results[0].view.edit.rowIndex).toBeNull()
    })
  })

  // ---------------------------------------------------------------------------
  // Additional coverage: cancelQuery
  // ---------------------------------------------------------------------------

  // fetchPage tests removed — fetchPage action was removed in Phase 1

  // ---------------------------------------------------------------------------
  // Additional coverage: cleanupTab and cleanupConnection
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Additional coverage: setViewMode for tab with no results
  // ---------------------------------------------------------------------------

  describe('useQueryStore — setViewMode edge cases', () => {
    it('creates a result with the new viewMode when tab has empty results', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, '')
      // tab-1 now has results: []
      useQueryStore.getState().setViewMode(activeQuerySurfaceRef(TEST_TAB_ID), 'form')

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.results.map((result) => result.view.mode)).toEqual(['form'])
    })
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

      overrideNamedCommands(QUERY_STORE_MULTI_COMMANDS, (cmd) => {
        if (cmd === 'reexecute_single_result') {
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
        }
        return null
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

      overrideNamedCommands(QUERY_STORE_MULTI_COMMANDS, (cmd) => {
        if (cmd === 'reexecute_single_result') {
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
        }
        if (cmd === 'analyze_query_for_edit') return []
        return null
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

describe('expired results', () => {
  const TAB_ID = 'tab-expired-test'
  const CONN_ID = 'conn-expired-test'
  const SECOND_RESULT_WINDOW_REQUEST = {
    connectionId: CONN_ID,
    tabId: TAB_ID,
    queryId: 'q-test-2',
    resultIndex: 1,
    viewVersion: 0,
    offset: 0,
    limit: FIRST_WINDOW_ROWS,
  }
  const FILTER_EQ_ID_2: FilterCondition[] = [{ column: 'id', operator: '==', value: '2' }]
  const TEST_EDIT_TABLE_COLUMNS = [
    makeTableColumnMeta({
      name: 'id',
      dataType: 'INT',
      isNullable: false,
      isPrimaryKey: true,
      isUniqueKey: true,
    }),
  ]
  const TEST_EDIT_TABLE_INFO = makeEditTable({
    database: 'db',
    table: 'users',
    columns: TEST_EDIT_TABLE_COLUMNS,
    primaryKey: makePrimaryKey(['id'], { hasAutoIncrement: false }),
  })

  function setupTabWithResult() {
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TAB_ID]: makeTabState({
            content: 'SELECT * FROM users',
            tabStatus: 'success',
            connectionId: CONN_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                lastExecutedSql: 'SELECT * FROM users',
                ...withRows([[1]]),
                view: {
                  slot: {
                    connectionId: CONN_ID,
                    queryId: 'q-test-1',
                    columns: ID_INT_COLUMNS,
                    totalRows: 1,
                  },
                },
              }),
            ],
          }),
        },
      })
    })
  }

  function setupMultiResultTab() {
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TAB_ID]: makeTabState({
            content: 'SELECT * FROM users; SELECT * FROM orders;',
            tabStatus: 'success',
            cursorPosition: { lineNumber: 1, column: 10 },
            connectionId: CONN_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                lastExecutedSql: 'SELECT * FROM users',
                ...withRows([[1]]),
                view: {
                  slot: {
                    connectionId: CONN_ID,
                    queryId: 'q-test-1',
                    columns: ID_INT_COLUMNS,
                    totalRows: 1,
                  },
                },
              }),
              resultWith({
                resultStatus: 'success',
                lastExecutedSql: 'SELECT * FROM orders',
                ...withRows(SECOND_RESULT_ROWS),
                view: {
                  slot: {
                    connectionId: CONN_ID,
                    queryId: 'q-test-2',
                    columns: ID_INT_COLUMNS,
                    totalRows: 1,
                  },
                },
              }),
            ],
          }),
        },
      })
    })
  }

  describe('query-store expired result handling', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      useQueryStore.setState({ tabs: {} })
      resetWorkspaceStore({ visibleConnectionSessionId: CONN_ID })
      useWorkspaceStore.setState({
        tabsByConnection: {
          [CONN_ID]: [
            {
              id: TAB_ID,
              type: 'query-editor',
              label: 'Query 1',
              connectionId: CONN_ID,
            },
          ],
        },
        activeTabByConnection: {
          [CONN_ID]: TAB_ID,
        },
      })
      useSettingsStore.setState({
        settings: {
          'results.cacheTTL': '1',
        },
      })
    })

    afterEach(() => {
      vi.clearAllTimers()
      vi.useRealTimers()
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

    it('restores an evicted result by refetching its visible window (no re-run, view kept)', async () => {
      setupTabWithResult()

      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB_ID]
          if (!tab) return state
          const result = resultWith(
            {
              view: {
                residency: {
                  evictedAt: 1234,
                  rows: {
                    status: 'evicted' as const,
                    isActive: false,
                    inactiveSince: Date.now(),
                  },
                },
                spec: { filters: FILTER_EQ_ID_2 },
                slot: { viewVersion: 3 },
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

      ipc.override('touch_results', () => ({ status: 'available' }))
      // The Rust view still applies the filter: the refetched window is filtered.
      ipc.override('fetch_result_window', () => ({
        offset: 0,
        rows: SECOND_RESULT_ROWS,
        baseIndices: [1],
        viewRowCount: 1,
        viewVersion: 3,
      }))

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
        viewVersion: 3,
        offset: 0,
        limit: 1000,
      })
      expect(ipc.payloads('execute_query')).toEqual([])
      expect(ipc.payloads('set_result_view')).toEqual([])
    })

    it('preserves the latest inactive visibility state when restore finishes after switching away', async () => {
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
                    inactiveSince: 123,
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

      const deferred: { resolve?: (value: Record<string, unknown>) => void } = {}
      ipc.override('touch_results', () => ({ status: 'available' }))
      ipc.override(
        'fetch_result_window',
        () =>
          new Promise((resolve) => {
            deferred.resolve = resolve
          })
      )

      const restorePromise = useQueryStore.getState().markResultSurfaceActive(TAB_ID, 1)
      await waitFor(() => {
        expect(ipc.payloads('fetch_result_window')).toEqual([SECOND_RESULT_WINDOW_REQUEST])
      })
      act(() => {
        useQueryStore.getState().markResultSurfaceInactive(TAB_ID, 1)
      })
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
                    inactiveSince: 123,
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

      const deferred: { resolve?: (value: Record<string, unknown>) => void } = {}
      ipc.override('touch_results', () => ({ status: 'available' }))
      ipc.override(
        'fetch_result_window',
        () =>
          new Promise((resolve) => {
            deferred.resolve = resolve
          })
      )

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
      await restorePromise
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
                            inactiveSince: 999,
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
                cursorPosition: { lineNumber: 1, column: 10 },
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
        executionTimeMs: 5,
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
          executionTimeMs: 3,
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

      // Mark as expired first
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
        executionTimeMs: 5,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),

        autoLimitApplied: false,
      }))

      await act(async () => {
        await useQueryStore.getState().executeQuery(CONN_ID, TAB_ID, 'SELECT 1')
      })

      const tab = useQueryStore.getState().tabs[TAB_ID]
      // executeQuery creates a new result with DEFAULT_RESULT_STATE which has isExpired: false
      expect(tab?.results[0]?.view.residency.isExpired).toBe(false)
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
