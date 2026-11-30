import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportLogs, listLogs } from '../../lib/log-commands'
import { ipc } from '../ipc-mock'

const SECOND_PAGE = 2
const LOG_PAGE_SIZE = 50
const EXPORTED_LOG_COUNT = 42
const LOG_EXPORT_PATH = '/tmp/logs.csv'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('log-commands', () => {
  it('sends the log listing and export requests with their filters', async () => {
    const response = {
      entries: [
        {
          id: 1,
          timestamp: '2026-06-06T12:00:00.000Z',
          level: 'ERROR',
          target: 'sqllumen_lib::tests',
          message: 'boom',
        },
      ],
      total: 1,
      page: SECOND_PAGE,
      pageSize: LOG_PAGE_SIZE,
    }
    ipc.override('list_logs', () => response)

    const result = await listLogs(SECOND_PAGE, 'warn')

    expect(ipc.payloads('list_logs')[0]).toEqual({
      page: SECOND_PAGE,
      level: 'warn',
    })
    expect(result).toEqual(response)

    ipc.override('export_logs', () => EXPORTED_LOG_COUNT)

    const exportLogsResult = await exportLogs('2026-06-01', '2026-06-07', LOG_EXPORT_PATH)

    expect(ipc.payloads('export_logs')[0]).toEqual({
      startTimestamp: '2026-06-01',
      endTimestamp: '2026-06-07',
      filePath: LOG_EXPORT_PATH,
    })
    expect(exportLogsResult).toBe(EXPORTED_LOG_COUNT)
  })
})
