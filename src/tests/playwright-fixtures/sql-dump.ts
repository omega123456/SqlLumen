import type { DumpJobProgress } from '../../lib/sql-dump-commands'
import { SQL_DUMP_JOB_ID } from '../helpers/shared-ipc-fixtures'

export { SQL_DUMP_JOB_ID }

export const SQL_DUMP_PROGRESS_COMPLETED: DumpJobProgress = {
  jobId: SQL_DUMP_JOB_ID,
  status: 'completed',
  tablesTotal: 4,
  tablesDone: 4,
  currentTable: null,
  bytesWritten: 102400,
  rowsExported: 0,
  errorMessage: null,
  cancelRequested: false,
}
