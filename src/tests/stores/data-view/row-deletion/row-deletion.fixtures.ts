import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../../helpers/test-constants'

export const DELETE_QUERY_ID = 'q-del'

export const INITIAL_ROW_COUNT = 3
export const DELETED_TWO_ROWS_COUNT = 2
export const SECOND_ROW_ID = 2
export const THIRD_ROW_ID = 3
export const NEXT_VIEW_VERSION = 2
export const CONCURRENT_SORT_VIEW_VERSION = 3
export const SUPERSEDED_VIEW_VERSION = 5
export const RETRIED_VIEW_VERSION = 6
export const DOUBLE_SUPERSEDED_VIEW_VERSION = 9
export const SECOND_DELETE_CALL_NUMBER = 2
export const PROGRESS_THRESHOLD_MS = 1000

export const DELETION_ROWS = [
  [1, 'a'],
  [2, 'b'],
  [3, 'c'],
]

export const FIRST_AND_THIRD_RANGES: [number, number][] = [
  [0, 1],
  [2, 3],
]

export const ALL_THREE_ROWS_RANGE: [number, number][] = [[0, 3]]

export const SORTED_BASE_INDICES = [2, 0, 1]

export const SORTED_FIRST_ROW = [[3, 'c']]

export const SORTED_WINDOW_RESPONSE = {
  offset: 0,
  rows: [
    [3, 'c'],
    [1, 'a'],
    [2, 'b'],
  ],
  baseIndices: [2, 0, 1],
  viewRowCount: 3,
  viewVersion: 1,
}

export const EXPECTED_DELETE_FIRST_AND_THIRD_PRIMARY_KEYS = [
  {
    database: TEST_DATABASE,
    table: 'users',
    primaryKeyColumns: ['id'],
    primaryKeyValues: { id: 1 },
  },
  {
    database: TEST_DATABASE,
    table: 'users',
    primaryKeyColumns: ['id'],
    primaryKeyValues: { id: 3 },
  },
]

export const EXPECTED_REMOVE_FIRST_AND_THIRD_PAYLOAD = {
  connectionId: TEST_CONNECTION_ID,
  tabId: 'tab-del',
  resultIndex: 0,
  queryId: DELETE_QUERY_ID,
  baseViewVersion: 1,
  baseIndices: [0, 2],
}

export const EXPECTED_SUPERSEDED_RETRY_VERSIONS = [1, 5]
export const EXPECTED_DOUBLE_SUPERSEDED_VERSIONS = [1, 9]
