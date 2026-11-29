import { afterEach, describe, expect, it } from 'vitest'
import { playwrightIpcMockHandler } from '../../../lib/playwright-ipc-mock'
import { DEFAULT_PAGE_SIZE } from '../../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import type { MultiQueryResult, MultiQueryResultItem } from '../../../types/schema'
import {
  EXPECTED_CALL_QUERY_RESULTS,
  EXPECTED_FILTERED_USER_COUNTS,
  EXPECTED_FIRST_WINDOW_BASE_INDICES,
  EXPECTED_LARGE_RESULT_FIRST_WINDOW_ROWS,
  EXPECTED_MULTI_QUERY_RESULTS,
  EXPECTED_REEXECUTE_USERS_RESULT,
  EXPECTED_REMOVED_ROWS_RESPONSE,
  EXPECTED_SORTED_USER_NAMES,
  EXPECTED_TAIL_WINDOW_BASE_INDICES,
  EXPECTED_TRUNCATED_CALL_RESULT,
} from './playwright-ipc-mock.expected'
import { REMOVED_ROW_BASE_INDICES } from './playwright-ipc-mock.fixtures'
import {
  CUSTOM_ROW_LIMIT,
  LARGE_RESULT_TOTAL_ROWS,
  TAIL_WINDOW_OFFSET,
  LARGE_WINDOW_REQUEST_LIMIT,
  SMALL_WINDOW_REQUEST_LIMIT,
  SECOND_VIEW_VERSION,
  invokeMock,
  clearPlaywrightMockState,
} from './test-helpers'

const WINDOWED_USERS_SLOT = { connectionId: TEST_CONNECTION_ID, tabId: 'tab-v', resultIndex: 0 }

function executeWindowedUsersQuery(): string {
  const executed = invokeMock<{ queryId: string }>('execute_query', {
    payload: {
      ...WINDOWED_USERS_SLOT,
      sql: 'SELECT * FROM users',
    },
  })
  return executed.queryId
}

function sortWindowedUsersByName(queryId: string) {
  return invokeMock<{ viewVersion: number; firstWindow: { rows: unknown[][] } }>(
    'set_result_view',
    {
      payload: {
        ...WINDOWED_USERS_SLOT,
        queryId: queryId,
        baseViewVersion: 1,
        viewSpec: { sort: { column: 'name', direction: 'asc' }, filters: [] },
      },
    }
  )
}

describe('playwrightIpcMockHandler', () => {
  afterEach(() => {
    clearPlaywrightMockState()
  })

  it('returns a MultiQueryResult with 3 results for execute_multi_query', () => {
    const result = invokeMock<MultiQueryResult>('execute_multi_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        statements: [
          'SELECT id, name FROM users',
          'SELECT product_id, price FROM products',
          "UPDATE users SET status = 'active' WHERE id = 1",
        ],
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    })

    expect(result.results).toEqual(EXPECTED_MULTI_QUERY_RESULTS)
  })

  it('returns a MultiQueryResult with 2 results for execute_call_query', () => {
    const result = invokeMock<MultiQueryResult>('execute_call_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        sql: 'CALL sp_get_orders()',
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    })

    expect(result.results).toEqual(EXPECTED_CALL_QUERY_RESULTS)
  })

  it('returns a single MultiQueryResultItem for reexecute_single_result', () => {
    const result = invokeMock<MultiQueryResultItem>('reexecute_single_result', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        sql: 'SELECT id, name FROM users',
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    })

    expect(result).toEqual(EXPECTED_REEXECUTE_USERS_RESULT)
  })

  it('reexecute_single_result uses the provided sql in sourceSql', () => {
    const result = invokeMock<MultiQueryResultItem>('reexecute_single_result', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        resultIndex: 1,
        sql: 'SELECT product_id FROM products',
        rowLimit: CUSTOM_ROW_LIMIT,
      },
    })

    expect(result.sourceSql).toBe('SELECT product_id FROM products')
  })

  it('execute_query returns a windowed response (first window, never the full result)', () => {
    const result = invokeMock<
      Record<string, unknown> & { firstWindow: { rows: unknown[][]; baseIndices: number[] } }
    >('execute_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: 'tab-w',
        sql: 'SELECT * FROM large_result',
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    })

    expect('rows' in result).toBe(false)
    expect(result.totalRows).toBe(LARGE_RESULT_TOTAL_ROWS)
    expect(result.viewRowCount).toBe(LARGE_RESULT_TOTAL_ROWS)
    expect(result.viewVersion).toBe(1)
    expect(result.truncated).toBe(false)
    expect(result.firstWindow.rows).toEqual(EXPECTED_LARGE_RESULT_FIRST_WINDOW_ROWS)
    expect(result.firstWindow.baseIndices).toEqual(EXPECTED_FIRST_WINDOW_BASE_INDICES)
  })

  it('serves a result window from the requested offset', () => {
    const queryId = executeWindowedUsersQuery()

    const fetchedWindow = invokeMock<{ offset: number; rows: unknown[][]; baseIndices: number[] }>(
      'fetch_result_window',
      {
        payload: {
          ...WINDOWED_USERS_SLOT,
          queryId: queryId,
          viewVersion: 1,
          offset: TAIL_WINDOW_OFFSET,
          limit: LARGE_WINDOW_REQUEST_LIMIT,
        },
      }
    )
    expect(fetchedWindow.offset).toBe(TAIL_WINDOW_OFFSET)
    expect(fetchedWindow.baseIndices).toEqual(EXPECTED_TAIL_WINDOW_BASE_INDICES)
  })

  it('applies a sort view spec and bumps the view version', () => {
    const queryId = executeWindowedUsersQuery()

    const sorted = sortWindowedUsersByName(queryId)

    expect(sorted.viewVersion).toBe(SECOND_VIEW_VERSION)
    expect(sorted.firstWindow.rows.map((row) => row[1])).toEqual(EXPECTED_SORTED_USER_NAMES)
  })

  it('refuses superseded view specs, stale windows and unknown sort columns', () => {
    const queryId = executeWindowedUsersQuery()
    sortWindowedUsersByName(queryId)

    expect(() =>
      playwrightIpcMockHandler('set_result_view', {
        payload: {
          ...WINDOWED_USERS_SLOT,
          queryId: queryId,
          baseViewVersion: 1,
          viewSpec: { sort: null, filters: [] },
        },
      })
    ).toThrow('view_superseded: current=2')
    expect(() =>
      playwrightIpcMockHandler('fetch_result_window', {
        payload: {
          ...WINDOWED_USERS_SLOT,
          queryId: queryId,
          viewVersion: 1,
          offset: 0,
          limit: SMALL_WINDOW_REQUEST_LIMIT,
        },
      })
    ).toThrow(/^view_stale:/)
    expect(() =>
      playwrightIpcMockHandler('set_result_view', {
        payload: {
          ...WINDOWED_USERS_SLOT,
          queryId: queryId,
          baseViewVersion: SECOND_VIEW_VERSION,
          viewSpec: { sort: { column: 'missing', direction: 'asc' }, filters: [] },
        },
      })
    ).toThrow(/missing/)
  })

  it('applies filters on top of the current view and ignores unknown filter columns', () => {
    const queryId = executeWindowedUsersQuery()
    sortWindowedUsersByName(queryId)

    const filtered = invokeMock<{ viewRowCount: number; totalRows: number }>('set_result_view', {
      payload: {
        ...WINDOWED_USERS_SLOT,
        queryId: queryId,
        baseViewVersion: SECOND_VIEW_VERSION,
        viewSpec: {
          sort: null,
          filters: [
            { column: 'status', operator: '==', value: 'active' },
            { column: 'gone', operator: '==', value: 'x' },
          ],
        },
      },
    })
    expect(filtered).toMatchObject(EXPECTED_FILTERED_USER_COUNTS)
  })

  it('tombstones removed rows and serves rows by base index', () => {
    const slot = { connectionId: TEST_CONNECTION_ID, tabId: 'tab-d', resultIndex: 0 }
    const { queryId } = invokeMock<{ queryId: string }>('execute_query', {
      payload: {
        ...slot,
        sql: 'SELECT * FROM users',
      },
    })

    const removed = playwrightIpcMockHandler('remove_result_rows', {
      payload: {
        ...slot,
        queryId: queryId,
        baseViewVersion: 1,
        baseIndices: REMOVED_ROW_BASE_INDICES,
      },
    })
    expect(removed).toEqual(EXPECTED_REMOVED_ROWS_RESPONSE)

    expect(() =>
      playwrightIpcMockHandler('fetch_result_window', {
        payload: {
          ...slot,
          queryId: 'other-query',
          viewVersion: SECOND_VIEW_VERSION,
          offset: 0,
          limit: SMALL_WINDOW_REQUEST_LIMIT,
        },
      })
    ).toThrow(/Results were refreshed/)
    expect(() =>
      playwrightIpcMockHandler('fetch_result_window', {
        payload: {
          ...slot,
          tabId: 'no-such-tab',
          queryId: queryId,
          viewVersion: 1,
          offset: 0,
          limit: 1,
        },
      })
    ).toThrow(/^results_expired/)
  })

  it('serves a truncated CALL fixture with the call blocked reason', () => {
    const result = invokeMock<{ results: Array<Record<string, unknown>> }>('execute_call_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: 'tab-c',
        sql: 'CALL sp_truncated_call()',
      },
    })
    expect(result.results[0]).toMatchObject(EXPECTED_TRUNCATED_CALL_RESULT)
  })
})
