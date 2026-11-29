import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc, expectToast } from '../../ipc-mock'
import {
  useQueryStore,
  RESULT_EXPORT_POLL_MS,
  activeQuerySurfaceRef,
} from '../../../stores/query-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { flat, makeTabState } from '../../helpers/query-test-utils'
import { registerQueryStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import {
  CANCELLED_ROWS_WRITTEN,
  EXCEL_SHEET_LIMIT_ROWS_WRITTEN,
  EXPORT_BYTES_PER_ROW,
  EXPORT_COMPLETED_ROWS_WRITTEN,
  EXPORT_POLL_ROWS_WRITTEN,
  FAILED_ROWS_WRITTEN,
  INACTIVE_TAB_ROWS_WRITTEN,
  POLLS_AFTER_COMPLETION,
  POLLS_WHILE_RUNNING,
  RERUN_ROWS_WRITTEN,
} from './store.fixtures'

registerQueryStoreSetup()

// ---------------------------------------------------------------------------
// Streaming full export job (Phase 2, D22): owned and polled by the store.
// ---------------------------------------------------------------------------

describe('full export job', () => {
  const TAB = 'tab-export'
  const CONN = 'conn-export'
  const REQUEST = {
    connectionId: CONN,
    resultIndex: 0,
    format: 'csv' as const,
    filePath: '/tmp/all.csv',
    includeHeaders: true,
  }
  const TRUNCATED_EXPORT_START_PAYLOAD = {
    connectionId: CONN,
    tabId: TAB,
    resultIndex: 0,
    queryId: 'q-truncated',
    format: 'csv',
    filePath: '/tmp/all.csv',
    includeHeaders: true,
    tableName: null,
  }

  type Progress = {
    status: 'running' | 'completed' | 'cancelled' | 'failed'
    rowsWritten: number
    bytesWritten: number
    elapsedMs: number
    stoppedAtSheetLimit: boolean
    error: string | null
  }
  let progress: Progress

  const running = (rowsWritten: number): Progress => ({
    status: 'running',
    rowsWritten: rowsWritten,
    bytesWritten: rowsWritten * EXPORT_BYTES_PER_ROW,
    elapsedMs: 1_000,
    stoppedAtSheetLimit: false,
    error: null,
  })

  function seedTruncatedTab(tabId = TAB, exportDialogOpen = true) {
    useQueryStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [tabId]: {
          ...makeTabState({ connectionId: CONN, tabStatus: 'success' }),
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q-truncated', totalRows: 5, viewRowCount: 5 },
                prompts: { isExportOpen: exportDialogOpen, exportScope: 'allRows' },
              },
              truncated: true,
              rowCeiling: 5,
            }),
          ],
        },
      },
    }))
  }

  const job = (tabId = TAB) => useQueryStore.getState().exportJobs[tabId]
  const progressCalls = () => ipc.calls('get_result_export_progress').length

  beforeEach(() => {
    vi.useFakeTimers()
    _resetToastTimeoutsForTests()
    useToastStore.setState({ toasts: [] })
    useQueryStore.setState({ exportJobs: {} })
    progress = running(0)
    ipc.override('start_result_export', () => 'job-1')
    ipc.override('get_result_export_progress', () => progress)
    ipc.override('cancel_result_export', () => null)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function startAndFirstPoll(tabId = TAB) {
    await useQueryStore.getState().startFullExport(tabId, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
  }

  it('starts the export for the result, polls progress, and completes with a toast', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    expect(ipc.payloads('start_result_export')).toEqual([TRUNCATED_EXPORT_START_PAYLOAD])
    expect(job()).toMatchObject({ jobId: 'job-1', status: 'running', queryId: 'q-truncated' })
    expect(job()?.progress?.rowsWritten).toBe(0)

    progress = running(EXPORT_POLL_ROWS_WRITTEN)
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    expect(job()?.progress?.rowsWritten).toBe(EXPORT_POLL_ROWS_WRITTEN)

    progress = { ...running(EXPORT_COMPLETED_ROWS_WRITTEN), status: 'completed' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    expect(job()).toBeUndefined()
    expect(flat(TAB).view.prompts.isExportOpen).toBe(false)
    await expectToast('success', 'Export completed')
    await expectToast('success', '250,000 rows saved to /tmp/all.csv')

    // Polling stopped.
    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_AFTER_COMPLETION)
    expect(progressCalls()).toBe(calls)
  })

  it('mentions the Excel sheet limit and a failed database restore', async () => {
    seedTruncatedTab()
    progress = {
      ...running(EXCEL_SHEET_LIMIT_ROWS_WRITTEN),
      status: 'completed',
      stoppedAtSheetLimit: true,
      error: "The session couldn't switch back to database 'crm': denied",
    }
    await startAndFirstPoll()

    await expectToast('success', "Stopped at Excel's 1,048,576-row limit.")
    await expectToast('warning', "couldn't switch back to database 'crm'")
  })

  it('keeps polling and never cancels when the dialog closes on a tab switch', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()
    // ResultPanel closes the dialog whenever its tab goes inactive.
    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))

    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_WHILE_RUNNING)
    expect(progressCalls()).toBeGreaterThan(calls)
    expect(ipc.calls('cancel_result_export')).toEqual([])
    expect(job()?.status).toBe('running')

    // Completion while the tab is inactive still shows the toast.
    progress = { ...running(INACTIVE_TAB_ROWS_WRITTEN), status: 'completed' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    await expectToast('success', '42 rows saved to /tmp/all.csv')
    expect(job()).toBeUndefined()
  })

  it('cleanupTab cancels a running export and stops polling', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    useQueryStore.getState().cleanupTab(CONN, TAB)
    await vi.advanceTimersByTimeAsync(0)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-1' }])
    expect(job()).toBeUndefined()
    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_WHILE_RUNNING)
    expect(progressCalls()).toBe(calls)
  })

  it('cleanupConnection stops polling and drops the job without cancelling', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    useQueryStore.getState().cleanupConnection(CONN, [TAB])
    expect(job()).toBeUndefined()
    const calls = progressCalls()
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS * POLLS_WHILE_RUNNING)
    expect(progressCalls()).toBe(calls)
    expect(ipc.calls('cancel_result_export')).toEqual([])
  })

  it('survives a re-run in the same tab and still shows its completion toast', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    await useQueryStore.getState().executeQuery(CONN, TAB, 'SELECT id FROM t')
    expect(flat(TAB).view.slot.queryId).toBe('q-mock')
    expect(job()).toMatchObject({ jobId: 'job-1', status: 'running', queryId: 'q-truncated' })

    progress = { ...running(RERUN_ROWS_WRITTEN), status: 'completed' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    await expectToast('success', '9 rows saved to /tmp/all.csv')
  })

  it('a failure shows showErrorToast and keeps the state while the dialog is open', async () => {
    seedTruncatedTab()
    progress = {
      ...running(FAILED_ROWS_WRITTEN),
      status: 'failed',
      error: 'Query failed: Deadlock found',
    }
    await startAndFirstPoll()

    await expectToast('error', 'Export failed')
    expect(job()).toMatchObject({ status: 'failed', error: 'Query failed: Deadlock found' })

    // Closing the dialog dismisses the finished job.
    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))
    expect(job()).toBeUndefined()
  })

  it('a failure while the dialog is closed only toasts', async () => {
    seedTruncatedTab(TAB, false)
    progress = { ...running(FAILED_ROWS_WRITTEN), status: 'failed', error: null }
    await startAndFirstPoll()
    await expectToast('error', 'The export stopped unexpectedly.')
    expect(job()).toBeUndefined()
  })

  it('cancel sends cancel_result_export once and ends in the cancelled state', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()

    await useQueryStore.getState().cancelFullExport(TAB)
    await useQueryStore.getState().cancelFullExport(TAB)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-1' }])
    expect(job()?.cancelRequested).toBe(true)

    progress = { ...running(CANCELLED_ROWS_WRITTEN), status: 'cancelled' }
    await vi.advanceTimersByTimeAsync(RESULT_EXPORT_POLL_MS)
    expect(job()).toMatchObject({ status: 'cancelled', cancelRequested: false })
  })

  it('a failed cancel shows a toast and re-enables Cancel export', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()
    ipc.override('cancel_result_export', () => {
      throw new Error('no pool')
    })

    await useQueryStore.getState().cancelFullExport(TAB)
    await expectToast('error', 'Cancel failed')
    expect(job()?.cancelRequested).toBe(false)
  })

  it('a cancel while starting is sent as soon as the job id arrives', async () => {
    seedTruncatedTab()
    let resolveStart: (id: string) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((resolve) => (resolveStart = resolve))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    await useQueryStore.getState().cancelFullExport(TAB)
    expect(ipc.calls('cancel_result_export')).toEqual([])
    expect(job()).toMatchObject({ status: 'running', jobId: null, cancelRequested: true })
    progress = { ...running(0), status: 'cancelled' }
    resolveStart('job-queued')
    await started
    await vi.advanceTimersByTimeAsync(0)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-queued' }])
    // The job is tracked and polled to its end, so the dialog can close and a
    // new export can start (it used to stay "Cancelling…" with no job id).
    expect(ipc.calls('get_result_export_progress')).toEqual([{ jobId: 'job-queued' }])
    expect(job()).toMatchObject({
      jobId: 'job-queued',
      status: 'cancelled',
      cancelRequested: false,
    })

    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TAB))
    expect(job()).toBeUndefined()
    progress = running(0)
    ipc.override('start_result_export', () => 'job-1')
    await startAndFirstPoll()
    expect(ipc.payloads('start_result_export')).toEqual([
      TRUNCATED_EXPORT_START_PAYLOAD,
      TRUNCATED_EXPORT_START_PAYLOAD,
    ])
    expect(job()).toMatchObject({ jobId: 'job-1', status: 'running' })
  })

  it('a start that fails after a cancel was queued ends in the failed state', async () => {
    seedTruncatedTab()
    let rejectStart: (error: Error) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((_, reject) => (rejectStart = reject))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    await useQueryStore.getState().cancelFullExport(TAB)
    rejectStart(new Error('Connection lost'))
    await started
    expect(job()).toMatchObject({ status: 'failed', error: 'Connection lost', jobId: null })
    await expectToast('error', 'Export failed')
    expect(ipc.calls('cancel_result_export')).toEqual([])
  })

  it('a start that fails after its tab closed is only logged', async () => {
    seedTruncatedTab()
    let rejectStart: (error: Error) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((_, reject) => (rejectStart = reject))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    useQueryStore.getState().cleanupTab(CONN, TAB)
    rejectStart(new Error('Connection lost'))
    await started
    expect(job()).toBeUndefined()
    expect(useToastStore.getState().toasts).toEqual([])
    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'info',
      message: expect.stringContaining('start_result_export failed after its job was dropped'),
    })
  })

  it('closing the tab while starting cancels the job once it starts', async () => {
    seedTruncatedTab()
    let resolveStart: (id: string) => void = () => {}
    ipc.override(
      'start_result_export',
      () => new Promise<string>((resolve) => (resolveStart = resolve))
    )

    const started = useQueryStore.getState().startFullExport(TAB, REQUEST)
    await vi.advanceTimersByTimeAsync(0)
    useQueryStore.getState().cleanupTab(CONN, TAB)
    resolveStart('job-late')
    await started
    await vi.advanceTimersByTimeAsync(0)
    expect(ipc.calls('cancel_result_export')).toEqual([{ jobId: 'job-late' }])
    expect(job()).toBeUndefined()
    expect(progressCalls()).toBe(0)
  })

  it('a refused start fails with a toast; an expired result routes to the expired block', async () => {
    seedTruncatedTab()
    ipc.override('start_result_export', () => {
      throw new Error("Full export isn't available for this result.")
    })
    await useQueryStore.getState().startFullExport(TAB, REQUEST)
    expect(job()).toMatchObject({
      status: 'failed',
      jobId: null,
      error: "Full export isn't available for this result.",
    })
    await expectToast('error', 'Export failed')

    ipc.override('start_result_export', () => {
      throw new Error('results_expired: Results expired. Re-run the query.')
    })
    await useQueryStore.getState().startFullExport(TAB, REQUEST)
    expect(job()).toBeUndefined()
    expect(flat(TAB).view.residency.isExpired).toBe(true)
    expect(flat(TAB).view.prompts.isExportOpen).toBe(false)
  })

  it('a progress poll failure fails the job', async () => {
    seedTruncatedTab()
    ipc.override('get_result_export_progress', () => {
      throw new Error("Export job 'job-1' not found")
    })
    await startAndFirstPoll()
    await expectToast('error', "Export job 'job-1' not found")
    expect(job()?.status).toBe('failed')
  })

  it('ignores a second start while an export runs', async () => {
    seedTruncatedTab()
    await startAndFirstPoll()
    await useQueryStore.getState().startFullExport(TAB, REQUEST)
    expect(ipc.payloads('start_result_export')).toEqual([TRUNCATED_EXPORT_START_PAYLOAD])
  })
})
