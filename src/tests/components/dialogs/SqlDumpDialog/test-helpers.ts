import { vi } from 'vitest'
import { screen } from '@testing-library/react'
import type { ExportableDatabase, DumpJobProgress } from '../../../../lib/sql-dump-commands'
import { ipc } from '../../../ipc-mock'
import { setInputValue } from '../../../helpers/dom-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function setFilePath(path: string) {
  setInputValue('dump-file-path-input', path)
}

/** Wait until async object list load completes so subsequent updates run inside RTL act boundaries. */
export async function waitForDumpDialogLoaded() {
  await screen.findByTestId('dump-object-tree')
}

export function setUpSqlDumpDialogTest(): void {
  ipc.override('list_exportable_objects', () => MOCK_DATABASES)
  ipc.override('start_sql_dump', () => 'job-1')
  ipc.override('get_dump_progress', () => MOCK_PROGRESS_COMPLETED)
  ipc.override('plugin:dialog|save', () => '/mock/path/dump.sql')
}

export const defaultProps = {
  connectionId: TEST_CONNECTION_ID,
  onClose: vi.fn(),
}
