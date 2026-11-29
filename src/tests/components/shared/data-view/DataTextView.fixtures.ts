import type { ColumnMeta } from '../../../../types/schema'

export const TEXT_VIEW_COLUMNS: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'name', dataType: 'VARCHAR' },
  { name: 'email', dataType: 'VARCHAR' },
]

export const TEXT_VIEW_ROWS: unknown[][] = [
  [1, 'Alice', 'alice@example.com'],
  [2, 'Bob', null],
  [3, 'Charlie', 'charlie@example.com'],
]

export const EXPECTED_CAPPED_FETCH_WINDOWS = [
  { offset: 0, limit: 2000 },
  { offset: 2000, limit: 2000 },
  { offset: 4000, limit: 1000 },
]
