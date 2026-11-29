import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SqlImportDialog from '../../../../components/dialogs/SqlImportDialog'
import { ipc, expectToast } from '../../../ipc-mock'
import {
  MOCK_PROGRESS_RUNNING,
  MOCK_PROGRESS_COMPLETED,
  MOCK_PROGRESS_COMPLETED_WITH_ERRORS,
  MOCK_PROGRESS_FAILED,
  MOCK_PROGRESS_CANCELLED,
  setUpSqlImportDialogTest,
  cleanUpSqlImportDialogTest,
  defaultProps,
} from './test-helpers'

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
  it('shows "Importing..." and disables Import button while running', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    // Make get_import_progress hang so status stays running
    ipc.override('get_import_progress', () => new Promise(() => {}))
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-submit-button')).toHaveTextContent('Importing...')
      expect(screen.getByTestId('import-submit-button')).toBeDisabled()
    })
  })

  it('shows Cancel Import button while importing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => new Promise(() => {}))
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-cancel-button')).toBeInTheDocument()
    })
  })

  it('cancel button calls cancel_import IPC with job ID', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_RUNNING)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(ipc.calls('get_import_progress')).toEqual([{ jobId: 'job-1' }])
    })
    await waitFor(() => {
      expect(screen.getByTestId('import-cancel-button')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('import-cancel-button'))

    await waitFor(() => {
      expect(ipc.calls('cancel_import')).toEqual([{ jobId: 'job-1' }])
    })
  })

  it('shows progress bar and count when progress is available', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_RUNNING)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-progress')).toBeInTheDocument()
      expect(screen.getByTestId('import-progress')).toHaveTextContent('42 / 100 statements')
      expect(screen.getByTestId('import-progress')).toHaveTextContent('42%')
    })
  })

  it('shows success status when completed without errors', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-status')).toHaveTextContent('Import completed successfully')
    })

    // Should show Close button (not Import or Cancel)
    expect(screen.getByTestId('import-done-button')).toBeInTheDocument()
    // Import button should not be shown
    expect(screen.queryByTestId('import-submit-button')).not.toBeInTheDocument()
  })

  it('shows completed with errors when import completes but has errors', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED_WITH_ERRORS)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-status')).toHaveTextContent(
        'Import completed with 2 errors'
      )
    })

    // Error list should be visible
    expect(screen.getByTestId('import-error-list')).toBeInTheDocument()
    expect(screen.getByTestId('import-error-0')).toHaveTextContent("Table 'missing_tbl'")
    expect(screen.getByTestId('import-error-1')).toHaveTextContent("Unknown column 'bad_col'")
  })

  it('shows failed status when stop-on-error triggers failure', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_FAILED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-status')).toHaveTextContent('Import stopped due to error')
    })

    // Error list should be visible
    expect(screen.getByTestId('import-error-list')).toBeInTheDocument()
    expect(screen.getByTestId('import-error-0')).toHaveTextContent('Permission denied')
  })

  it('shows cancelled status when import was cancelled', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_CANCELLED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-status')).toHaveTextContent('Import was cancelled')
    })
  })

  it('done button calls onClose when terminal', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const onClose = vi.fn()
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED)
    render(<SqlImportDialog {...defaultProps} onClose={onClose} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-done-button')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('import-done-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('disables stop-on-error checkbox while importing', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => new Promise(() => {}))
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-stop-on-error')).toBeDisabled()
    })
  })

  it('disables stop-on-error checkbox when terminal', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-stop-on-error')).toBeDisabled()
    })
  })

  it('error items display SQL preview when available', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED_WITH_ERRORS)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-error-0')).toHaveTextContent('INSERT INTO missing_tbl ...')
    })
  })

  it('displays 100% progress when completed', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('import-progress')).toHaveTextContent('100 / 100 statements')
      expect(screen.getByTestId('import-progress')).toHaveTextContent('100%')
    })
  })

  it('shows success toast when import completes without errors', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(async () => {
      await expectToast('success', 'Import completed')
    })
  })

  it('shows warning toast when import completes with errors', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_COMPLETED_WITH_ERRORS)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(async () => {
      await expectToast('warning', 'Import completed with errors')
    })
  })

  it('shows error toast when import fails', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_FAILED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(async () => {
      await expectToast('error', 'Import failed')
    })
  })

  it('shows warning toast when import is cancelled', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    ipc.override('get_import_progress', () => MOCK_PROGRESS_CANCELLED)
    render(<SqlImportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('import-submit-button'))

    await waitFor(async () => {
      await expectToast('warning', 'Import cancelled')
    })
  })
})
