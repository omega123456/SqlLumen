import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LogExportDialog } from '../../../components/settings/LogExportDialog'
import { expectToast, ipc } from '../../ipc-mock'
import { setInputValue } from '../../helpers/dom-test-utils'
import { _resetToastTimeoutsForTests, useToastStore } from '../../../stores/toast-store'

const EXPORTED_LOG_COUNT = 42
const FIRST_WEEK_EXPORT_REQUEST = {
  startTimestamp: '2026-06-01',
  endTimestamp: '2026-06-07',
  filePath: '/tmp/sql-lumen-logs.csv',
}

async function pickDate(
  user: ReturnType<typeof userEvent.setup>,
  testId: string,
  dayLabel: string
) {
  await user.click(screen.getByTestId(testId))
  const dialogs = await screen.findAllByRole('dialog', { name: 'Choose Date' })
  const dialog = dialogs[dialogs.length - 1]
  if (!dialog) {
    throw new Error('Date picker dialog not found')
  }
  await user.click(within(dialog).getByRole('gridcell', { name: dayLabel }))
}

describe('LogExportDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-06-15T10:00:00Z'))
    ipc.override('plugin:dialog|save', () => '/tmp/sql-lumen-logs.csv')
    ipc.override('export_logs', () => EXPORTED_LOG_COUNT)
    useToastStore.setState({ toasts: [] })
    _resetToastTimeoutsForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('disables export and shows validation for incomplete or oversized ranges', async () => {
    render(<LogExportDialog isOpen={true} onClose={vi.fn()} />)

    const exportButton = screen.getByTestId('log-export-submit-button')
    expect(exportButton).toBeDisabled()
    expect(screen.getByTestId('log-export-validation')).toHaveTextContent(
      'Select both a start and end date.'
    )

    setInputValue('log-export-from-input', '2026-06-01')
    setInputValue('log-export-to-input', '2026-06-08')

    expect(exportButton).toBeDisabled()
    expect(screen.getByTestId('log-export-validation')).toHaveTextContent(
      'Select a date range of 7 days or fewer.'
    )

    setInputValue('log-export-to-input', '2026-06-07')

    expect(exportButton).toBeEnabled()
    expect(screen.getByTestId('log-export-validation')).toHaveTextContent('Up to 7 days inclusive.')
  })

  it('blocks dismissal and shows a spinner while export is in progress', async () => {
    let resolveExport: (value: number) => void = () => {
      throw new Error('export promise resolver was not assigned')
    }
    ipc.override(
      'export_logs',
      () =>
        new Promise<number>((resolve) => {
          resolveExport = resolve
        })
    )

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const onClose = vi.fn()
    render(<LogExportDialog isOpen={true} onClose={onClose} />)

    await pickDate(user, 'log-export-from-input', 'Choose Monday, June 1st, 2026')
    await pickDate(user, 'log-export-to-input', 'Choose Sunday, June 7th, 2026')

    await user.click(screen.getByTestId('log-export-submit-button'))

    await waitFor(() => {
      expect(screen.getByTestId('log-export-submit-button')).toBeDisabled()
      expect(screen.getByTestId('log-export-cancel-button')).toBeDisabled()
      expect(screen.getByTestId('log-export-submit-button')).toHaveTextContent('Exporting...')
      expect(screen.getByTestId('log-export-dialog')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByTestId('log-export-dialog'))
    await user.keyboard('{Escape}')

    expect(onClose).not.toHaveBeenCalled()

    resolveExport(EXPORTED_LOG_COUNT)

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledExactlyOnceWith()
    })
  })

  it('exports logs with the selected dates, closes on success, and shows a toast', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const onClose = vi.fn()
    render(<LogExportDialog isOpen={true} onClose={onClose} />)

    await pickDate(user, 'log-export-from-input', 'Choose Monday, June 1st, 2026')
    await pickDate(user, 'log-export-to-input', 'Choose Sunday, June 7th, 2026')

    await user.click(screen.getByTestId('log-export-submit-button'))

    await waitFor(() => {
      expect(ipc.payloads('export_logs')).toEqual([FIRST_WEEK_EXPORT_REQUEST])
    })

    expect(onClose).toHaveBeenCalledExactlyOnceWith()
    await expectToast('success', 'Export completed')
  })

  it('stays open and idle when the save dialog is cancelled', async () => {
    ipc.override('plugin:dialog|save', () => null)

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const onClose = vi.fn()
    render(<LogExportDialog isOpen={true} onClose={onClose} />)

    await pickDate(user, 'log-export-from-input', 'Choose Monday, June 1st, 2026')
    await pickDate(user, 'log-export-to-input', 'Choose Sunday, June 7th, 2026')

    await user.click(screen.getByTestId('log-export-submit-button'))

    await waitFor(() => {
      expect(ipc.calls('plugin:dialog|save')).toEqual([
        {
          options: {
            defaultPath: 'sqllumen_logs_2026-06-01_2026-06-07.csv',
            filters: [{ name: 'CSV files', extensions: ['csv'] }],
          },
        },
      ])
    })

    expect(ipc.payloads('export_logs')).toEqual([])
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('log-export-submit-button')).toBeEnabled()
    expect(screen.getByTestId('log-export-cancel-button')).toBeEnabled()
  })

  it('exports using local calendar dates so non-UTC users keep the selected inclusive days', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(<LogExportDialog isOpen={true} onClose={vi.fn()} />)

    setInputValue('log-export-from-input', '2026-06-01')
    setInputValue('log-export-to-input', '2026-06-07')

    await user.click(screen.getByTestId('log-export-submit-button'))

    await waitFor(() => {
      expect(ipc.payloads('export_logs')).toEqual([FIRST_WEEK_EXPORT_REQUEST])
    })
  })
})
