import { vi } from 'vitest'
import { useQueryStore, type SingleResultState } from '../../../stores/query-store'
import { _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { ID_INT_COLUMNS, makeTabState, withRows } from '../../helpers/query-test-utils'
import {
  makeEditTable,
  makePrimaryKey,
  makeTableColumnMeta,
} from '../../helpers/column-meta-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { act } from '@testing-library/react'
import { useSettingsStore } from '../../../stores/settings-store'
import type { FilterCondition } from '../../../types/schema'
import { overrideCommands, resultWith } from '../../helpers/query-store-fixtures'
import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import { MULTI_QUERY_RESULT, SECOND_RESULT_ROWS } from './store.fixtures'

export function resultSummary(result: SingleResultState) {
  return { queryId: result.view.slot.queryId, resultStatus: result.resultStatus }
}

export function registerQueryTab(connectionId: string, tabId: string): void {
  useWorkspaceStore.setState({
    tabsByConnection: {
      [connectionId]: [
        { id: tabId, type: 'query-editor', label: 'Query', connectionId: connectionId },
      ],
    },
    activeTabByConnection: { [connectionId]: tabId },
  })
}

/**
 * Tests for multi-query store actions: executeMultiQuery, executeCallQuery,
 * setActiveResultIndex, and per-result isolation.
 */

export const QUERY_STORE_MULTI_COMMANDS = [
  'analyze_query_for_edit',
  'cancel_query',
  'evict_results',
  'execute_call_query',
  'execute_multi_query',
  'fetch_cached_rows',
  'reexecute_single_result',
  'sort_results',
] as const

export const multiQueryResult = MULTI_QUERY_RESULT

export function setUpMultiResultTest(): void {
  useQueryStore.setState({ tabs: {} })
  resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
  _resetToastTimeoutsForTests()
  overrideCommands({
    execute_multi_query: () => multiQueryResult,
    execute_call_query: () => multiQueryResult,
    analyze_query_for_edit: () => [],
    evict_results: () => null,
  })
}

export const TAB_ID = 'tab-expired-test'
export const CONN_ID = 'conn-expired-test'

export const SECOND_RESULT_WINDOW_REQUEST = {
  connectionId: CONN_ID,
  tabId: TAB_ID,
  queryId: 'q-test-2',
  resultIndex: 1,
  viewVersion: 0,
  offset: 0,
  limit: FIRST_WINDOW_ROWS,
}

export const FILTER_EQ_ID_2: FilterCondition[] = [{ column: 'id', operator: '==', value: '2' }]

export const TEST_EDIT_TABLE_COLUMNS = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'INT',
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: true,
  }),
]

export const TEST_EDIT_TABLE_INFO = makeEditTable({
  database: 'db',
  table: 'users',
  columns: TEST_EDIT_TABLE_COLUMNS,
  primaryKey: makePrimaryKey(['id'], { hasAutoIncrement: false }),
})

export function setupTabWithResult() {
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

export function setupMultiResultTab() {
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

export function setUpExpiredResultTest(): void {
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
}

export function cleanUpExpiredResultTest(): void {
  vi.clearAllTimers()
  vi.useRealTimers()
}
