import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SqlDumpDialog from '../../../../components/dialogs/SqlDumpDialog'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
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
  it('renders dialog with title, options, object tree, file path, and buttons', async () => {
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    // Title
    expect(screen.getByRole('heading', { name: /Export SQL dump/ })).toBeInTheDocument()

    // Option checkboxes
    expect(screen.getByTestId('dump-include-structure')).toBeInTheDocument()
    expect(screen.getByTestId('dump-include-data')).toBeInTheDocument()
    expect(screen.getByTestId('dump-include-drop')).toBeInTheDocument()
    expect(screen.getByTestId('dump-use-transaction')).toBeInTheDocument()

    // File path input and browse button
    expect(screen.getByTestId('dump-file-path-input')).toBeInTheDocument()
    expect(screen.getByTestId('dump-browse-button')).toBeInTheDocument()

    // Buttons
    expect(screen.getByTestId('dump-submit-button')).toBeInTheDocument()
    expect(screen.getByTestId('dump-cancel-button')).toBeInTheDocument()
  })

  it('shows loading state while objects are being fetched', () => {
    // Make list_exportable_objects hang
    ipc.override('list_exportable_objects', () => new Promise(() => {}))
    render(<SqlDumpDialog {...defaultProps} />)

    expect(screen.getByTestId('dump-loading-objects')).toBeInTheDocument()
  })

  it('shows error when object loading fails', async () => {
    silenceConsole()
    ipc.override('list_exportable_objects', () => {
      throw new Error('Connection lost')
    })
    render(<SqlDumpDialog {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByTestId('dump-load-error')).toHaveTextContent('Connection lost')
    })
  })

  it('renders object tree with databases and tables after loading', async () => {
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    // Database checkboxes
    expect(screen.getByTestId('dump-db-test_db')).toBeInTheDocument()
    expect(screen.getByTestId('dump-db-other_db')).toBeInTheDocument()

    // Table checkboxes
    expect(screen.getByTestId('dump-table-test_db-users')).toBeInTheDocument()
    expect(screen.getByTestId('dump-table-test_db-orders')).toBeInTheDocument()
    expect(screen.getByTestId('dump-table-test_db-user_stats_view')).toBeInTheDocument()
    expect(screen.getByTestId('dump-table-other_db-events')).toBeInTheDocument()
  })

  it('options checkboxes default correctly', async () => {
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    expect(screen.getByTestId('dump-include-structure')).toBeChecked()
    expect(screen.getByTestId('dump-include-data')).toBeChecked()
    expect(screen.getByTestId('dump-include-drop')).toBeChecked()
    expect(screen.getByTestId('dump-use-transaction')).toBeChecked()
  })

  it('option checkboxes toggle correctly', async () => {
    const user = userEvent.setup()
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    expect(screen.getByTestId('dump-include-structure')).toBeChecked()

    await user.click(screen.getByTestId('dump-include-structure'))
    expect(screen.getByTestId('dump-include-structure')).not.toBeChecked()

    await user.click(screen.getByTestId('dump-include-data'))
    expect(screen.getByTestId('dump-include-data')).not.toBeChecked()
  })

  it('schemaOnly prop unchecks data and changes title', async () => {
    render(<SqlDumpDialog {...defaultProps} schemaOnly />)
    await waitForDumpDialogLoaded()

    // Title should be "Export schema DDL"
    expect(screen.getByRole('heading', { name: /Export schema DDL/ })).toBeInTheDocument()

    // Data checkbox should be unchecked
    expect(screen.getByTestId('dump-include-data')).not.toBeChecked()

    // Structure should still be checked
    expect(screen.getByTestId('dump-include-structure')).toBeChecked()
  })

  it('database checkbox selects/deselects all tables', async () => {
    const user = userEvent.setup()
    render(<SqlDumpDialog {...defaultProps} />)

    await waitForDumpDialogLoaded()

    // Initially no tables selected
    expect(screen.getByTestId('dump-table-test_db-users')).not.toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-orders')).not.toBeChecked()

    // Click database checkbox to select all
    await user.click(screen.getByTestId('dump-db-test_db'))

    expect(screen.getByTestId('dump-table-test_db-users')).toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-orders')).toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-user_stats_view')).toBeChecked()

    // Click again to deselect all
    await user.click(screen.getByTestId('dump-db-test_db'))

    expect(screen.getByTestId('dump-table-test_db-users')).not.toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-orders')).not.toBeChecked()
  })

  it('individual table checkbox toggles correctly', async () => {
    const user = userEvent.setup()
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    // Toggle individual table
    await user.click(screen.getByTestId('dump-table-test_db-users'))
    expect(screen.getByTestId('dump-table-test_db-users')).toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-orders')).not.toBeChecked()

    // Toggle it off
    await user.click(screen.getByTestId('dump-table-test_db-users'))
    expect(screen.getByTestId('dump-table-test_db-users')).not.toBeChecked()
  })

  it('export button is disabled when no file path', async () => {
    const user = userEvent.setup()
    render(<SqlDumpDialog {...defaultProps} />)

    await waitForDumpDialogLoaded()
    await user.click(screen.getByTestId('dump-db-test_db'))

    // No file path set
    expect(screen.getByTestId('dump-submit-button')).toBeDisabled()
  })

  it('export button is disabled when no selection', async () => {
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    // Set file path but no selection
    setFilePath('/tmp/dump.sql')
    expect(screen.getByTestId('dump-submit-button')).toBeDisabled()
  })

  it('initialDatabase pre-selects all tables in that database', async () => {
    render(<SqlDumpDialog {...defaultProps} initialDatabase="test_db" />)
    await waitForDumpDialogLoaded()

    // All tables in test_db should be selected
    expect(screen.getByTestId('dump-table-test_db-users')).toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-orders')).toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-user_stats_view')).toBeChecked()

    // other_db tables should NOT be selected
    expect(screen.getByTestId('dump-table-other_db-events')).not.toBeChecked()
  })

  it('initialTable pre-selects only that specific table', async () => {
    render(<SqlDumpDialog {...defaultProps} initialDatabase="test_db" initialTable="users" />)
    await waitForDumpDialogLoaded()

    // Only users should be selected
    expect(screen.getByTestId('dump-table-test_db-users')).toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-orders')).not.toBeChecked()
    expect(screen.getByTestId('dump-table-test_db-user_stats_view')).not.toBeChecked()
  })

  it('browse button calls Tauri save dialog', async () => {
    const user = userEvent.setup()
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    await user.click(screen.getByTestId('dump-browse-button'))

    await waitFor(() => {
      const input = screen.getByTestId<HTMLInputElement>('dump-file-path-input')
      expect(input.value).toBe('/mock/path/dump.sql')
    })
  })

  it('shows selected count in objects label', async () => {
    const user = userEvent.setup()
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    // Select one table
    await user.click(screen.getByTestId('dump-table-test_db-users'))

    // Should show count
    expect(screen.getByText(/Objects to Export.*\(1\)/)).toBeInTheDocument()
  })

  it('footer text changes for schemaOnly mode', async () => {
    render(<SqlDumpDialog {...defaultProps} schemaOnly />)
    await waitForDumpDialogLoaded()

    expect(screen.getByTestId('dump-footer-text')).toHaveTextContent('DDL statements')
  })

  it('footer text shows background info for normal mode', async () => {
    render(<SqlDumpDialog {...defaultProps} />)
    await waitForDumpDialogLoaded()

    expect(screen.getByTestId('dump-footer-text')).toHaveTextContent(
      'Keep this dialog open while the export runs. Use Cancel export to stop it.'
    )
  })

  it('shows "No databases found" when list is empty', async () => {
    ipc.override('list_exportable_objects', () => [])
    render(<SqlDumpDialog {...defaultProps} />)

    await waitFor(() => {
      expect(screen.getByText('No databases found')).toBeInTheDocument()
    })
  })
})
