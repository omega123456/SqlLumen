import type { HistoryEntry } from '../../../types/schema'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'

export const DEFAULT_HISTORY_PAGE_SIZE = 50
export const DEFAULT_HISTORY_DURATION_MS = 42
export const LONG_QUERY_DURATION_MS = 2500
export const TOTAL_HISTORY_ROWS_FOR_PAGINATION = 100
export const SECOND_HISTORY_ENTRY_ID = 2
export const THIRD_HISTORY_ENTRY_ID = 3
export const ACTION_OPEN_ENTRY_ID = 7
export const DOUBLE_CLICK_ENTRY_ID = 9

export const DEFAULT_HISTORY_ENTRY: HistoryEntry = {
  id: 1,
  connectionId: TEST_CONNECTION_ID,
  databaseName: TEST_DATABASE,
  sqlText: 'SELECT * FROM users',
  timestamp: '2025-06-15T10:30:00Z',
  durationMs: 42,
  rowCount: 10,
  affectedRows: 0,
  success: true,
  errorMessage: null,
}

export const ORDERS_DETAIL_OVERRIDES: Partial<HistoryEntry> = {
  sqlText: 'SELECT * FROM orders',
  durationMs: 125,
  rowCount: 50,
}
