import type {
  DumpJobProgress,
  ExportableDatabase,
  ImportJobProgress,
} from '../../lib/sql-dump-commands'
import { TEST_DATABASE } from '../helpers/test-constants'

export const SAMPLE_EXPORTABLE_DATABASES: ExportableDatabase[] = [
  {
    name: TEST_DATABASE,
    tables: [
      { name: 'users', objectType: 'table', estimatedRows: 100 },
      { name: 'orders', objectType: 'table', estimatedRows: 500 },
    ],
  },
]

export const RUNNING_DUMP_PROGRESS: DumpJobProgress = {
  jobId: 'job-123',
  status: 'running',
  tablesTotal: 5,
  tablesDone: 2,
  currentTable: 'orders',
  bytesWritten: 1024,
  rowsExported: 2000,
  errorMessage: null,
  cancelRequested: false,
}

export const COMPLETED_IMPORT_PROGRESS: ImportJobProgress = {
  jobId: 'import-job-456',
  status: 'completed',
  statementsTotal: 100,
  statementsDone: 100,
  errors: [],
  stopOnError: false,
  cancelRequested: false,
}
