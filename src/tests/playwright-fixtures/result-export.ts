import type { ResultExportProgress } from '../../lib/export-commands'

export const RESULT_EXPORT_JOB_ID = 'result-export-job-1'

export const RESULT_EXPORT_PROGRESS_RUNNING: ResultExportProgress = {
  status: 'running',
  rowsWritten: 1_240_000,
  bytesWritten: 318 * 1024 * 1024,
  elapsedMs: 42_000,
  stoppedAtSheetLimit: false,
  error: null,
}

export const RESULT_EXPORT_PROGRESS_COMPLETED: ResultExportProgress = {
  status: 'completed',
  rowsWritten: 250_000,
  bytesWritten: 12 * 1024 * 1024,
  elapsedMs: 3_000,
  stoppedAtSheetLimit: false,
  error: null,
}
