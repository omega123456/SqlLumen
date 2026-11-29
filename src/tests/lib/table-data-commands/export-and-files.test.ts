import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import {
  exportTableData,
  fetchBlobValue,
  readFileBytes,
  writeFileBytes,
} from '../../../lib/table-data-commands'
import type { FilterCondition } from '../../../types/schema'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { CSV_EXPORT_PATH, setUpTableDataCommandsTest, payloadOf } from './test-helpers'

beforeEach(() => {
  setUpTableDataCommandsTest()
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
    const args = ipc.calls<{ path: string }>('read_file_bytes')[0]
    expect(args.path).toBe('/tmp/photo.png')
  })

  it('writeFileBytes invokes write_file_bytes with path and base64', async () => {
    ipc.override('write_file_bytes', () => undefined)
    await writeFileBytes('/tmp/out.bin', 'aGk=')
    const args = ipc.requirePayload<{ path: string; base64: string }>('write_file_bytes')
    expect(args.path).toBe('/tmp/out.bin')
    expect(args.base64).toBe('aGk=')
  })
})
