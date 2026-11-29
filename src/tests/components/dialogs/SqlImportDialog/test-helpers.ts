import { vi } from 'vitest'
import type { ImportJobProgress } from '../../../../lib/sql-dump-commands'
import { ipc } from '../../../ipc-mock'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

export const MOCK_PROGRESS_RUNNING: ImportJobProgress = {
  jobId: 'job-1',
  status: 'running',
  statementsTotal: 100,
  statementsDone: 42,
  errors: [],
  stopOnError: true,
  cancelRequested: false,
}

export const MOCK_PROGRESS_COMPLETED: ImportJobProgress = {
  jobId: 'job-1',
  status: 'completed',
  statementsTotal: 100,
  statementsDone: 100,
  errors: [],
  stopOnError: true,
  cancelRequested: false,
}

export const MOCK_PROGRESS_COMPLETED_WITH_ERRORS: ImportJobProgress = {
  jobId: 'job-1',
  status: 'completed',
  statementsTotal: 100,
  statementsDone: 100,
  errors: [
    {
      statementIndex: 5,
      sqlPreview: 'INSERT INTO missing_tbl ...',
      errorMessage: "Table 'missing_tbl' doesn't exist",
    },
    {
      statementIndex: 23,
      sqlPreview: 'UPDATE bad_col ...',
      errorMessage: "Unknown column 'bad_col'",
    },
  ],
  stopOnError: false,
  cancelRequested: false,
}

export const MOCK_PROGRESS_FAILED: ImportJobProgress = {
  jobId: 'job-1',
  status: 'failed',
  statementsTotal: 100,
  statementsDone: 5,
  errors: [
    {
      statementIndex: 5,
      sqlPreview: 'DROP TABLE critical ...',
      errorMessage: 'Permission denied',
    },
  ],
  stopOnError: true,
  cancelRequested: false,
}

export const MOCK_PROGRESS_CANCELLED: ImportJobProgress = {
  jobId: 'job-1',
  status: 'cancelled',
  statementsTotal: 100,
  statementsDone: 30,
  errors: [],
  stopOnError: true,
  cancelRequested: true,
}

export function setUpSqlImportDialogTest(): void {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  ipc.override('start_sql_import', () => 'job-1')
  ipc.override('get_import_progress', () => MOCK_PROGRESS_RUNNING)
}

export function cleanUpSqlImportDialogTest(): void {
  vi.useRealTimers()
}

export const defaultProps = {
  connectionId: TEST_CONNECTION_ID,
  filePath: '/path/to/dump.sql',
  onClose: vi.fn(),
}
