import { vi } from 'vitest'
import { ipc } from '../../../ipc-mock'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  MOCK_PROGRESS_CANCELLED,
  MOCK_PROGRESS_COMPLETED,
  MOCK_PROGRESS_COMPLETED_WITH_ERRORS,
  MOCK_PROGRESS_FAILED,
  MOCK_PROGRESS_RUNNING,
} from './SqlImportDialog.fixtures'

export {
  MOCK_PROGRESS_CANCELLED,
  MOCK_PROGRESS_COMPLETED,
  MOCK_PROGRESS_COMPLETED_WITH_ERRORS,
  MOCK_PROGRESS_FAILED,
  MOCK_PROGRESS_RUNNING,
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
