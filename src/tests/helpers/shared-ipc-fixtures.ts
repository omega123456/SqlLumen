export const FIRST_WINDOW_ROWS = 1000
export const MAX_WINDOW_ROWS = 2000
export const DEFAULT_ROW_CEILING = 100_000
export const DEFAULT_PAGE_SIZE = 1000

export const COPY_TO_HOST_START_JOB_ID = 'copy-job-1'
export const SQL_DUMP_JOB_ID = 'mock-dump-job-1'
export const SQL_IMPORT_JOB_ID = 'mock-import-job-1'

export const SAMPLE_PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

export const DEFAULT_APP_INFO = {
  rustLogOverride: false,
  appVersion: '0.1.0',
} as const
