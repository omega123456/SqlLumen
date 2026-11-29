import { makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import type { ForeignKeyInfo, PrimaryKeyInfo } from '../../../types/schema'

export const TEST_TABLE_DATABASE = 'mydb'
export const TEST_TABLE_NAME = 'users'
export const USERS_TABLE_KEY = 'mydb.users'
export const PAGE_ONE_QUERY_ID = 'table-page-1'
export const PAGE_TWO_QUERY_ID = 'table-page-2'

export const INITIAL_ROW_COUNT = 2
export const REPEAT_JUMP_NONCE = 2
export const SECOND_PAGE_NUMBER = 2
export const THIRD_PAGE_NUMBER = 3
export const CUSTOM_PAGE_SIZE = 500
export const INSERTED_CHARLIE_ID = 3
export const APPENDED_ROW_INDEX = 2
export const AFTER_APPEND_ROW_COUNT = 3
export const AFTER_APPEND_VIEW_VERSION = 2
export const AFTER_DELETE_VIEW_VERSION = 2
export const INACTIVE_EVICTION_MINUTES = 30

export const COLUMNS = [
  makeTableColumnMeta({ name: 'id', dataType: 'INT', isPrimaryKey: true, isAutoIncrement: true }),
  makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR', isNullable: true }),
]

export const PRIMARY_KEY: PrimaryKeyInfo = {
  keyColumns: ['id'],
  hasAutoIncrement: true,
  isUniqueKeyFallback: false,
}

export const ROWS = [
  [1, 'Alice'],
  [2, 'Bob'],
]

export const PAGE = { columns: COLUMNS, rows: ROWS, primaryKey: PRIMARY_KEY }

export const BOOLEAN_ALIAS_ROWS = [
  [1, true],
  [2, false],
]

export const NORMALIZED_BOOLEAN_ROWS = [
  [1, 1],
  [2, 0],
]

export const CHARLIE_ROW = [3, 'Charlie']
export const ROWS_WITH_CHARLIE = [...ROWS, CHARLIE_ROW]

export const APPEND_CHARLIE_RESPONSE = {
  baseIndex: 2,
  viewVersion: 2,
  viewRowCount: 3,
  totalRows: 3,
  window: { offset: 2, rows: [CHARLIE_ROW], baseIndices: [2] },
}

export const BINARY_PRIMARY_KEY_BYTES = new Uint8Array([1, 2])

export const RESIDENCY_WINDOW_RESPONSE = {
  offset: 0,
  rows: ROWS,
  baseIndices: [0, 1],
  viewRowCount: 2,
  viewVersion: 1,
}

export const FOREIGN_KEY_FIXTURES: ForeignKeyInfo[] = [
  {
    name: 'fk_simple',
    columnName: 'author_id',
    referencedDatabase: TEST_TABLE_DATABASE,
    referencedTable: 'authors',
    referencedColumn: 'id',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  },
  {
    name: 'fk_composite',
    columnName: 'org_id',
    referencedDatabase: TEST_TABLE_DATABASE,
    referencedTable: 'orgs',
    referencedColumn: 'id',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  },
  {
    name: 'fk_composite',
    columnName: 'dept_id',
    referencedDatabase: TEST_TABLE_DATABASE,
    referencedTable: 'orgs',
    referencedColumn: 'dept_id',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  },
]

export const EXPECTED_SIMPLE_FOREIGN_KEY = {
  columnName: 'author_id',
  referencedDatabase: TEST_TABLE_DATABASE,
  referencedTable: 'authors',
  referencedColumn: 'id',
  constraintName: 'fk_simple',
}
