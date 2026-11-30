import { secondsToMilliseconds } from 'date-fns'
import { firstWindowFor } from '../../helpers/query-test-utils'
import type { ViewRange } from '../../../lib/result-window-cache/window-registry'

export const DEFAULT_QUERY_TOTAL_ROWS = 3
export const DEFAULT_QUERY_ROWS = [[1], [2], [3]]
export const UNSORTED_ID_ROWS = [[3], [1], [2]]
export const ASCENDING_SORT_BASE_INDICES = [1, 2, 0]
export const BASE_ORDER_INDICES = [0, 1, 2]
export const SORTABLE_CHECKED_RANGES: ViewRange[] = [[0, 2]]
export const TWO_ID_ROWS = [[1], [2]]

export const ASCENDING_SORT_WINDOW = {
  offset: 0,
  rows: DEFAULT_QUERY_ROWS,
  baseIndices: ASCENDING_SORT_BASE_INDICES,
}
export const BASE_ORDER_WINDOW = {
  offset: 0,
  rows: UNSORTED_ID_ROWS,
  baseIndices: BASE_ORDER_INDICES,
}

export const RAISED_ROW_LIMIT = 500
export const MEDIUM_ROW_LIMIT = 250
export const SMALL_ROW_LIMIT = 100
export const LOWERED_ROW_LIMIT = 50
export const REEXECUTED_TOTAL_ROWS = 100

export const FRESH_EXECUTION_TIME_MS = 10
export const FAST_EXECUTION_TIME_MS = 5
export const REEXECUTE_EXECUTION_TIME_MS = 3
export const FRESH_TOTAL_TIME_MS = 45
export const SORT_PRESERVED_TOTAL_TIME_MS = 33
export const ROW_LIMIT_TOTAL_TIME_MS = 27
export const FIRST_STATEMENT_CURSOR = { lineNumber: 1, column: 10 }

export const EXPORT_BYTES_PER_ROW = 10
export const EXPORT_POLL_ROWS_WRITTEN = 1_500
export const EXPORT_COMPLETED_ROWS_WRITTEN = 250_000
export const EXCEL_SHEET_LIMIT_ROWS_WRITTEN = 1_048_575
export const INACTIVE_TAB_ROWS_WRITTEN = 42
export const RERUN_ROWS_WRITTEN = 9
export const FAILED_ROWS_WRITTEN = 3
export const CANCELLED_ROWS_WRITTEN = 10
export const POLLS_AFTER_COMPLETION = 3
export const POLLS_WHILE_RUNNING = 2

export const OUT_OF_RANGE_RESULT_INDEX = 5
export const NEGATIVE_RESULT_INDEX = -1

export const NEWER_REPLACEMENT_ROWS = [[777]]
export const REEXECUTED_PAGE_ROWS = [[42]]
export const SECOND_RESULT_ROWS = [[2]]
export const RESTORED_SECOND_RESULT_ROWS = [[22]]
export const SINGLE_ID_ROWS = [[1]]
export const RETRIED_REEXECUTE_ROWS = [[5]]
export const MULTI_QUERY_NAME_ROWS = [['Alice'], ['Bob']]
export const MULTI_QUERY_NAME_TOTAL_ROWS = 2
export const NAMES_RESULT_INDEX = 2

export const CACHE_TTL_ELAPSED_MS = secondsToMilliseconds(1)

export const MULTI_QUERY_RESULT = {
  results: [
    {
      queryId: 'mq1',
      sourceSql: 'SELECT 1',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: 1,
      executionTimeMs: 5,
      affectedRows: 0,
      firstWindow: firstWindowFor(SINGLE_ID_ROWS),
      autoLimitApplied: false,
      error: null,
      reExecutable: true,
    },
    {
      queryId: 'mq2',
      sourceSql: 'INSERT INTO t VALUES (1)',
      columns: [],
      totalRows: 0,
      executionTimeMs: 3,
      affectedRows: 1,
      firstWindow: firstWindowFor([]),
      autoLimitApplied: false,
      error: null,
      reExecutable: true,
    },
    {
      queryId: 'mq3',
      sourceSql: 'SELECT name FROM users',
      columns: [{ name: 'name', dataType: 'VARCHAR' }],
      totalRows: MULTI_QUERY_NAME_TOTAL_ROWS,
      executionTimeMs: 10,
      affectedRows: 0,
      firstWindow: firstWindowFor(MULTI_QUERY_NAME_ROWS),
      autoLimitApplied: false,
      error: null,
      reExecutable: true,
    },
  ],
}

export const MULTI_QUERY_RESULT_SUMMARIES = [
  { queryId: 'mq1', resultStatus: 'success' },
  { queryId: 'mq2', resultStatus: 'success' },
  { queryId: 'mq3', resultStatus: 'success' },
]
