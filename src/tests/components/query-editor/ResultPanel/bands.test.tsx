import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ResultPanel } from '../../../../components/query-editor/ResultPanel'
import { useQueryStore } from '../../../../stores/query-store'
import { expectToast, ipc } from '../../../ipc-mock'
import { DEFAULT_ROW_CEILING } from '../../../helpers/shared-ipc-fixtures'
import { seedResultWindow } from '../../../../lib/result-window-cache'
import type { FullExportBlockedReason } from '../../../../types/schema'
import {
  seedDefaultResultPanelTab,
  setResultPanelPatch,
  spyOnResultPanelViews,
} from './test-helpers'

const EXPORTED_ROW_COUNT = 2_345_678
const FAILED_WINDOW_START = 12_000
const FAILED_WINDOW_END = 13_000
const EXPIRED_FAILED_WINDOW_END = 500
const RUN_FILE_PATH = '/tmp/run.md'

describe('ResultPanel — band slot (wireframes 1, 1b and 2)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    spyOnResultPanelViews()
    seedDefaultResultPanelTab()
  })

  it('shows no band for an untruncated result without failures', () => {
    render(<ResultPanel tabId="tab1" connectionId="c1" />)
    expect(screen.queryByTestId('result-band-slot')).not.toBeInTheDocument()
  })

  it('announces a truncated re-runnable result politely with "Export all rows…"', async () => {
    const user = userEvent.setup()
    setResultPanelPatch({
      truncated: true,
      rowCeiling: DEFAULT_ROW_CEILING,
      view: { slot: { totalRows: DEFAULT_ROW_CEILING, viewRowCount: DEFAULT_ROW_CEILING } },
    })
    render(<ResultPanel tabId="tab1" connectionId="c1" />)

    const band = screen.getByTestId('result-truncation-band')
    expect(band).toHaveAttribute('role', 'status')
    expect(band).toHaveAttribute('aria-live', 'polite')
    expect(band).toHaveAttribute('data-severity', 'warning')
    expect(band).toHaveTextContent('Showing the first 100,000 rows')
    expect(band).toHaveTextContent(
      'Result truncated. This query returned more rows than the maximum rows kept per result.'
    )
    expect(band.querySelector('[aria-label="Close"], [data-testid*="dismiss"]')).toBeNull()

    await user.click(screen.getByTestId('truncation-export-all'))
    const after = useQueryStore.getState().tabs.tab1.results[0]
    expect(after.view.prompts.isExportOpen).toBe(true)
    expect(after.view.prompts.exportScope).toBe('allRows')
  })

  it('points a truncated result from a full run at the run file, which has every row', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    setResultPanelPatch(
      {
        truncated: true,
        rowCeiling: DEFAULT_ROW_CEILING,
        view: { slot: { totalRows: DEFAULT_ROW_CEILING, viewRowCount: DEFAULT_ROW_CEILING } },
        exportedRowCount: EXPORTED_ROW_COUNT,
      },
      {
        runExport: {
          runId: 'run-1',
          runFilePath: RUN_FILE_PATH,
          progress: null,
          isActive: false,
        },
      }
    )
    render(<ResultPanel tabId="tab1" connectionId="c1" />)

    const band = screen.getByTestId('result-truncation-band')
    expect(band).toHaveAttribute('aria-live', 'polite')
    expect(band).toHaveTextContent('Showing the first 100,000 of 2,345,678 rows')
    expect(band).toHaveTextContent(
      "The run file has every row, in query order. Sort and filter don't apply."
    )
    expect(screen.queryByTestId('truncation-export-all')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('truncation-copy-run-path'))
    await waitFor(() => expectToast('success', 'Run file path copied'))
  })

  it.each<[FullExportBlockedReason, string]>([
    [
      'call',
      'Result truncated. Exporting all rows would run this stored procedure again and repeat its changes. To keep more rows in future runs, raise Maximum rows kept per result in Settings.',
    ],
    [
      'locking',
      'Result truncated. Exporting all rows would run this locking query again and take its locks again. To export every row, remove the locking clause and run the query again.',
    ],
    [
      'unknownDatabase',
      "Result truncated. The database this query ran in couldn't be recorded, so all rows can't be exported. Run the query again to enable full export.",
    ],
  ])('explains why a truncated %s result has no full export (wireframe 1b)', (reason, copy) => {
    setResultPanelPatch({
      truncated: true,
      rowCeiling: DEFAULT_ROW_CEILING,
      view: { slot: { totalRows: DEFAULT_ROW_CEILING, viewRowCount: DEFAULT_ROW_CEILING } },
      fullExportBlockedReason: reason,
    })
    render(<ResultPanel tabId="tab1" connectionId="c1" />)
    const band = screen.getByTestId('result-truncation-band')
    expect(band).toHaveAttribute('role', 'status')
    expect(band).toHaveTextContent('Showing the first 100,000 rows')
    expect(band).toHaveTextContent(copy)
    expect(screen.queryByTestId('truncation-export-all')).not.toBeInTheDocument()
  })

  it('shows the window failure band below the truncation band, and Retry refetches', async () => {
    const user = userEvent.setup()
    setResultPanelPatch({
      truncated: true,
      rowCeiling: DEFAULT_ROW_CEILING,
      view: {
        slot: { totalRows: DEFAULT_ROW_CEILING, viewRowCount: DEFAULT_ROW_CEILING },
        window: { failedRange: [FAILED_WINDOW_START, FAILED_WINDOW_END] },
      },
    })
    seedResultWindow({
      route: 'query',
      connectionId: 'c1',
      tabId: 'tab1',
      resultIndex: 0,
      queryId: 'q-1',
      viewVersion: useQueryStore.getState().tabs.tab1.results[0].view.slot.viewVersion,
      viewRowCount: DEFAULT_ROW_CEILING,
      columns: [],
      window: { offset: 0, rows: [], baseIndices: [] },
    })
    render(<ResultPanel tabId="tab1" connectionId="c1" />)

    const slot = screen.getByTestId('result-band-slot')
    const bands = Array.from(slot.children).map((child) => child.getAttribute('data-testid'))
    expect(bands).toEqual(['result-truncation-band', 'result-window-error-band'])
    const failure = screen.getByTestId('result-window-error-band')
    expect(failure).toHaveAttribute('data-severity', 'error')
    expect(failure).toHaveTextContent("Couldn't load rows 12,001–13,000")
    expect(failure).toHaveTextContent('Retry to load these rows.')
    await user.click(screen.getByTestId('window-error-retry'))
    await waitFor(() =>
      expect(screen.queryByTestId('result-window-error-band')).not.toBeInTheDocument()
    )
  })

  it('shows the view-change failure band with the backend message and Retry', async () => {
    const user = userEvent.setup()
    setResultPanelPatch({
      view: { spec: { error: "Sort column 'x' not found" } },
    })
    render(<ResultPanel tabId="tab1" connectionId="c1" />)
    const band = screen.getByTestId('result-view-error-band')
    expect(band).toHaveTextContent("Couldn't apply sort or filter")
    expect(band).toHaveTextContent("Sort column 'x' not found")
    await user.click(screen.getByTestId('view-error-retry'))
    await waitFor(() =>
      expect(ipc.payloads('set_result_view')).toEqual([
        expect.objectContaining({ queryId: 'q-1' }),
      ])
    )
  })

  it('routes an expired result to the Results expired block instead of a band', () => {
    setResultPanelPatch({
      view: {
        residency: { isExpired: true },
        window: { failedRange: [0, EXPIRED_FAILED_WINDOW_END] },
      },
    })
    render(<ResultPanel tabId="tab1" connectionId="c1" />)
    expect(screen.getByText('Results expired')).toBeInTheDocument()
    expect(screen.queryByTestId('result-window-error-band')).not.toBeInTheDocument()
  })
})
