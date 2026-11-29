import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  cancelResultExport,
  exportResults,
  getResultExportProgress,
  startResultExport,
} from '../../lib/export-commands'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../helpers/test-constants'

const CSV_EXPORT_PATH = '/tmp/export.csv'
const SQL_EXPORT_PATH = '/tmp/export.sql'
const STREAM_JOB_ID = 'job-42'
const THIRD_RESULT_INDEX = 2

beforeEach(() => {
  vi.clearAllMocks()
})

describe('exportResults', () => {
  it('calls invoke with correct command and parameters', async () => {
    const mockResponse = { bytesWritten: 2048, rowsExported: 10 }
    ipc.override('export_results', () => mockResponse)

    const result = await exportResults({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      options: {
        format: 'csv',
        filePath: CSV_EXPORT_PATH,
        includeHeaders: true,
      },
    })

    const args = ipc.requirePayload<Record<string, unknown>>('export_results')
    expect(args.connectionId).toBe(TEST_CONNECTION_ID)
    expect(args.tabId).toBe(TEST_TAB_ID)
    expect(args.options).toEqual({
      format: 'csv',
      filePath: CSV_EXPORT_PATH,
      includeHeaders: true,
    })
    expect(result).toEqual(mockResponse)
  })

  it('passes tableName for sql-insert format', async () => {
    const expectedResponse = { bytesWritten: 512, rowsExported: 5 }
    ipc.override('export_results', () => expectedResponse)

    const result = await exportResults({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      options: {
        format: 'sql-insert',
        filePath: SQL_EXPORT_PATH,
        includeHeaders: true,
        tableName: 'my_table',
      },
    })

    const args = ipc.requirePayload<Record<string, unknown>>('export_results')
    expect(args.options).toEqual({
      format: 'sql-insert',
      filePath: SQL_EXPORT_PATH,
      includeHeaders: true,
      tableName: 'my_table',
    })
    expect(result).toEqual(expectedResponse)
  })

  it('does not include resultIndex when omitted', async () => {
    ipc.override('export_results', () => ({ bytesWritten: 100, rowsExported: 1 }))

    await exportResults({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      options: {
        format: 'csv',
        filePath: CSV_EXPORT_PATH,
        includeHeaders: true,
      },
    })

    const args = ipc.requirePayload<Record<string, unknown>>('export_results')
    expect('resultIndex' in args).toBe(false)
  })

  it('includes resultIndex when provided', async () => {
    ipc.override('export_results', () => ({ bytesWritten: 100, rowsExported: 1 }))

    await exportResults({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      options: {
        format: 'csv',
        filePath: CSV_EXPORT_PATH,
        includeHeaders: true,
      },
      resultIndex: THIRD_RESULT_INDEX,
    })

    expect(ipc.payloadOf<Record<string, unknown>>('export_results')?.resultIndex).toBe(
      THIRD_RESULT_INDEX
    )
  })

  it('never sends rowIndices: the backend exports the current view', async () => {
    ipc.override('export_results', () => ({ bytesWritten: 100, rowsExported: 1 }))

    await exportResults({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      options: {
        format: 'csv',
        filePath: CSV_EXPORT_PATH,
        includeHeaders: true,
      },
      resultIndex: 0,
    })

    const args = ipc.requirePayload<Record<string, unknown>>('export_results')
    expect('rowIndices' in args).toBe(false)
  })
})

describe('streaming full export wrappers', () => {
  it('startResultExport sends the exact IPC arguments and returns the job id', async () => {
    ipc.override('start_result_export', () => STREAM_JOB_ID)

    const jobId = await startResultExport({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      resultIndex: THIRD_RESULT_INDEX,
      queryId: 'q-1',
      format: 'sql-insert',
      filePath: '/tmp/all.sql',
      includeHeaders: false,
      tableName: 'people',
    })

    expect(jobId).toBe(STREAM_JOB_ID)
    expect(ipc.payloads('start_result_export')[0]).toEqual({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      resultIndex: THIRD_RESULT_INDEX,
      queryId: 'q-1',
      format: 'sql-insert',
      filePath: '/tmp/all.sql',
      includeHeaders: false,
      tableName: 'people',
    })
  })

  it('startResultExport sends a null table name when none is given', async () => {
    await startResultExport({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      resultIndex: 0,
      queryId: 'q-1',
      format: 'csv',
      filePath: '/tmp/all.csv',
      includeHeaders: true,
    })
    expect(ipc.payloadOf<Record<string, unknown>>('start_result_export')?.tableName).toBeNull()
  })

  it('getResultExportProgress returns the job progress', async () => {
    const progress = {
      status: 'completed',
      rowsWritten: 10,
      bytesWritten: 100,
      elapsedMs: 5,
      stoppedAtSheetLimit: true,
      error: null,
    }
    ipc.override('get_result_export_progress', () => progress)

    await expect(getResultExportProgress(STREAM_JOB_ID)).resolves.toEqual(progress)
    expect(ipc.calls('get_result_export_progress')[0]).toEqual({ jobId: STREAM_JOB_ID })
  })

  it('cancelResultExport sends the job id', async () => {
    await expect(cancelResultExport(STREAM_JOB_ID)).resolves.toBeUndefined()
    expect(ipc.calls('cancel_result_export')[0]).toEqual({ jobId: STREAM_JOB_ID })
  })
})
