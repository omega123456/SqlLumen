import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExportDialog from '../../../../components/dialogs/ExportDialog'
import { ipc } from '../../../ipc-mock'
import {
  EXPORT_CSV_PATH,
  EXPORT_SQL_PATH,
  IPC_WAIT_TIMEOUT_MS,
  EXPORT_TEST_TIMEOUT_MS,
  setUpExportDialogTest,
  EXPORT_FORMAT_LABELS,
  EXPORT_FORMAT_DESCRIPTIONS,
  pickExportFormat,
  openExportFormatListbox,
  setExportDestinationPath,
  defaultProps,
} from './test-helpers'
import type { ExportResultsCallPayload } from './test-helpers'

beforeEach(() => {
  setUpExportDialogTest()
})

describe('ExportDialog', () => {
  it('renders format dropdown, file path input, checkbox, and buttons', () => {
    render(<ExportDialog {...defaultProps} />)

    expect(screen.getByTestId('export-format-select')).toBeInTheDocument()
    expect(screen.getByTestId('export-file-path-input')).toBeInTheDocument()
    expect(screen.getByTestId('export-include-headers-checkbox')).toBeInTheDocument()
    expect(screen.getByTestId('export-submit-button')).toBeInTheDocument()
    expect(screen.getByTestId('export-cancel-button')).toBeInTheDocument()
    expect(screen.getByTestId('export-browse-button')).toBeInTheDocument()
  })

  it('renders the dialog title', () => {
    render(<ExportDialog {...defaultProps} />)
    expect(screen.getByRole('heading', { name: /Export results/ })).toBeInTheDocument()
  })

  it('format selector changes update state', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    const combo = screen.getByTestId('export-format-select')
    await pickExportFormat(user, 'json')
    expect(combo).toHaveTextContent('JSON')

    await pickExportFormat(user, 'xlsx')
    expect(combo).toHaveTextContent('Excel')

    await pickExportFormat(user, 'sql-insert')
    expect(combo).toHaveTextContent('SQL INSERT')
  })

  it('export button is disabled when no file path', () => {
    render(<ExportDialog {...defaultProps} />)
    const exportBtn = screen.getByTestId('export-submit-button')
    expect(exportBtn).toBeDisabled()
  })

  it('export button is enabled when file path is provided', () => {
    render(<ExportDialog {...defaultProps} />)

    setExportDestinationPath(EXPORT_CSV_PATH)

    const exportButton = screen.getByTestId('export-submit-button')
    expect(exportButton).not.toBeDisabled()
  })

  it('cancel button calls onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<ExportDialog {...defaultProps} onClose={onClose} />)

    await user.click(screen.getByTestId('export-cancel-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('does not display estimated size footer content', () => {
    render(<ExportDialog {...defaultProps} />)
    expect(screen.queryByTestId('export-estimated-size')).not.toBeInTheDocument()
  })

  it('checkbox defaults to checked and can be toggled', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    const checkbox = screen.getByTestId('export-include-headers-checkbox')
    expect(checkbox).toBeChecked()

    await user.click(checkbox)
    expect(checkbox).not.toBeChecked()
  })

  it('shows table name input when SQL INSERT format is selected', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    expect(screen.queryByTestId('export-table-name-input')).not.toBeInTheDocument()

    await pickExportFormat(user, 'sql-insert')

    expect(screen.getByTestId('export-table-name-input')).toBeInTheDocument()
    expect(screen.getByTestId('export-table-name-input')).toHaveValue('exported_results')
  })

  it('defaultTableName prop sets initial table name', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} defaultTableName="users" />)

    await pickExportFormat(user, 'sql-insert')

    await waitFor(() => {
      expect(screen.getByTestId('export-table-name-input')).toHaveValue('users')
    })
  })

  it('renders without removed sizing props', () => {
    render(<ExportDialog {...defaultProps} />)
    expect(screen.getByTestId('export-dialog')).toBeInTheDocument()
  })

  it('close X button calls onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<ExportDialog {...defaultProps} onClose={onClose} />)

    const closeButton = screen.getByRole('button', { name: /close/i })
    await user.click(closeButton)
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it(
    'table name can be modified for SQL INSERT format',
    async () => {
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      await pickExportFormat(user, 'sql-insert')
      const tableNameInput = screen.getByTestId('export-table-name-input')
      await user.clear(tableNameInput)
      await user.type(tableNameInput, 'my_table')

      setExportDestinationPath(EXPORT_SQL_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
            expect.objectContaining({
              options: expect.objectContaining({
                format: 'sql-insert',
                tableName: 'my_table',
              }),
            }),
          ])
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('shows format description for each format option', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    const listbox = await openExportFormatListbox(user)
    expect(listbox).toHaveTextContent('Comma Separated Values')
    expect(listbox).toHaveTextContent('JSON array of objects')
    expect(listbox).toHaveTextContent('Excel Spreadsheet (.xlsx)')
    expect(listbox).toHaveTextContent('SQL INSERT statements')

    for (const description of EXPORT_FORMAT_DESCRIPTIONS) {
      expect(listbox).toHaveTextContent(description)
    }

    for (const label of Object.values(EXPORT_FORMAT_LABELS)) {
      expect(screen.getByRole('option', { name: label })).toBeVisible()
    }
  })

  it('destination prefix changes based on selected format', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    // Default is CSV — the destination prefix shows .csv
    const dialog = screen.getByTestId('export-dialog')
    expect(dialog.textContent).toContain('.csv')

    // Switch to JSON
    await pickExportFormat(user, 'json')
    expect(dialog.textContent).toContain('.json')
  })

  it('hides SQL INSERT format option when isView=true', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} isView={true} />)

    const listbox = await openExportFormatListbox(user)
    expect(listbox).toHaveTextContent('Comma Separated Values')
    expect(listbox).toHaveTextContent('JSON array of objects')
    expect(listbox).toHaveTextContent('Excel Spreadsheet (.xlsx)')
    expect(listbox).not.toHaveTextContent('SQL INSERT statements')
  })

  it('resets format to csv if isView=true and format was sql-insert', async () => {
    const user = userEvent.setup()
    // First render without isView — select SQL INSERT
    const { rerender } = render(<ExportDialog {...defaultProps} />)

    await pickExportFormat(user, 'sql-insert')
    const combo = screen.getByTestId('export-format-select')
    expect(combo).toHaveTextContent('SQL INSERT')

    // Re-render with isView=true — format should reset to CSV
    rerender(<ExportDialog {...defaultProps} isView={true} />)

    await waitFor(() => {
      expect(combo).toHaveTextContent('CSV')
    })
  })
})
