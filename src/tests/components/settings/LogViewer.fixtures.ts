export const LOG_PAGE_SIZE = 20
export const MULTI_PAGE_LOG_TOTAL = 60

export const SINGLE_ERROR_LOG_RESPONSE = {
  entries: [
    {
      id: 1,
      timestamp: '2026-06-06T14:32:07.000Z',
      level: 'ERROR',
      target: 'sqllumen::tests',
      message: 'first line\nsecond line',
    },
  ],
  total: 1,
  page: 1,
  pageSize: LOG_PAGE_SIZE,
}

export const AUTO_REFRESH_LOG_RESPONSE = {
  entries: [
    {
      id: 5,
      timestamp: '2026-06-06T12:00:00.000Z',
      level: 'INFO',
      target: 'sqllumen::tests',
      message: 'auto',
    },
  ],
  total: 1,
  page: 1,
  pageSize: LOG_PAGE_SIZE,
}
