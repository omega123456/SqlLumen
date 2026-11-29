import type {
  ColumnMeta,
  FilterCondition,
  ResultWindow,
  SetResultViewResult,
} from '../../../types/schema'

export const USERS_TABLE_KEY = 'testdb.users'
export const CREATED_AT_COLUMN_INDEX = 2
export const CHANGE_ROW_LIMIT_VALUE = 500
export const FLUSH_MICROTASK_TICKS = 5

export const AMBIGUOUS_PK_ROWS = [[1, 'Alice', 2]]
export const JOINED_SELECT_STAR_ROWS = [[1, 'Alice', 'alice@test.com', 101, 1, '99.95']]
export const JOINED_ALIASED_ROWS = [[1, 'Alice', 'alice@test.com', 101, '99.95']]
export const JOINED_CREATED_AT_ROWS = [
  [1, 'Alice', '2025-01-01 12:00:00', 101, '2025-01-02 09:30:00'],
]
export const ORDERS_ID_ONLY_ROWS = [[101]]
export const EXPRESSION_COUNT_WITH_NAME_ROWS = [[5, 'Alice']]
export const EXPRESSION_COUNT_ONLY_ROWS = [[5]]

export const DML_EXECUTION_TIME_MS = 5
export const DML_AFFECTED_ROWS = 3

export const PEOPLE_COLUMNS: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'name', dataType: 'VARCHAR' },
  { name: 'age', dataType: 'INT' },
]

export const PEOPLE_ROWS: unknown[][] = [
  [1, 'Alice', 30],
  [2, 'Bob', 25],
  [3, 'Charlie', 35],
]

export const PEOPLE_TOTAL_ROWS = 3
export const PEOPLE_FILTERED_ROW_COUNT = 2
export const VIEW_VERSION_2 = 2
export const VIEW_VERSION_3 = 3
export const VIEW_VERSION_4 = 4
export const STALE_REPLACEMENT_VIEW_VERSION = 9
export const OUT_OF_RANGE_RESULT_INDEX = 5
export const LARGE_VIEW_ROW_COUNT = 3000
export const UNLOADED_VISIBLE_RANGE: [number, number] = [3, 3]

export const PEOPLE_FILTER_A: FilterCondition[] = [{ column: 'age', operator: '>', value: '26' }]
export const PEOPLE_BASE_INDICES_ALL = [0, 1, 2]
export const PEOPLE_FILTERED_ROWS = [PEOPLE_ROWS[0], PEOPLE_ROWS[2]]
export const PEOPLE_FILTERED_BASE_INDICES = [0, 2]
export const PEOPLE_CHARLIE_ONLY_ROWS = [PEOPLE_ROWS[2]]
export const PEOPLE_CHARLIE_BASE_INDICES = [2]
export const PEOPLE_REVERSED_ROWS = [PEOPLE_ROWS[2], PEOPLE_ROWS[1], PEOPLE_ROWS[0]]
export const PEOPLE_REVERSED_BASE_INDICES = [2, 1, 0]
export const PEOPLE_DESC_AFTER_TOMBSTONE_ROWS = [PEOPLE_ROWS[2], PEOPLE_ROWS[0]]
export const PEOPLE_DESC_AFTER_TOMBSTONE_BASE_INDICES = [2, 0]

export function peopleWindowOf(rows: unknown[][], baseIndices: number[]): ResultWindow {
  return { offset: 0, rows: rows, baseIndices: baseIndices }
}

export function peopleViewResponse(
  viewVersion: number,
  rows: unknown[][],
  baseIndices: number[]
): SetResultViewResult {
  return {
    viewVersion: viewVersion,
    viewRowCount: rows.length,
    totalRows: PEOPLE_ROWS.length,
    firstWindow: peopleWindowOf(rows, baseIndices),
  }
}

export const PEOPLE_SERVER_MOVED_WINDOW = {
  offset: 0,
  rows: [PEOPLE_ROWS[1]],
  baseIndices: [1],
  viewRowCount: 1,
  viewVersion: 4,
}

export const PEOPLE_TOMBSTONE_WINDOW = {
  offset: 0,
  rows: PEOPLE_DESC_AFTER_TOMBSTONE_ROWS,
  baseIndices: PEOPLE_DESC_AFTER_TOMBSTONE_BASE_INDICES,
  viewRowCount: 2,
  viewVersion: 3,
}

export const WINDOWED_TAB_ID = 'tab-win'
export const WINDOWED_COLUMNS: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'name', dataType: 'VARCHAR' },
]
export const WINDOWED_FILTERS: FilterCondition[] = [
  { column: 'name', operator: 'LIKE', value: '%a%' },
  { column: 'gone', operator: '==', value: '1' },
]
export const WINDOWED_EXPECTED_SPEC = {
  sort: { column: 'name', direction: 'desc' as const },
  filters: WINDOWED_FILTERS,
}
export const WINDOWED_INITIAL_VIEW_VERSION = 4
export const WINDOWED_TOTAL_ROWS = 3
export const WINDOWED_VIEW_ROW_COUNT = 2
export const WINDOWED_ROWS_AFTER_INSERT = 4
export const CLONE_INSERTED_ROW_ID = 9
export const ROW_LIMIT_50 = 50
export const ROW_LIMIT_25 = 25
export const ROW_LIMIT_10 = 10

export const RERUN_WINDOW_ROWS = [
  [2, 'Dana'],
  [1, 'Ada'],
]
export const RERUN_WINDOW_BASE_INDICES = [1, 0]

export const SEEDED_SORTED_WINDOW_ROWS = [
  [3, 'Dana'],
  [1, 'Ada'],
]
export const SEEDED_SORTED_BASE_INDICES = [2, 0]

export const EXPECTED_PATCHED_WINDOW_ROWS = [
  [3, 'Dana'],
  [1, 'Zed'],
]
