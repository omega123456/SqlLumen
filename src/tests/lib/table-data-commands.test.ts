import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  fetchTableData,
  updateTableRow,
  insertTableRow,
  deleteTableRow,
  exportTableData,
  fetchBlobValue,
  readFileBytes,
  writeFileBytes,
} from '../../lib/table-data-commands'
import type { FilterCondition, PrimaryKeyInfo, TableDataResponse } from '../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../helpers/test-constants'

const SECOND_ROW_ID = 2
const INSERTED_ROW_ID = 3
const CSV_EXPORT_PATH = '/tmp/export.csv'

const DEFAULT_FETCH_RESPONSE: TableDataResponse = {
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
  pageSize: 1000,
  primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
  executionTimeMs: 10,
}

const DEFAULT_INSERT_RESPONSE = [
  ['id', INSERTED_ROW_ID],
  ['name', 'Charlie'],
]

beforeEach(() => {
  ipc.override('fetch_table_data', () => DEFAULT_FETCH_RESPONSE)
  ipc.override('update_table_row', () => null)
  ipc.override('insert_table_row', () => DEFAULT_INSERT_RESPONSE)
  ipc.override('delete_table_row', () => null)
  ipc.override('export_table_data', () => null)
})

function payloadOf(call: unknown): Record<string, unknown> {
  return (call as { payload: Record<string, unknown> }).payload
}

describe('fetchTableData', () => {
  it('invokes fetch_table_data and returns response', async () => {
    const result = await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
    })
    expect(result.columns).toEqual(DEFAULT_FETCH_RESPONSE.columns)
    expect(result.rows).toEqual([[1], [SECOND_ROW_ID]])
    expect(result.primaryKey?.keyColumns).toEqual(['id'])
    expect(ipc.payloads('fetch_table_data')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        database: 'mydb',
        table: 'users',
        page: 1,
        pageSize: 1000,
      }),
    ])
  })

  it('invokes with sort and filter params', async () => {
    const filterModel: FilterCondition[] = [{ column: 'name', operator: 'LIKE', value: '%Alice%' }]

    await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 50,
      sortColumn: 'id',
      sortDirection: 'asc',
      filterModel: filterModel,
    })
    expect(ipc.payloads('fetch_table_data')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        database: 'mydb',
        table: 'users',
        page: 1,
        pageSize: 50,
        sortColumn: 'id',
        sortDirection: 'asc',
        filterModel: filterModel,
      }),
    ])
  })

  it('maps filter conditions to backend format', async () => {
    const filterModel: FilterCondition[] = [{ column: 'name', operator: '==', value: 'Alice' }]

    await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
      filterModel: filterModel,
    })

    expect(ipc.payloads('fetch_table_data')).toEqual([
      expect.objectContaining({
        tabId: TEST_TAB_ID,
        filterModel: [{ column: 'name', operator: '==', value: 'Alice' }],
      }),
    ])
  })

  it('sends multiple filter conditions including same column', async () => {
    const filterModel: FilterCondition[] = [
      { column: 'price', operator: '>', value: '10' },
      { column: 'price', operator: '<', value: '100' },
    ]

    await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'events',
      page: 1,
      pageSize: 100,
      filterModel: filterModel,
    })

    const capturedArgs = payloadOf(ipc.calls('fetch_table_data')[0])
    expect(capturedArgs.filterModel).toEqual([
      { column: 'price', operator: '>', value: '10' },
      { column: 'price', operator: '<', value: '100' },
    ])
  })

  it('preserves enumValues from fetch_table_data responses', async () => {
    ipc.override('fetch_table_data', () => ({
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
      pageSize: 1000,
      primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
      executionTimeMs: 10,
    }))

    const result = await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
    })

    expect(result.columns[0].enumValues).toEqual(['active', 'disabled'])
  })

  it('preserves setValues from fetch_table_data responses', async () => {
    ipc.override('fetch_table_data', () => ({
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
      pageSize: 1000,
      primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
      executionTimeMs: 10,
    }))

    const result = await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
    })

    expect(result.columns[0].setValues).toEqual(['alpha', 'beta', 'gamma'])
  })
})

describe('updateTableRow', () => {
  it('invokes update_table_row with correct params', async () => {
    await updateTableRow({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      primaryKeyColumns: ['id'],
      originalPrimaryKeyValues: { id: 1 },
      updatedValues: { name: 'Updated' },
    })

    expect(ipc.payloads('update_table_row')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        database: 'mydb',
        table: 'users',
        primaryKeyColumns: ['id'],
        originalPrimaryKeyValues: { id: 1 },
        updatedValues: { name: 'Updated' },
      },
    ])
  })
})

describe('insertTableRow', () => {
  it('invokes insert_table_row and returns result', async () => {
    const pkInfo: PrimaryKeyInfo = {
      keyColumns: ['id'],
      hasAutoIncrement: true,
      isUniqueKeyFallback: false,
    }

    const result = await insertTableRow({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      values: { name: 'Charlie' },
      primaryKeyInfo: pkInfo,
    })

    expect(result).toEqual(DEFAULT_INSERT_RESPONSE)
    expect(ipc.payloads('insert_table_row')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        database: 'mydb',
        table: 'users',
        values: { name: 'Charlie' },
      }),
    ])
  })
})

describe('deleteTableRow', () => {
  it('invokes delete_table_row with correct params', async () => {
    await deleteTableRow({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      primaryKeyColumns: ['id'],
      primaryKeyValues: { id: 1 },
    })

    expect(ipc.payloads('delete_table_row')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        database: 'mydb',
        table: 'users',
        primaryKeyColumns: ['id'],
        primaryKeyValues: { id: 1 },
      }),
    ])
  })
})

describe('exportTableData', () => {
  it('invokes export_table_data with correct params', async () => {
    await exportTableData({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      format: 'csv',
      filePath: CSV_EXPORT_PATH,
      includeHeaders: true,
      tableNameForSql: 'users',
    })

    expect(ipc.payloads('export_table_data')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        format: 'csv',
        filePath: CSV_EXPORT_PATH,
        includeHeaders: true,
        tableNameForSql: 'users',
      }),
    ])
  })

  it('passes filter and sort params for export', async () => {
    const filterModel: FilterCondition[] = [{ column: 'status', operator: '==', value: 'active' }]

    await exportTableData({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      format: 'json',
      filePath: '/tmp/export.json',
      includeHeaders: false,
      tableNameForSql: 'users',
      filterModel: filterModel,
      sortColumn: 'name',
      sortDirection: 'desc',
    })

    const capturedArgs = payloadOf(ipc.calls('export_table_data')[0])
    expect(capturedArgs.sortColumn).toBe('name')
    expect(capturedArgs.sortDirection).toBe('desc')
    expect(capturedArgs.filterModel).toEqual([
      { column: 'status', operator: '==', value: 'active' },
    ])
  })

  it('maps sql-insert format to sql for the backend', async () => {
    await exportTableData({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      format: 'sql-insert',
      filePath: '/tmp/export.sql',
      includeHeaders: true,
      tableNameForSql: 'users',
    })

    const capturedArgs = payloadOf(ipc.calls('export_table_data')[0])
    expect(capturedArgs.format).toBe('sql')
  })

  it('passes through non-sql-insert formats unchanged', async () => {
    await exportTableData({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      format: 'csv',
      filePath: CSV_EXPORT_PATH,
      includeHeaders: true,
      tableNameForSql: 'users',
    })

    const capturedArgs = payloadOf(ipc.calls('export_table_data')[0])
    expect(capturedArgs.format).toBe('csv')
  })
})

describe('fetchBlobValue', () => {
  it('invokes fetch_blob_value with ordered primary key pairs and returns the typed response', async () => {
    ipc.override('fetch_blob_value', () => ({
      base64: 'aGk=',
      byteLength: 2,
      tooLarge: false,
    }))

    const result = await fetchBlobValue({
      connectionId: TEST_CONNECTION_ID,
      database: 'db',
      table: 'photos',
      column: 'photo',
      primaryKeyPairs: [
        ['id', 1],
        ['version', 'v2'],
      ],
    })

    expect(result).toEqual({ base64: 'aGk=', byteLength: 2, tooLarge: false })

    expect(ipc.payloads('fetch_blob_value')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        database: 'db',
        table: 'photos',
        column: 'photo',
        primaryKeyPairs: [
          ['id', 1],
          ['version', 'v2'],
        ],
      },
    ])
  })
})

describe('readFileBytes / writeFileBytes', () => {
  it('readFileBytes invokes read_file_bytes and returns base64', async () => {
    ipc.override('read_file_bytes', () => 'aGk=')
    const result = await readFileBytes('/tmp/photo.png')
    expect(result).toBe('aGk=')
    const args = ipc.calls('read_file_bytes')[0] as Record<string, unknown>
    expect(args.path).toBe('/tmp/photo.png')
  })

  it('writeFileBytes invokes write_file_bytes with path and base64', async () => {
    ipc.override('write_file_bytes', () => undefined)
    await writeFileBytes('/tmp/out.bin', 'aGk=')
    const args = ipc.payloadOf<{ path: string; base64: string }>('write_file_bytes')!
    expect(args.path).toBe('/tmp/out.bin')
    expect(args.base64).toBe('aGk=')
  })
})
