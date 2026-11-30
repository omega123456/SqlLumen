import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../../helpers/test-constants'
import type { RowRange } from '../../../../../components/shared/glide/grid-row-source'

export const READ_ONLY_ROWS = [
  [1, 'Ada'],
  [2, 'Bob'],
]
export const ROWS_WITH_MISSING_NAME = [
  [1, 'Ada'],
  [2, undefined],
]
export const UNLOADED_ROW_INDEX = 5
export const BOTH_ROWS_RANGE: RowRange = [0, 2]
export const ROWS_WITH_DRAFT_COUNT = 3
export const DRAFT_ROW_INDEX = 2
export const SECOND_ROW_THROUGH_DRAFT_RANGE: RowRange = [1, 3]
export const ID_AND_NAME_BINDINGS = new Map([
  [0, 'id'],
  [1, 'name'],
])

export const AUTO_SIZE_ROW_COUNT = 150
export const UNSAMPLED_LONG_ROW_INDEX = 120
export const LONG_CELL_LENGTH = 200

export const CHECKED_MARKER_RANGES: Array<[number, number]> = [
  [0, 1],
  [1, 5],
  [7, 9],
]
export const CHECKED_VIEW_RANGES = [
  [0, 1],
  [1, 2],
]
export const STORED_CHECKED_RANGES: Array<[number, number]> = [[0, 2]]

export const READ_ONLY_SELECTION_SYNC_DELAY_MS = 75

export const NAME_SORT_VIEW_REQUESTS = [
  {
    connectionId: TEST_CONNECTION_ID,
    tabId: TEST_TAB_ID,
    resultIndex: 0,
    queryId: 'q-grid',
    baseViewVersion: 0,
    viewSpec: { sort: { column: 'name', direction: 'desc' }, filters: [] },
  },
  {
    connectionId: TEST_CONNECTION_ID,
    tabId: TEST_TAB_ID,
    resultIndex: 0,
    queryId: 'q-grid',
    baseViewVersion: 0,
    viewSpec: { sort: null, filters: [] },
  },
]

export const ADA_ROW_SAVE = {
  connectionId: TEST_CONNECTION_ID,
  database: 'db',
  table: 'people',
  primaryKeyColumns: ['name'],
  originalPrimaryKeyValues: { name: 'Ada' },
  updatedValues: { name: 'Ada' },
}

export const LOOKUP_ROWS = [
  [1, 5],
  [2, 6],
]
export const APPLIED_ROLE_ID = 9
export const LOOKUP_DIRTY_ROW_SAVE = {
  connectionId: TEST_CONNECTION_ID,
  database: 'appdb',
  table: 'users',
  primaryKeyColumns: ['id'],
  originalPrimaryKeyValues: { id: 2 },
  updatedValues: { role_id: 8 },
}

export const BLOB_ROWS = [
  [1, 'SGVsbG8='],
  [2, null],
]
export const NULL_BLOB_ROW = { col_0: 2, col_1: null, __rowIdx: 1 }
export const FIRST_LOOKUP_ROW = { __rowIdx: 0, __baseIdx: 0, col_0: 1, col_1: 5 }
export const DIRTY_LOOKUP_EDIT_STATE = {
  rowKey: { id: 2 },
  originalValues: { id: 2, role_id: 6 },
  currentValues: { id: 2, role_id: 8 },
  modifiedColumns: new Set(['role_id']),
  isNewRow: false,
}
export const EXPECTED_DRAFT_GRID_ROW = {
  __rowIdx: DRAFT_ROW_INDEX,
  __baseIdx: -1,
  col_1: 'Edited draft',
}
export const OUT_OF_BOUNDS_CELL_POSITION = { rowIdx: 99, idx: 99 }
