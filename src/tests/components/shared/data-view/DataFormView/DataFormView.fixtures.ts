import type { ColumnMeta, RowEditState } from '../../../../../types/schema'

export const FORM_COLUMNS: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'name', dataType: 'VARCHAR' },
  { name: 'email', dataType: 'VARCHAR' },
]

export const FORM_ROWS: unknown[][] = [
  [1, 'Alice', 'alice@example.com'],
  [2, 'Bob', null],
  [3, 'Charlie', 'charlie@example.com'],
  [4, 'Dave', 'dave@example.com'],
  [5, null, 'eve@example.com'],
]

export const FORM_ROW_COUNT = 5
export const FORM_EXECUTION_TIME_MS = 10
export const THIRD_ROW_INDEX = 2
export const FOURTH_ROW_INDEX = 3
export const EMAIL_COLUMN_INDEX = 2

export const NAME_AND_EMAIL_EDITABLE = new Map<number, boolean>([
  [0, false],
  [1, true],
  [2, true],
])
export const ALL_COLUMNS_EDITABLE = new Map<number, boolean>([
  [0, true],
  [1, true],
  [2, true],
])
export const USERS_COLUMN_BINDINGS = new Map<number, string>([
  [0, 'id'],
  [1, 'name'],
  [2, 'email'],
])
export const JOINED_COLUMN_BINDINGS = new Map<number, string>([
  [1, 'id'],
  [2, 'name'],
])
export const JOINED_ROWS = [[100, 1, 'Alice']]

export const FAR_ROW_INDEX = 3499
export const FAR_VIEW_ROW_COUNT = 4000
export const UNFETCHABLE_ROW_INDEX = 3000
export const OTHER_SAVED_BASE_INDEX = 12
export const CLONE_DRAFT_ROW_INDEX = 5
export const FAR_ROW_WINDOW = {
  rows: [[3500, 'Far', 'far@example.com']],
  baseIndices: [FAR_ROW_INDEX],
  viewRowCount: FAR_VIEW_ROW_COUNT,
  viewVersion: 1,
}

export const NUMERIC_NAME = 42
export const NUMERIC_NAME_ROWS: unknown[][] = [[1, NUMERIC_NAME, 'alice@example.com']]

export const TEMPORAL_EDITABLE_COLUMNS = new Map<number, boolean>([
  [0, false],
  [1, true],
  [2, true],
  [3, true],
])
export const TEMPORAL_COLUMN_BINDINGS = new Map<number, string>([
  [0, 'id'],
  [1, 'created_at'],
  [2, 'birth_date'],
  [3, 'login_time'],
])

export const PAGED_ROWS = [
  [1, 'Alice'],
  [2, 'Bob'],
]
export const PAGED_PAGE_SIZE = 2
export const SECOND_PAGE = 2

export const ALIASED_ID_EDIT_STATE: RowEditState = {
  rowKey: { id: 1 },
  originalValues: { id: 1, name: 'Alice', email: 'alice@example.com' },
  currentValues: { id: 5, name: 'Alice', email: 'alice@example.com' },
  modifiedColumns: new Set(['id']),
  isNewRow: false,
}

export const JOINED_ID_EDIT_STATE: RowEditState = {
  rowKey: { id: 1 },
  originalValues: { id: 1, name: 'Alice' },
  currentValues: { id: 5, name: 'Alice' },
  modifiedColumns: new Set(['id']),
  isNewRow: false,
}
