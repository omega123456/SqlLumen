import { firstWindowFor, ID_INT_COLUMNS } from '../helpers/query-test-utils'

export const DEFAULT_ROW_LIMIT = 1000
export const MEDIUM_ROW_LIMIT = 500
export const SMALL_ROW_LIMIT = 250
export const WINDOW_OFFSET = 500
export const WINDOW_LIMIT = 500
export const SET_VIEW_BASE_VERSION = 3
export const FETCH_WINDOW_VIEW_VERSION = 2
export const REMOVE_ROWS_BASE_VERSION = 5

export const USERS_TABLE_INFO = {
  name: 'users',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  rowCount: 10,
  dataSize: 1024,
}

export const SCHEMA_METADATA_RESPONSE = {
  databases: ['mydb'],
  tables: { mydb: [USERS_TABLE_INFO] },
  columns: { 'mydb.users': ID_INT_COLUMNS },
  routines: {},
}

export const MULTI_QUERY_RESPONSE = {
  results: [
    {
      queryId: 'mq1',
      sourceSql: 'SELECT 1',
      columns: ID_INT_COLUMNS,
      totalRows: 1,
      executionTimeMs: 5,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),
      autoLimitApplied: false,
      error: null,
      reExecutable: true,
    },
  ],
}

export const CALL_QUERY_RESPONSE = {
  results: [
    {
      queryId: 'cq1',
      sourceSql: 'CALL sp_test()',
      columns: ID_INT_COLUMNS,
      totalRows: 1,
      executionTimeMs: 10,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),
      autoLimitApplied: false,
      error: null,
      reExecutable: false,
    },
  ],
}

export const REEXECUTE_SINGLE_RESPONSE = {
  queryId: 'rq1',
  sourceSql: 'SELECT 1',
  columns: ID_INT_COLUMNS,
  totalRows: 1,
  executionTimeMs: 3,
  affectedRows: 0,
  firstWindow: firstWindowFor([[1]]),
  autoLimitApplied: false,
  error: null,
  reExecutable: true,
}

export const SET_RESULT_VIEW_RESPONSE = {
  viewVersion: 4,
  viewRowCount: 2,
  totalRows: 3,
  firstWindow: { offset: 0, rows: [[2], [1]], baseIndices: [1, 0] },
}
