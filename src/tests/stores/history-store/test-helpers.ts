import { vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useHistoryStore } from '../../../stores/history-store'
import type { HistoryEntry } from '../../../types/schema'

export const LIST_HISTORY_COMMAND = 'list_history'
export const SECOND_CONNECTION_ID = 'conn-2'
export const EMPTY_CONNECTION_ID = 'conn-empty'
export const SINCE_CUTOFF = '2025-05-01T00:00:00.000Z'
export const HISTORY_PAGE_SIZE = 50
export const HISTORY_TOTAL_COUNT = 500
export const SECOND_PAGE = 2
export const ENTRY_DURATION_MS = 10
export const PAGE_ID_MULTIPLIER = 1_000
export const NEWER_ENTRY_ID = 2
export const DOUBLE_DEBOUNCE_MULTIPLIER = 2

export interface ListHistoryRequest {
  connectionId: string
  page?: number
  pageSize?: number
  search?: string
  since?: string | null
}

export function makeEntry(id: number, connectionId: string): HistoryEntry {
  return {
    id: id,
    connectionId: connectionId,
    databaseName: 'db1',
    sqlText: `SELECT ${id}`,
    timestamp: '2025-01-01T00:00:00Z',
    durationMs: ENTRY_DURATION_MS,
    rowCount: 1,
    affectedRows: 0,
    success: true,
    errorMessage: null,
  }
}

export function makePageEntries(page: number, connectionId: string, pageSize = HISTORY_PAGE_SIZE) {
  const startId = (page - 1) * pageSize + 1
  return Array.from({ length: pageSize }, (_, index) => makeEntry(startId + index, connectionId))
}

export function setUpHistoryStoreTest(): void {
  useHistoryStore.setState(useHistoryStore.getInitialState(), true)
  vi.clearAllMocks()
  ipc.overridePayload<ListHistoryRequest>(LIST_HISTORY_COMMAND, (request) => {
    const page = request.page ?? 1
    const pageSize = request.pageSize ?? HISTORY_PAGE_SIZE
    return {
      entries: makePageEntries(page, request.connectionId, pageSize),
      total: HISTORY_TOTAL_COUNT,
      page: page,
      pageSize: pageSize,
    }
  })
}
