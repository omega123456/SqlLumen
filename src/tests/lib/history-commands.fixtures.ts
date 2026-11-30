import { TEST_CONNECTION_ID } from '../helpers/test-constants'

export const HISTORY_PAGE_SIZE = 50

export const SAMPLE_HISTORY_RESPONSE = {
  entries: [
    {
      id: 1,
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'db1',
      sqlText: 'SELECT 1',
      timestamp: '2025-01-01T00:00:00Z',
      durationMs: 10,
      rowCount: 1,
      affectedRows: 0,
      success: true,
      errorMessage: null,
    },
  ],
  total: 1,
  page: 1,
  pageSize: HISTORY_PAGE_SIZE,
}

export const EMPTY_HISTORY_RESPONSE = {
  entries: [],
  total: 0,
  page: 1,
  pageSize: HISTORY_PAGE_SIZE,
}
