import type { DataViewPatch } from '../../../../stores/data-view/data-view-types'
import { resultWith } from '../../../helpers/query-store-fixtures'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExportDialog from '../../../../components/dialogs/ExportDialog'
import {
  useQueryStore,
  activeQuerySurfaceRef,
  type ResultPatch,
} from '../../../../stores/query-store'
import { useToastStore } from '../../../../stores/toast-store'
import { ipc, expectToast } from '../../../ipc-mock'
import {
  openListbox as openDropdownListbox,
  pickDropdownOptionByName,
} from '../../../helpers/dropdown-test-utils'
import { makeTabState } from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  EXPORT_PROGRESS_FIXTURES,
  TRUNCATED_RESULT_METRICS,
  type ExportProgressFixture,
} from './ExportDialog.fixtures'
import {
  EXPORT_ALL_CSV_PATH,
  EXPORT_VIEW_CSV_PATH,
  PROGRESS_POLL_TIMEOUT_MS,
  setUpExportDialogTest,
  setExportDestinationPath,
} from './test-helpers'
import type { ExportResultsCallPayload } from './test-helpers'

beforeEach(() => {
  setUpExportDialogTest()
})

describe('ExportDialog — full export of truncated results', () => {
  const TAB = TEST_TAB_ID
  const CONN = TEST_CONNECTION_ID

  let progress: ExportProgressFixture

  function seedResult(overrides: ResultPatch = {}) {
    useQueryStore.setState({
      exportJobs: {},
      tabs: {
        [TAB]: {
          ...makeTabState({ connectionId: CONN, tabStatus: 'success' }),
          results: [
            resultWith(
              overrides,
              resultWith({
                view: {
                  slot: {
                    queryId: 'q-truncated',
                    totalRows: TRUNCATED_RESULT_METRICS.totalRows,
                    viewRowCount: TRUNCATED_RESULT_METRICS.viewRowCount,
                  },
                  prompts: { isExportOpen: true },
                },
                resultStatus: 'success',
                truncated: true,
                rowCeiling: TRUNCATED_RESULT_METRICS.rowCeiling,
              })
            ),
          ],
        },
      },
    })
  }

  function ExportDialogOpenedFromStore() {
    const open = useQueryStore(
      (state) => state.tabs[TAB]?.results[0]?.view.prompts.isExportOpen ?? false
    )
    if (!open) return null
    return (
      <ExportDialog
        connectionId={CONN}
        tabId={TAB}
        resultIndex={0}
        onClose={() => useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))}
      />
    )
  }

  async function openListbox(_user: ReturnType<typeof userEvent.setup>, testId: string) {
    return await openDropdownListbox(testId)
  }

  async function pick(_user: ReturnType<typeof userEvent.setup>, testId: string, name: RegExp) {
    await pickDropdownOptionByName(testId, name)
  }

  async function startAllRowsExport(user: ReturnType<typeof userEvent.setup>) {
    setExportDestinationPath(EXPORT_ALL_CSV_PATH)
    await user.click(screen.getByTestId('export-submit-button'))
    await screen.findByTestId('export-progress')
  }

  beforeEach(() => {
    progress = EXPORT_PROGRESS_FIXTURES.idle
    ipc.override('start_result_export', () => 'job-1')
    ipc.override('get_result_export_progress', () => progress)
    ipc.override('cancel_result_export', () => null)
    useToastStore.setState({ toasts: [] })
  })

  afterEach(() => {
    act(() => {
      useQueryStore.getState().cleanupConnection(CONN, [TAB])
    })
  })

  it('shows the unchanged dialog for untruncated results', async () => {
    const user = userEvent.setup()
    seedResult({ truncated: false })
    render(<ExportDialogOpenedFromStore />)
    expect(screen.queryByTestId('export-rows-select')).not.toBeInTheDocument()
    const listbox = await openListbox(user, 'export-format-select')
    expect(listbox).toHaveTextContent('Excel Spreadsheet (.xlsx)')
    expect(listbox).not.toHaveTextContent('up to 1,048,576 rows')
  })

  it.each(['call', 'locking', 'unknownDatabase'] as const)(
    'offers no Rows choice for a truncated %s result',
    (reason) => {
      seedResult({ fullExportBlockedReason: reason, view: { prompts: { exportScope: 'allRows' } } })
      render(<ExportDialogOpenedFromStore />)
      expect(screen.queryByTestId('export-rows-select')).not.toBeInTheDocument()
      expect(screen.queryByTestId('export-sheet-limit-warning')).not.toBeInTheDocument()
    }
  )

  it('offers the Rows choice with descriptions, defaulting to the current view', async () => {
    const user = userEvent.setup()
    seedResult()
    render(<ExportDialogOpenedFromStore />)

    const rows = screen.getByTestId('export-rows-select')
    expect(rows).toHaveTextContent('Current view · 2,340 rows')
    const listbox = await openListbox(user, 'export-rows-select')
    expect(listbox).toHaveTextContent(
      'Rows in memory, with the current sort and filter. No re-run.'
    )
    expect(listbox).toHaveTextContent(
      'Streams every row to file. Sort and filter are not applied. Not limited by the row ceiling.'
    )
    await pick(user, 'export-rows-select', /All rows · re-runs the query/)
    expect(screen.getByTestId('export-rows-select')).toHaveTextContent(
      'All rows · re-runs the query'
    )

    const formats = await openListbox(user, 'export-format-select')
    expect(formats).toHaveTextContent('Excel (.xlsx) · up to 1,048,576 rows')
  })

  it('preselects All rows when opened from "Export all rows…"', () => {
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<ExportDialogOpenedFromStore />)
    expect(screen.getByTestId('export-rows-select')).toHaveTextContent(
      'All rows · re-runs the query'
    )
  })

  it('warns that sort and filters are ignored, and "Use current view" switches back', async () => {
    const user = userEvent.setup()
    seedResult({
      view: {
        spec: {
          filters: [
            { column: 'a', operator: '==', value: '1' },
            { column: 'b', operator: '!=', value: '2' },
          ],
        },
        prompts: { exportScope: 'allRows' },
      },
    })
    render(<ExportDialogOpenedFromStore />)

    const warning = screen.getByTestId('export-ignored-view-warning')
    expect(warning).toHaveTextContent("Sort and filter aren't applied to all rows.")
    expect(warning).toHaveTextContent('Your 2 filters will be ignored.')
    expect(warning).toHaveAttribute('role', 'status')

    await user.click(screen.getByTestId('export-use-current-view'))
    expect(screen.queryByTestId('export-ignored-view-warning')).not.toBeInTheDocument()
    expect(screen.getByTestId('export-rows-select')).toHaveTextContent('Current view · 2,340 rows')
  })

  it.each<[DataViewPatch['spec'], string]>([
    [{ sort: { column: 'a', direction: 'asc' } }, 'Your sort will be ignored.'],
    [
      {
        sort: { column: 'a', direction: 'desc' },
        filters: [{ column: 'a', operator: '==', value: '1' }],
      },
      'Your sort and 1 filter will be ignored.',
    ],
  ])('names the ignored sort (%#)', (spec, message) => {
    seedResult({ view: { prompts: { exportScope: 'allRows' }, spec: spec } })
    render(<ExportDialogOpenedFromStore />)
    expect(screen.getByTestId('export-ignored-view-warning')).toHaveTextContent(message)
  })

  it('warns about the Excel sheet limit, and "Switch to CSV" changes the format', async () => {
    const user = userEvent.setup()
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<ExportDialogOpenedFromStore />)
    expect(screen.queryByTestId('export-sheet-limit-warning')).not.toBeInTheDocument()

    await pick(user, 'export-format-select', /Excel \(\.xlsx\)/)
    expect(screen.getByTestId('export-sheet-limit-warning')).toHaveTextContent(
      'Excel sheets stop at 1,048,576 rows. Rows past that are not written.'
    )

    await user.click(screen.getByTestId('export-switch-to-csv'))
    expect(screen.getByTestId('export-format-select')).toHaveTextContent('CSV')
    expect(screen.queryByTestId('export-sheet-limit-warning')).not.toBeInTheDocument()
  })

  it('renders the Close and Browse buttons with icons and accessible names', () => {
    seedResult()
    render(<ExportDialogOpenedFromStore />)
    const close = screen.getByRole('button', { name: 'Close' })
    const browse = screen.getByRole('button', { name: 'Browse' })
    for (const button of [close, browse]) {
      const icon = button.querySelector('svg')
      expect(icon).not.toBeNull()
      expect(icon).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it('a current-view export of a truncated result still uses the cached export', async () => {
    const user = userEvent.setup()
    seedResult()
    render(<ExportDialogOpenedFromStore />)
    setExportDestinationPath(EXPORT_VIEW_CSV_PATH)
    await user.click(screen.getByTestId('export-submit-button'))
    await waitFor(() =>
      expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
        expect.objectContaining({
          options: expect.objectContaining({ filePath: EXPORT_VIEW_CSV_PATH }),
        }),
      ])
    )
    expect(ipc.payloads('start_result_export')).toEqual([])
  })

  it('streams all rows with progress, cannot be dismissed, and cancels', async () => {
    const user = userEvent.setup()
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<ExportDialogOpenedFromStore />)
    progress = EXPORT_PROGRESS_FIXTURES.streamingCsv

    await startAllRowsExport(user)
    expect(ipc.payloads('start_result_export')).toEqual([
      expect.objectContaining({
        tabId: TAB,
        queryId: 'q-truncated',
        format: 'csv',
        filePath: EXPORT_ALL_CSV_PATH,
      }),
    ])
    expect(ipc.payloads('export_results')).toEqual([])
    expect(screen.getByText('Exporting all rows…')).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByTestId('export-progress-stats')).toHaveTextContent(
        'Rows written 1,240,000 · 318 MB · 0:42'
      )
    )

    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.getByTestId('export-progress')).toBeInTheDocument()

    const cancel = screen.getByTestId('export-cancel-full-button')
    expect(cancel).toHaveTextContent('Cancel export')
    await user.click(cancel)
    expect(screen.getByTestId('export-cancel-full-button')).toHaveTextContent('Cancelling…')
    expect(screen.getByTestId('export-cancel-full-button')).toBeDisabled()
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-1' }])

    progress = EXPORT_PROGRESS_FIXTURES.cancelledCsv
    const bar = await screen.findByTestId(
      'export-cancelled',
      {},
      { timeout: PROGRESS_POLL_TIMEOUT_MS }
    )
    expect(bar).toHaveTextContent('Export cancelled')
    expect(bar).toHaveTextContent('No file was written.')
  })

  it('shows "Building workbook…" for XLSX until rows flow, then rows and time without MB', async () => {
    const user = userEvent.setup()
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<ExportDialogOpenedFromStore />)
    await pick(user, 'export-format-select', /Excel \(\.xlsx\)/)
    await startAllRowsExport(user)
    await waitFor(() =>
      expect(ipc.calls('get_result_export_progress')).toContainEqual({ jobId: 'job-1' })
    )
    expect(screen.getByTestId('export-progress-stats')).toHaveTextContent('Building workbook…')

    progress = EXPORT_PROGRESS_FIXTURES.streamingXlsx
    await waitFor(
      () =>
        expect(screen.getByTestId('export-progress-stats')).toHaveTextContent(
          /^Rows written 1,500 · 1:05$/
        ),
      { timeout: PROGRESS_POLL_TIMEOUT_MS }
    )
    expect(screen.getByTestId('export-progress-stats')).not.toHaveTextContent('MB')
  })

  it('completion closes the dialog and shows the success toast', async () => {
    const user = userEvent.setup()
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<ExportDialogOpenedFromStore />)
    progress = EXPORT_PROGRESS_FIXTURES.smallRunning
    await startAllRowsExport(user)
    await waitFor(() =>
      expect(screen.getByTestId('export-progress-stats')).toHaveTextContent(
        'Rows written 10 · 0.0 MB · 0:01'
      )
    )

    progress = EXPORT_PROGRESS_FIXTURES.completedLarge
    await waitFor(() => expect(screen.queryByTestId('export-dialog')).not.toBeInTheDocument(), {
      timeout: PROGRESS_POLL_TIMEOUT_MS,
    })
    await expectToast('success', 'Export completed')
    await expectToast('success', '250,000 rows saved to /tmp/all.csv')
  })

  it('a failure shows the error bar, moves focus to it, toasts, and Try again restarts', async () => {
    const user = userEvent.setup()
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<ExportDialogOpenedFromStore />)
    progress = EXPORT_PROGRESS_FIXTURES.failedDeadlock
    setExportDestinationPath(EXPORT_ALL_CSV_PATH)
    await user.click(screen.getByTestId('export-submit-button'))

    const bar = await screen.findByTestId('export-failed')
    expect(bar).toHaveTextContent('Export failed')
    expect(bar).toHaveTextContent('Query failed: Deadlock found')
    expect(bar).toHaveTextContent('No file was written.')
    await waitFor(() => expect(bar).toHaveFocus())
    await expectToast('error', 'Export failed')

    progress = EXPORT_PROGRESS_FIXTURES.restarted
    await user.click(screen.getByTestId('export-try-again'))
    await screen.findByTestId('export-progress')
    expect(ipc.payloads('start_result_export')).toEqual([
      expect.objectContaining({ filePath: EXPORT_ALL_CSV_PATH }),
      expect.objectContaining({ filePath: EXPORT_ALL_CSV_PATH }),
    ])
  })

  it('closing on a tab switch keeps the export running, and reopening shows its progress', async () => {
    const user = userEvent.setup()
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<ExportDialogOpenedFromStore />)
    progress = EXPORT_PROGRESS_FIXTURES.tabSwitchRunning
    await startAllRowsExport(user)

    act(() => {
      useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))
    })
    expect(screen.queryByTestId('export-dialog')).not.toBeInTheDocument()
    expect(ipc.calls('cancel_result_export')).toEqual([])

    let polledWhileClosed = false
    ipc.override('get_result_export_progress', () => {
      polledWhileClosed = true
      return progress
    })
    await waitFor(() => expect(polledWhileClosed).toBe(true), {
      timeout: PROGRESS_POLL_TIMEOUT_MS,
    })

    act(() => {
      useQueryStore.getState().openExportDialog(activeQuerySurfaceRef(TAB), 'allRows')
    })
    expect(await screen.findByTestId('export-progress')).toBeInTheDocument()
    expect(screen.getByTestId('export-progress-stats')).toHaveTextContent('Rows written 5')
  })
})
