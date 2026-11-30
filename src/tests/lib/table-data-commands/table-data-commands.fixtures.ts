import type { TableDataResponse } from '../../../types/schema'

export const DEFAULT_FETCH_PAGE_SIZE = 1000
export const MEDIUM_FETCH_PAGE_SIZE = 100
export const SMALL_FETCH_PAGE_SIZE = 50
export const SECOND_ROW_ID = 2

export const DEFAULT_FETCH_RESPONSE: TableDataResponse = {
  columns: [
    {
      name: 'id',
      dataType: 'INT',
      isBooleanAlias: false,
      isNullable: false,
      isPrimaryKey: true,
      isUniqueKey: false,
      hasDefault: false,
      columnDefault: null,
      isBinary: false,
      isAutoIncrement: true,
    },
  ],
  rows: [[1], [SECOND_ROW_ID]],
  currentPage: 1,
  pageSize: DEFAULT_FETCH_PAGE_SIZE,
  primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
  executionTimeMs: 10,
}

export const ENUM_FETCH_RESPONSE: TableDataResponse = {
  columns: [
    {
      name: 'status',
      dataType: 'ENUM',
      isBooleanAlias: false,
      enumValues: ['active', 'disabled'],
      isNullable: true,
      isPrimaryKey: false,
      isUniqueKey: false,
      hasDefault: false,
      columnDefault: null,
      isBinary: false,
      isAutoIncrement: false,
    },
  ],
  rows: [['active']],
  currentPage: 1,
  pageSize: DEFAULT_FETCH_PAGE_SIZE,
  primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
  executionTimeMs: 10,
}

export const SET_FETCH_RESPONSE: TableDataResponse = {
  columns: [
    {
      name: 'flags',
      dataType: 'SET',
      isBooleanAlias: false,
      setValues: ['alpha', 'beta', 'gamma'],
      isNullable: true,
      isPrimaryKey: false,
      isUniqueKey: false,
      hasDefault: false,
      columnDefault: null,
      isBinary: false,
      isAutoIncrement: false,
    },
  ],
  rows: [['alpha,gamma']],
  currentPage: 1,
  pageSize: DEFAULT_FETCH_PAGE_SIZE,
  primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
  executionTimeMs: 10,
}

export const SAMPLE_BLOB_RESPONSE = {
  base64: 'aGk=',
  byteLength: 2,
  tooLarge: false,
}
