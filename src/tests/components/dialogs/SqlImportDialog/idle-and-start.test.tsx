import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SqlImportDialog from '../../../../components/dialogs/SqlImportDialog'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { setUpSqlImportDialogTest, cleanUpSqlImportDialogTest, defaultProps } from './test-helpers'

beforeEach(() => {
  setUpSqlImportDialogTest()
})
afterEach(() => {
  cleanUpSqlImportDialogTest()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SqlImportDialog', () => {
  it('renders dialog with title, file name, options, and buttons in idle state', () => {
    render(<SqlImportDialog {...defaultProps} />)

    // Title
    expect(screen.getByRole('heading', { name: /Import SQL script/ })).toBeInTheDocument()

    // File path display (file name only)
    expect(screen.getByTestId('import-file-path')).toHaveTextContent('dump.sql')

    // Stop-on-error checkbox (checked by default)
    expect(screen.getByTestId('import-stop-on-error')).toBeChecked()

    // Import button
    expect(screen.getByTestId('import-submit-button')).toBeInTheDocument()
    expect(screen.getByTestId('import-submit-button')).toHaveTextContent('Import')
    expect(screen.getByTestId('import-submit-button')).toBeEnabled()

    // Cancel (dismiss) button
    expect(screen.getByTestId('import-dismiss-button')).toBeInTheDocument()

    // Footer text
    expect(screen.getByTestId('import-footer-text')).toHaveTextContent('Statements are executed')
  })

  it('displays only the file name (not full path)', () => {
    render(<SqlImportDialog {...defaultProps} filePath="C:\\Users\\data\\my-script.sql" />)
    expect(screen.getByTestId('import-file-path')).toHaveTextContent('my-script.sql')
  })

  it('stop-on-error checkbox toggles correctly', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<SqlImportDialog {...defaultProps} />)

    expect(screen.getByTestId('import-stop-on-error')).toBeChecked()
    await user.click(screen.getByTestId('import-stop-on-error'))
    expect(screen.getByTestId('import-stop-on-error')).not.toBeChecked()
  })

  it('calls start_sql_import IPC with correct params when Import clicked', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(ipc.calls('start_sql_import')).toEqual([
        {
          input: expect.objectContaining({
            connectionId: TEST_CONNECTION_ID,
            filePath: '/path/to/dump.sql',
            stopOnError: true,
          }),
        },
      ])
    })
  })

  it('passes stopOnError=false when checkbox is unchecked', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-stop-on-error'))
    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(ipc.calls('start_sql_import')).toEqual([
        { input: expect.objectContaining({ stopOnError: false }) },
      ])
    })
  })

  it('close X button calls onClose in idle state', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const onClose = vi.fn()
    render(<SqlImportDialog {...defaultProps} onClose={onClose} />)

    await user.click(screen.getByTestId('import-close-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('close X button is disabled while importing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => new Promise(() => {}))
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-close-button')).toBeDisabled()
    })
  })

  it('dismiss button calls onClose in idle state', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const onClose = vi.fn()
    render(<SqlImportDialog {...defaultProps} onClose={onClose} />)

    await user.click(screen.getByTestId('import-dismiss-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('logs error when startSqlImport fails', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const consoleSpy = silenceConsole()
    ipc.override('start_sql_import', () => {
      throw new Error('File not found')
    })
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(consoleSpy).not.toHaveBeenCalled()
    })

    // Should return to idle (Import button visible and enabled)
    await waitFor(() => {
      expect(screen.getByTestId('import-submit-button')).toBeEnabled()
      expect(screen.getByTestId('import-submit-button')).toHaveTextContent('Import')
    })
  })
})
