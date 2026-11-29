import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from '@testing-library/react'
import { expectToast, ipc } from '../../ipc-mock'
import { useQueryStore } from '../../../stores/query-store'
import { SUCCESS_TOAST_DURATION_MS, useToastStore } from '../../../stores/toast-store'
import type { MultiQueryResult } from '../../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  POST_FINISH_POLL_WAIT_MS,
  PROGRESS,
  PROGRESS_POLL_WAIT_MS,
  RUN_FILE_PATH,
  RUN_ID,
  RUN_OUTCOME_CASES,
  TARGET,
  runResult,
} from './run-and-copy.fixtures'

function deferredRun() {
  let resolveRun: (result: MultiQueryResult) => void = () => {}
  ipc.override(
    'execute_multi_query',
    () => new Promise<MultiQueryResult>((resolve) => (resolveRun = resolve))
  )
  return (result: MultiQueryResult) => resolveRun(result)
}

function startRunAt(runFilePath: string) {
  ipc.override('start_run_export', () => ({ runId: RUN_ID, runFilePath: runFilePath }))
}

async function runAndCopy() {
  await act(async () => {
    await useQueryStore.getState().executeAllAndCopyResultPath(TARGET)
  })
}

function tabRunExport() {
  return useQueryStore.getState().tabs[TEST_TAB_ID]?.runExport
}

function toastTitles(): string[] {
  return useToastStore.getState().toasts.map((toast) => toast.title)
}

beforeEach(() => {
  useQueryStore.setState({ tabs: {} })
  useToastStore.setState({ toasts: [] })
  startRunAt(RUN_FILE_PATH)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('executeAllAndCopyResultPath', () => {
  it('copies the path at start, polls progress and expires the outcome toast', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    ipc.override('get_run_export_progress', () => PROGRESS)
    const clipboardWrite = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const finishRun = deferredRun()
    let running: Promise<void> = Promise.resolve()

    await act(async () => {
      running = useQueryStore.getState().executeAllAndCopyResultPath(TARGET)
      await vi.advanceTimersByTimeAsync(0)
    })

    expect(clipboardWrite).toHaveBeenCalledWith(RUN_FILE_PATH)
    await expectToast('success', 'Run started, path copied')
    expect(ipc.payloads('execute_multi_query')[0]).toMatchObject({
      statements: TARGET.statements,
      runExport: { runId: RUN_ID },
    })
    expect(tabRunExport()).toMatchObject({ runId: RUN_ID, isActive: true, progress: null })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PROGRESS_POLL_WAIT_MS)
    })
    expect(tabRunExport()?.progress).toEqual(PROGRESS)

    await act(async () => {
      finishRun(runResult({ kind: 'complete' }))
      await running
    })

    expect(tabRunExport()).toMatchObject({ isActive: false, runFilePath: RUN_FILE_PATH })
    const completeToast = useToastStore
      .getState()
      .toasts.find((toast) => toast.title === 'Run complete')
    expect(completeToast?.message).toBe(`1 result set · 2,345,678 rows · ${RUN_FILE_PATH}`)
    expect(completeToast?.durationMs).toBe(SUCCESS_TOAST_DURATION_MS)
    const callsAfterFinish = [...ipc.calls('get_run_export_progress')]
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POST_FINISH_POLL_WAIT_MS)
    })
    expect(ipc.calls('get_run_export_progress')).toEqual(callsAfterFinish)

    await act(async () => {
      await useQueryStore.getState().copyLastRunFilePath(TEST_TAB_ID)
    })
    await expectToast('success', RUN_FILE_PATH)
  })

  it('shows one toast when a running export is cancelled', async () => {
    ipc.override('cancel_query', () => true)
    const finishRun = deferredRun()
    let running: Promise<void> = Promise.resolve()
    await act(async () => {
      running = useQueryStore.getState().executeAllAndCopyResultPath(TARGET)
    })

    await act(async () => {
      await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, TEST_TAB_ID)
      finishRun(runResult({ kind: 'cancelled', statementNumber: 1 }))
      await running
    })

    await expectToast('warning', 'Run cancelled at statement 1 of 3')
    await expectToast('warning', `Result 1 is incomplete. Run file: ${RUN_FILE_PATH}`)
    expect(toastTitles()).not.toContain('Query cancelled')
  })

  it.each(RUN_OUTCOME_CASES)('reports the %o outcome', async (outcome, variant, title) => {
    ipc.override('execute_multi_query', () => runResult(outcome))

    await runAndCopy()

    await expectToast(variant, title)
  })

  it('reports a run that failed or was cancelled before any results came back', async () => {
    ipc.override('execute_multi_query', () => {
      throw new Error('Lost connection to server')
    })

    await runAndCopy()

    await expectToast('warning', 'Run failed')

    ipc.override('cancel_query', () => true)
    let rejectRun: (error: Error) => void = () => {}
    ipc.override(
      'execute_multi_query',
      () => new Promise((_resolve, reject) => (rejectRun = reject))
    )
    let running: Promise<void> = Promise.resolve()
    await act(async () => {
      running = useQueryStore.getState().executeAllAndCopyResultPath(TARGET)
    })
    await act(async () => {
      await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, TEST_TAB_ID)
      rejectRun(new Error('Query cancelled while waiting for the editor session'))
      await running
    })

    await expectToast('warning', 'Run cancelled at statement 1 of 3')
  })

  it('shows the path to copy by hand when the clipboard refuses it', async () => {
    ipc.override('plugin:clipboard-manager|write-text', () => {
      throw new Error('clipboard denied')
    })
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))

    await runAndCopy()

    await expectToast('warning', `Copy this path manually: ${RUN_FILE_PATH}`)
    expect(toastTitles()).not.toContain('Run started, path copied')
  })

  it('runs nothing when the run folder cannot be created', async () => {
    ipc.override('start_run_export', () => {
      throw new Error("Couldn't create the run folder: permission denied")
    })

    await runAndCopy()

    await expectToast('error', "Couldn't start the run")
    expect(ipc.calls('execute_multi_query')).toEqual([])
    expect(tabRunExport() ?? null).toBeNull()
  })

  it.each([
    ['tab', () => useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, TEST_TAB_ID)],
    [
      'connection',
      () => useQueryStore.getState().cleanupConnection(TEST_CONNECTION_ID, [TEST_TAB_ID]),
    ],
  ])('stops polling and drops the run when its %s closes during a run', async (_, closeTab) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    deferredRun()
    await act(async () => {
      void useQueryStore.getState().executeAllAndCopyResultPath(TARGET)
      await vi.advanceTimersByTimeAsync(0)
    })

    act(closeTab)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POST_FINISH_POLL_WAIT_MS)
    })

    expect(ipc.calls('get_run_export_progress')).toEqual([])
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
  })

  it('does nothing while the tab is already running, or with no run file to re-copy', async () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    act(() => {
      useQueryStore.setState((state) => ({
        tabs: { [TEST_TAB_ID]: { ...state.tabs[TEST_TAB_ID], tabStatus: 'running' } },
      }))
    })

    await runAndCopy()
    await act(async () => {
      await useQueryStore.getState().copyLastRunFilePath(TEST_TAB_ID)
    })

    expect(ipc.calls('start_run_export')).toEqual([])
    expect(useToastStore.getState().toasts).toEqual([])
  })
})
