import type { ImportJobProgress } from '../../lib/sql-dump-commands'
import { SQL_IMPORT_JOB_ID } from '../helpers/shared-ipc-fixtures'

export { SQL_IMPORT_JOB_ID }

export const SQL_IMPORT_PROGRESS_RUNNING: ImportJobProgress = {
  jobId: SQL_IMPORT_JOB_ID,
  status: 'running',
  statementsTotal: 42,
  statementsDone: 18,
  errors: [],
  stopOnError: true,
  cancelRequested: false,
}
