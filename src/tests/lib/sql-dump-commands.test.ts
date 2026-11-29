import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  listExportableObjects,
  startSqlDump,
  getDumpProgress,
  startSqlImport,
  getImportProgress,
  cancelImport,
} from '../../lib/sql-dump-commands'
import type {
  ExportableDatabase,
  DumpJobProgress,
  ImportJobProgress,
  StartDumpInput,
} from '../../lib/sql-dump-commands'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../helpers/test-constants'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('listExportableObjects', () => {
  it('calls invoke with correct command and returns databases', async () => {
    const mockResponse: ExportableDatabase[] = [
      {
        name: TEST_DATABASE,
        tables: [
          { name: 'users', objectType: 'table', estimatedRows: 100 },
          { name: 'orders', objectType: 'table', estimatedRows: 500 },
        ],
      },
    ]
    ipc.override('list_exportable_objects', () => mockResponse)

    const result = await listExportableObjects(TEST_CONNECTION_ID)
    expect(ipc.calls('list_exportable_objects')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
    expect(result).toEqual(mockResponse)
  })
})

describe('startSqlDump', () => {
  it('calls invoke with correct command and selected-object entries', async () => {
    const input: StartDumpInput = {
      connectionId: TEST_CONNECTION_ID,
      filePath: '/tmp/dump.sql',
      databases: [TEST_DATABASE],
      tables: {
        testdb: [
          { name: 'users', objectType: 'table' },
          { name: 'orders', objectType: 'table' },
          { name: 'user_stats', objectType: 'view' },
        ],
      },
      options: {
        includeStructure: true,
        includeData: true,
        includeDrop: false,
        useTransaction: true,
      },
    }
    ipc.override('start_sql_dump', () => 'job-123')

    const jobId = await startSqlDump(input)
    expect(ipc.calls('start_sql_dump')).toEqual([{ input }])
    expect(jobId).toBe('job-123')

    const sentInput = (ipc.calls('start_sql_dump')[0] as Record<string, unknown>)
      .input as StartDumpInput
    expect(sentInput.tables.testdb).toEqual(input.tables.testdb)
  })
})

describe('getDumpProgress', () => {
  it('calls invoke with correct command and returns progress', async () => {
    const mockProgress: DumpJobProgress = {
      jobId: 'job-123',
      status: 'running',
      tablesTotal: 5,
      tablesDone: 2,
      currentTable: 'orders',
      bytesWritten: 1024,
      rowsExported: 2000,
      errorMessage: null,
      cancelRequested: false,
    }
    ipc.override('get_dump_progress', () => mockProgress)

    const result = await getDumpProgress('job-123')
    expect(ipc.calls('get_dump_progress')).toEqual([{ jobId: 'job-123' }])
    expect(result).toEqual(mockProgress)
    expect(result.status).toBe('running')
  })
})

describe('startSqlImport', () => {
  it('calls invoke with correct command and parameters', async () => {
    ipc.override('start_sql_import', () => 'import-job-456')

    const jobId = await startSqlImport(TEST_CONNECTION_ID, '/tmp/import.sql', true)
    expect(ipc.calls('start_sql_import')).toEqual([
      {
        input: { connectionId: TEST_CONNECTION_ID, filePath: '/tmp/import.sql', stopOnError: true },
      },
    ])
    expect(jobId).toBe('import-job-456')
  })
})

describe('getImportProgress', () => {
  it('calls invoke with correct command and returns progress', async () => {
    const mockProgress: ImportJobProgress = {
      jobId: 'import-job-456',
      status: 'completed',
      statementsTotal: 100,
      statementsDone: 100,
      errors: [],
      stopOnError: false,
      cancelRequested: false,
    }
    ipc.override('get_import_progress', () => mockProgress)

    const result = await getImportProgress('import-job-456')
    expect(ipc.calls('get_import_progress')).toEqual([{ jobId: 'import-job-456' }])
    expect(result).toEqual(mockProgress)
    expect(result.status).toBe('completed')
  })
})

describe('cancelImport', () => {
  it('calls invoke with correct command', async () => {
    ipc.override('cancel_import', () => undefined)

    await cancelImport('import-job-456')
    expect(ipc.calls('cancel_import')).toEqual([{ jobId: 'import-job-456' }])
  })
})
