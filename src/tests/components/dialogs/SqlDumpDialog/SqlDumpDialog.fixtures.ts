import type { DumpJobProgress, ExportableDatabase } from '../../../../lib/sql-dump-commands'

export const MOCK_DATABASES: ExportableDatabase[] = [
  {
    name: 'test_db',
    tables: [
      { name: 'users', objectType: 'table', estimatedRows: 1000 },
      { name: 'orders', objectType: 'table', estimatedRows: 5000 },
      { name: 'user_stats_view', objectType: 'view', estimatedRows: 0 },
    ],
  },
  {
    name: 'other_db',
    tables: [{ name: 'events', objectType: 'table', estimatedRows: 50000 }],
  },
]

export const MOCK_PROGRESS_COMPLETED: DumpJobProgress = {
  jobId: 'job-1',
  status: 'completed',
  tablesTotal: 3,
  tablesDone: 3,
  currentTable: null,
  bytesWritten: 102400,
  rowsExported: 0,
  errorMessage: null,
  cancelRequested: false,
}

export const MOCK_PROGRESS_RUNNING: DumpJobProgress = {
  jobId: 'mock-dump-job-1',
  status: 'running',
  tablesTotal: 2,
  tablesDone: 0,
  currentTable: 'test_db.users',
  bytesWritten: 0,
  rowsExported: 1000,
  errorMessage: null,
  cancelRequested: false,
}

export const MOCK_PROGRESS_FAILED = {
  jobId: 'job-1',
  status: 'failed',
  tablesTotal: 3,
  tablesDone: 1,
  currentTable: null,
  bytesWritten: 0,
  errorMessage: 'Disk full',
}

export const ORDERS_EXPORTABLE_TABLE: ExportableDatabase['tables'][number] = {
  name: 'orders',
  objectType: 'table',
  estimatedRows: 5000,
}

export function makeMutableExportableDatabases(): ExportableDatabase[] {
  return [
    {
      name: 'test_db',
      tables: [
        { name: 'users', objectType: 'table', estimatedRows: 1000 },
        { ...ORDERS_EXPORTABLE_TABLE },
      ],
    },
  ]
}
