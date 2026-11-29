import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SqlDumpDialog from '../../../../components/dialogs/SqlDumpDialog'
import type { ExportableDatabase } from '../../../../lib/sql-dump-commands'
import { ipc, expectToast } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  setFilePath,
  waitForDumpDialogLoaded,
  setUpSqlDumpDialogTest,
  defaultProps,
} from './test-helpers'

beforeEach(() => {
  setUpSqlDumpDialogTest()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SqlDumpDialog', () => {
  it('export button calls start_sql_dump IPC with selected-object entries including types', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<SqlDumpDialog {...defaultProps} onClose={onClose} />)
    await waitForDumpDialogLoaded()

    // Select test_db (has tables + a view)
    await user.click(screen.getByTestId('dump-db-test_db'))

    // Set file path
    setFilePath('/tmp/dump.sql')

    // Click Export
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(() => {
      const calls = ipc.calls<{ input: Record<string, unknown> }>('start_sql_dump')
      expect(calls).toEqual([
        {
          input: expect.objectContaining({
            connectionId: TEST_CONNECTION_ID,
            filePath: '/tmp/dump.sql',
            databases: ['test_db'],
            options: {
              includeStructure: true,
              includeData: true,
              includeDrop: true,
              useTransaction: true,
            },
          }),
        },
      ])
      const tables = calls[0].input.tables as Record<
        string,
        Array<{ name: string; objectType: string }>
      >
      expect(
        [...tables.test_db].sort((left, right) => left.name.localeCompare(right.name))
      ).toEqual([
        { name: 'orders', objectType: 'table' },
        { name: 'user_stats_view', objectType: 'view' },
        { name: 'users', objectType: 'table' },
      ])
    })
  })

  it('blocks export when selected metadata is missing and does not call start_sql_dump', async () => {
    const user = userEvent.setup()

    // Use a mutable metadata array so we can remove a table after loading
    const mutableDatabases: ExportableDatabase[] = [
      {
        name: 'test_db',
        tables: [
          { name: 'users', objectType: 'table', estimatedRows: 1000 },
          { name: 'orders', objectType: 'table', estimatedRows: 5000 },
        ],
      },
    ]
    ipc.override('list_exportable_objects', () => mutableDatabases)

    render(<SqlDumpDialog {...defaultProps} initialDatabase="test_db" />)
    await waitForDumpDialogLoaded()

    // All tables are pre-selected via initialDatabase
    expect(screen.getByTestId('dump-table-test_db-users')).toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-orders')).toBeChecked()

    setFilePath('/tmp/dump.sql')

    // Now mutate the metadata array in-place to remove 'users' from the tables.
    // The component's `databases` state holds this same array reference, so
    // when handleExport iterates it at export time, the table will be missing.
    mutableDatabases[0].tables = [{ name: 'orders', objectType: 'table', estimatedRows: 5000 }]

    // Click Export — should detect missing metadata for 'users'
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('dump-error')).toHaveTextContent(/metadata not found for "users"/)
    })

    expect(ipc.calls('start_sql_dump')).toEqual([])

    expect(screen.getByTestId('dump-submit-button')).toBeInTheDocument()
  })

  it('shows error when export fails', async () => {
    const user = userEvent.setup()
    ipc.override('start_sql_dump', () => {
      throw new Error('Permission denied')
    })
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    await user.click(screen.getByTestId('dump-db-test_db'))
    setFilePath('/tmp/dump.sql')
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('dump-error')).toHaveTextContent('Permission denied')
    })
  })

  it('cancel button calls onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<SqlDumpDialog {...defaultProps} onClose={onClose} />)
    await waitForDumpDialogLoaded()

    await user.click(screen.getByTestId('dump-cancel-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('close X button calls onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<SqlDumpDialog {...defaultProps} onClose={onClose} />)
    await waitForDumpDialogLoaded()

    const closeButton = screen.getByRole('button', { name: /close/i })
    await user.click(closeButton)
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('shows non-Error thrown value as error message', async () => {
    const user = userEvent.setup()
    ipc.override('start_sql_dump', () => {
      throw 'string error'
    })
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    await user.click(screen.getByTestId('dump-db-test_db'))
    setFilePath('/tmp/dump.sql')
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('dump-error')).toHaveTextContent('string error')
    })
  })

  it('shows cancel export button while export is in progress', async () => {
    const user = userEvent.setup()
    // Make get_dump_progress return running status
    ipc.override('get_dump_progress', () => ({
      jobId: 'mock-dump-job-1',
      status: 'running',
      tablesTotal: 2,
      tablesDone: 0,
      currentTable: 'test_db.users',
      bytesWritten: 0,
      rowsExported: 1000,
      errorMessage: null,
      cancelRequested: false,
    }))
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    await user.click(screen.getByTestId('dump-db-test_db'))
    setFilePath('/tmp/dump.sql')
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('dump-cancel-export-button')).toHaveTextContent('Cancel export')
      expect(screen.getByTestId('dump-cancel-export-button')).toBeEnabled()
    })
  })

  it('cannot be dismissed while export is in progress', async () => {
    const user = userEvent.setup()
    ipc.override('get_dump_progress', () => ({
      jobId: 'mock-dump-job-1',
      status: 'running',
      tablesTotal: 2,
      tablesDone: 0,
      currentTable: 'test_db.users',
      bytesWritten: 0,
      rowsExported: 1000,
      errorMessage: null,
      cancelRequested: false,
    }))
    const onClose = vi.fn()
    render(<SqlDumpDialog {...defaultProps} onClose={onClose} />)
    await waitForDumpDialogLoaded()

    await user.click(screen.getByTestId('dump-db-test_db'))
    setFilePath('/tmp/dump.sql')
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('dump-cancel-export-button')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument()
    })

    await user.keyboard('{Escape}')
    await user.click(screen.getByTestId('sql-dump-dialog'))

    expect(onClose).not.toHaveBeenCalled()
  })

  it('shows success toast when dump completes', async () => {
    const user = userEvent.setup()
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()
    await user.click(screen.getByTestId('dump-db-test_db'))
    setFilePath('/tmp/dump.sql')
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(async () => {
      await expectToast('success', 'Export completed')
    })
  })

  it('shows error toast when dump fails', async () => {
    const user = userEvent.setup()
    silenceConsole()
    ipc.override('get_dump_progress', () => ({
      jobId: 'job-1',
      status: 'failed',
      tablesTotal: 3,
      tablesDone: 1,
      currentTable: null,
      bytesWritten: 0,
      errorMessage: 'Disk full',
    }))
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()
    await user.click(screen.getByTestId('dump-db-test_db'))
    setFilePath('/tmp/dump.sql')
    await user.click(screen.getByTestId('dump-submit-button'))

    await waitFor(async () => {
      await expectToast('error', 'Export failed')
    })
  })
})
