import type { DataViewPatch } from '../../../stores/data-view/data-view-types'
import { resultWith } from '../../helpers/query-store-fixtures'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExportDialog from '../../../components/dialogs/ExportDialog'
import { useQueryStore, activeQuerySurfaceRef, type ResultPatch } from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import { ipc, expectToast } from '../../ipc-mock'
import { setInputValue } from '../../helpers/dom-test-utils'
import {
  openListbox as openDropdownListbox,
  pickDropdownOptionByName,
} from '../../helpers/dropdown-test-utils'
import { makeTabState } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { EXPORT_PROGRESS_FIXTURES, type ExportProgressFixture } from './ExportDialog.fixtures'

const EXPORT_CSV_PATH = '/tmp/export.csv'
const EXPORT_SQL_PATH = '/tmp/export.sql'
const EXPORT_ALL_CSV_PATH = '/tmp/all.csv'
const EXPORT_VIEW_CSV_PATH = '/tmp/view.csv'
const IPC_WAIT_TIMEOUT_MS = 5000
const EXPORT_TEST_TIMEOUT_MS = 15000
const PROGRESS_POLL_TIMEOUT_MS = 1500

interface ExportResultsCallPayload {
  connectionId?: string
  tabId?: string
  resultIndex?: number
  rowIndices?: number[]
  options?: Record<string, unknown>
}

beforeEach(() => {
  // Default: export_results returns success; plugin:dialog|save returns a path
  ipc.override('export_results', () => ({ bytesWritten: 1024, rowsExported: 5 }))
  ipc.override('plugin:dialog|save', () => '/mock/path/export.csv')
  useQueryStore.setState({ tabs: {} })
})

const EXPORT_FORMAT_REGEX: Record<'csv' | 'json' | 'xlsx' | 'sql-insert', RegExp> = {
  csv: /CSV \(Comma Separated Values\)/,
  json: /JSON \(JavaScript Object Notation\)/,
  xlsx: /Excel \(\.xlsx\)/,
  'sql-insert': /SQL INSERT statements/,
}

const EXPORT_FORMAT_LABELS = {
  csv: 'CSV (Comma Separated Values)',
  json: 'JSON (JavaScript Object Notation)',
  xlsx: 'Excel (.xlsx)',
  'sql-insert': 'SQL INSERT statements',
} as const

const EXPORT_FORMAT_DESCRIPTIONS = [
  'Comma Separated Values',
  'JSON array of objects',
  'Excel Spreadsheet (.xlsx)',
  'SQL INSERT statements',
] as const

async function pickExportFormat(
  _user: ReturnType<typeof userEvent.setup>,
  formatKey: keyof typeof EXPORT_FORMAT_REGEX
) {
  await pickDropdownOptionByName('export-format-select', EXPORT_FORMAT_REGEX[formatKey])
}

async function openExportFormatListbox(_user: ReturnType<typeof userEvent.setup>) {
  return await openDropdownListbox('export-format-select')
}

function setExportDestinationPath(path: string) {
  setInputValue('export-file-path-input', path)
}

describe('ExportDialog', () => {
  const defaultProps = {
    connectionId: TEST_CONNECTION_ID,
    tabId: TEST_TAB_ID,
    onClose: vi.fn(),
  }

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

  it(
    'export button calls exportResults IPC with correct options',
    async () => {
      const user = userEvent.setup()
      const onClose = vi.fn()
      render(<ExportDialog {...defaultProps} onClose={onClose} />)

      setExportDestinationPath(EXPORT_CSV_PATH)

      const exportButton = screen.getByTestId('export-submit-button')
      await user.click(exportButton)

      await waitFor(
        () => {
          expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
            expect.objectContaining({
              connectionId: TEST_CONNECTION_ID,
              tabId: TEST_TAB_ID,
              options: expect.objectContaining({
                format: 'csv',
                filePath: EXPORT_CSV_PATH,
                includeHeaders: true,
              }),
            }),
          ])
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )

      await waitFor(
        () => {
          expect(onClose).toHaveBeenCalled()
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('submits when the dialog form is submitted from the destination field flow', async () => {
    render(<ExportDialog {...defaultProps} />)

    setExportDestinationPath(EXPORT_CSV_PATH)
    fireEvent.submit(screen.getByTestId('export-dialog-panel'))

    await waitFor(() => {
      expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
        expect.objectContaining({
          options: expect.objectContaining({ filePath: EXPORT_CSV_PATH }),
        }),
      ])
    })
  })

  it(
    'passes tableName when format is sql-insert',
    async () => {
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      await pickExportFormat(user, 'sql-insert')

      setExportDestinationPath(EXPORT_SQL_PATH)

      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
            expect.objectContaining({
              options: expect.objectContaining({
                format: 'sql-insert',
                tableName: 'exported_results',
              }),
            }),
          ])
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('cancel button calls onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<ExportDialog {...defaultProps} onClose={onClose} />)

    await user.click(screen.getByTestId('export-cancel-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it(
    'shows error display when export fails',
    async () => {
      ipc.override('export_results', () => {
        throw new Error('Export failed: disk full')
      })
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(screen.getByTestId('export-error')).toHaveTextContent('Export failed: disk full')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('marks the targeted result expired when export returns results_expired', async () => {
    ipc.override('export_results', () => {
      throw new Error('results_expired: Cached results are no longer available.')
    })
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          content: 'SELECT 1; SELECT 2;',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              lastExecutedSql: 'SELECT 1',
              view: { slot: { queryId: 'q-1' } },
            }),
            resultWith({
              resultStatus: 'success',
              lastExecutedSql: 'SELECT 2',
              view: { slot: { queryId: 'q-2' } },
            }),
          ],
        }),
      },
    })
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} resultIndex={1} />)

    setExportDestinationPath(EXPORT_CSV_PATH)
    await user.click(screen.getByTestId('export-submit-button'))

    await waitFor(() => {
      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.results[0]?.view.residency.isExpired).toBe(
        false
      )
      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.results[1]?.view.residency.isExpired).toBe(
        true
      )
    })
  })

  it(
    'export button is disabled during export (loading state)',
    async () => {
      ipc.override('export_results', () => new Promise(() => {}))
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          const exportButton = screen.getByTestId('export-submit-button')
          expect(exportButton).toBeDisabled()
          expect(exportButton).toHaveTextContent('Exporting...')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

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

  it(
    'unchecking headers sends includeHeaders: false',
    async () => {
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      await user.click(screen.getByTestId('export-include-headers-checkbox'))

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
            expect.objectContaining({
              options: expect.objectContaining({ includeHeaders: false }),
            }),
          ])
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('browse button calls Tauri save dialog', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('export-browse-button'))

    await waitFor(() => {
      const input = screen.getByTestId<HTMLInputElement>('export-file-path-input')
      expect(input.value).toBe('/mock/path/export.csv')
    })
  })

  it(
    'onExport callback is called instead of built-in export',
    async () => {
      const user = userEvent.setup()
      const onExport = vi.fn().mockResolvedValue(undefined)
      const onClose = vi.fn()
      render(<ExportDialog {...defaultProps} onClose={onClose} onExport={onExport} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(onExport).toHaveBeenCalledWith({
            format: 'csv',
            filePath: EXPORT_CSV_PATH,
            includeHeaders: true,
            tableName: 'exported_results',
          })
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
      expect(ipc.payloads('export_results')).toEqual([])
      await waitFor(
        () => {
          expect(onClose).toHaveBeenCalled()
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('defaultTableName prop sets initial table name', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} defaultTableName="users" />)

    const listbox = await openExportFormatListbox(user)
    fireEvent.click(
      within(listbox).getByRole('option', { name: EXPORT_FORMAT_LABELS['sql-insert'] })
    )

    await waitFor(() => {
      expect(screen.getByTestId('export-table-name-input')).toHaveValue('users')
    })
  })

  it('renders without removed sizing props', () => {
    render(<ExportDialog {...defaultProps} />)
    expect(screen.getByTestId('export-dialog')).toBeInTheDocument()
  })

  it(
    'shows error message for non-Error thrown value',
    async () => {
      ipc.override('export_results', () => {
        throw 'string error'
      })
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(screen.getByTestId('export-error')).toHaveTextContent('string error')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('export does nothing when file path is empty', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    const exportButton = screen.getByTestId('export-submit-button')
    expect(exportButton).toBeDisabled()
    await user.click(exportButton)

    expect(ipc.payloads('export_results')).toEqual([])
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
    'onExport callback error is displayed',
    async () => {
      const user = userEvent.setup()
      const onExport = vi.fn().mockRejectedValue(new Error('Custom export failed'))
      render(<ExportDialog {...defaultProps} onExport={onExport} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(screen.getByTestId('export-error')).toHaveTextContent('Custom export failed')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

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

  it(
    'never passes rowIndices: the backend exports the current view',
    async () => {
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          const exportCalls = ipc.payloads<ExportResultsCallPayload>('export_results')
          expect(exportCalls).toEqual([
            expect.objectContaining({
              options: expect.objectContaining({ format: 'csv' }),
            }),
          ])
          expect('rowIndices' in exportCalls[0]).toBe(false)
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )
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
                  slot: { queryId: 'q-truncated', totalRows: 100_000, viewRowCount: 2_340 },
                  prompts: { isExportOpen: true },
                },
                resultStatus: 'success',
                truncated: true,
                rowCeiling: 100_000,
              })
            ),
          ],
        },
      },
    })
  }

  /** Renders the dialog while the store says it is open, as ResultPanel does. */
  function Harness() {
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
    // Stop any polling left running.
    act(() => {
      useQueryStore.getState().cleanupConnection(CONN, [TAB])
    })
  })

  it('shows the unchanged dialog for untruncated results', async () => {
    const user = userEvent.setup()
    seedResult({ truncated: false })
    render(<Harness />)
    expect(screen.queryByTestId('export-rows-select')).not.toBeInTheDocument()
    const listbox = await openListbox(user, 'export-format-select')
    expect(listbox).toHaveTextContent('Excel Spreadsheet (.xlsx)')
    expect(listbox).not.toHaveTextContent('up to 1,048,576 rows')
  })

  it.each(['call', 'locking', 'unknownDatabase'] as const)(
    'offers no Rows choice for a truncated %s result',
    (reason) => {
      seedResult({ fullExportBlockedReason: reason, view: { prompts: { exportScope: 'allRows' } } })
      render(<Harness />)
      expect(screen.queryByTestId('export-rows-select')).not.toBeInTheDocument()
      expect(screen.queryByTestId('export-sheet-limit-warning')).not.toBeInTheDocument()
    }
  )

  it('offers the Rows choice with descriptions, defaulting to the current view', async () => {
    const user = userEvent.setup()
    seedResult()
    render(<Harness />)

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
    render(<Harness />)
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
    render(<Harness />)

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
    render(<Harness />)
    expect(screen.getByTestId('export-ignored-view-warning')).toHaveTextContent(message)
  })

  it('warns about the Excel sheet limit, and "Switch to CSV" changes the format', async () => {
    const user = userEvent.setup()
    seedResult({ view: { prompts: { exportScope: 'allRows' } } })
    render(<Harness />)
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
    render(<Harness />)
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
    render(<Harness />)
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
    render(<Harness />)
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
    render(<Harness />)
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
    render(<Harness />)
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
    render(<Harness />)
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
    render(<Harness />)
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
