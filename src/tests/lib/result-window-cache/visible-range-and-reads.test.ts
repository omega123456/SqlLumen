import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RESULT_LOADING_STATUS_DELAY_MS,
  RESULT_MAX_PAGES,
  RESULT_PAGE_SIZE,
  applyResultView,
  clearResultWindowPages,
  getLoadedRow,
  readViewRange,
  requestVisibleRange,
  retryFailedWindow,
  setWindowExpiredHandler,
  setWindowStatusHandler,
  subscribeToResultWindow,
} from '../../../lib/result-window-cache'
import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import { ipc } from '../../ipc-mock'
import {
  EXPECTED_DUPLICATE_PAGE_SEVEN_OFFSETS,
  EXPECTED_FAILED_WINDOW_RANGE,
  EXPECTED_PENDING_WINDOW_RANGE,
  EXPECTED_PREFETCH_NOTIFIED_RANGE,
  EXPECTED_PREFETCH_OFFSETS,
  EXPECTED_STALE_AND_REFRESHED_WINDOW_OFFSETS,
  EXPECTED_STALE_WINDOW_OFFSETS,
} from './result-window-cache.expected'
import {
  STALE_VIEW_OLD_RESPONSE,
  UPDATED_VIEW_METADATA,
  WINDOW_RANGES,
} from './result-window-cache.fixtures'
import {
  FETCH_RESULT_WINDOW_COMMAND,
  TAB_ID,
  TAB_SURFACE,
  UNKNOWN_TAB_ID,
  loadedPositions,
  resetResultWindowTestHandlers,
  seed,
  serveWindows,
  windowCallOffsets,
  windowCalls,
} from './test-helpers'

const SECOND_VIEW_VERSION = 2
const MEDIUM_RESULT_ROWS = 3000
const FIVE_THOUSAND_ROWS = 5000
const NINE_THOUSAND_ROWS = 9000
const EVICTION_RESULT_ROWS = 20000
const FIRST_OFF_WINDOW_PAGE = 2
const EXTRA_PAGES_BEYOND_CAP = 4
const MID_PAGE_ROW_OFFSET = 200
const VISIBLE_RANGE_WINDOW_SPAN = 10
const PREFETCH_CHECK_ROW = 2100
const UNFETCHED_PAGE_OFFSET = 2500
const STALE_CHECK_ROW = 2000
const PAGE_SEVEN_OFFSET = 3500

afterEach(() => {
  resetResultWindowTestHandlers()
})

describe('visible-range loading', () => {
  it('fetches the missing pages around the visible range (half-page prefetch)', async () => {
    serveWindows(FIVE_THOUSAND_ROWS)
    seed(FIVE_THOUSAND_ROWS)
    const listener = vi.fn()
    subscribeToResultWindow(TAB_ID, 0, listener)

    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.prefetchVisible)
    await vi.waitFor(() => expect(getLoadedRow(TAB_ID, 0, PREFETCH_CHECK_ROW)).toBeDefined())

    const offsets = windowCallOffsets()
    expect(offsets).toEqual(expect.arrayContaining(EXPECTED_PREFETCH_OFFSETS))
    expect(offsets).not.toContain(UNFETCHED_PAGE_OFFSET)
    expect(windowCalls()[0]).toMatchObject({ viewVersion: 1, limit: RESULT_PAGE_SIZE })
    expect(listener).toHaveBeenCalledWith(EXPECTED_PREFETCH_NOTIFIED_RANGE)
  })

  it('evicts least-recently-used pages beyond the cap', async () => {
    serveWindows(EVICTION_RESULT_ROWS)
    seed(EVICTION_RESULT_ROWS)
    const pageLimit = FIRST_OFF_WINDOW_PAGE + RESULT_MAX_PAGES + EXTRA_PAGES_BEYOND_CAP
    for (let page = FIRST_OFF_WINDOW_PAGE; page < pageLimit; page += 1) {
      const start = page * RESULT_PAGE_SIZE + MID_PAGE_ROW_OFFSET
      requestVisibleRange(TAB_ID, 0, [start, start + VISIBLE_RANGE_WINDOW_SPAN])
      await vi.waitFor(() => expect(getLoadedRow(TAB_ID, 0, start)).toBeDefined())
    }
    const loadedPages = new Set(
      loadedPositions().map((position) => Math.floor(position / RESULT_PAGE_SIZE))
    )
    expect(loadedPages.size).toBeLessThanOrEqual(RESULT_MAX_PAGES)
    expect(getLoadedRow(TAB_ID, 0, 0)).toBeUndefined()
  })

  it('discards a response for an old view version (never painted)', async () => {
    serveWindows(MEDIUM_RESULT_ROWS, 1)
    seed(MEDIUM_RESULT_ROWS, FIRST_WINDOW_ROWS, 1)
    const listener = vi.fn()
    subscribeToResultWindow(TAB_ID, 0, listener)
    let release: (() => void) | undefined
    ipc.override(
      FETCH_RESULT_WINDOW_COMMAND,
      () =>
        new Promise((resolve) => {
          release = () => resolve(STALE_VIEW_OLD_RESPONSE)
        })
    )
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.pendingVisible)
    applyResultView(TAB_ID, 0, UPDATED_VIEW_METADATA)
    listener.mockClear()
    release?.()
    await Promise.resolve()
    await Promise.resolve()
    expect(getLoadedRow(TAB_ID, 0, STALE_CHECK_ROW)).toBeUndefined()
    expect(listener).not.toHaveBeenCalled()
  })

  it('ignores view_stale and replaced-query errors silently', async () => {
    const status = vi.fn()
    setWindowStatusHandler(status)
    ipc.override(FETCH_RESULT_WINDOW_COMMAND, () => {
      throw new Error('view_stale: old version')
    })
    seed(MEDIUM_RESULT_ROWS)
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.staleVisible)
    await vi.waitFor(() => expect(windowCallOffsets()).toEqual(EXPECTED_STALE_WINDOW_OFFSETS))
    ipc.override(FETCH_RESULT_WINDOW_COMMAND, () => {
      throw new Error('Results were refreshed. Re-run the query.')
    })
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.tailVisible)
    await vi.waitFor(() =>
      expect(windowCallOffsets()).toEqual(EXPECTED_STALE_AND_REFRESHED_WINDOW_OFFSETS)
    )
    await Promise.resolve()
    expect(status).not.toHaveBeenCalledWith(
      expect.objectContaining({ surface: TAB_SURFACE, failure: expect.anything() })
    )
    await vi.waitFor(() =>
      expect(ipc.payloads('log_frontend')).toContainEqual({
        level: 'debug',
        message: expect.stringContaining('discarding a stale window'),
      })
    )
  })

  it('keeps a newer fetch of the same page in flight when an older fetch settles', async () => {
    const releases = new Map<number, Array<{ offset: number; release: () => void }>>()
    ipc.overridePayload(
      FETCH_RESULT_WINDOW_COMMAND,
      (args) =>
        new Promise((resolve) => {
          const offset = Number(args?.offset)
          const list = releases.get(offset) ?? []
          list.push({
            offset: offset,
            release: () =>
              resolve({
                offset: offset,
                rows: [[offset]],
                baseIndices: [offset],
                viewRowCount: FIVE_THOUSAND_ROWS,
                viewVersion: 1,
              }),
          })
          releases.set(offset, list)
        })
    )
    const pageSevenOffsets = () =>
      (releases.get(PAGE_SEVEN_OFFSET) ?? []).map((entry) => entry.offset)

    seed(FIVE_THOUSAND_ROWS)
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.pageSevenVisible)
    await vi.waitFor(() => expect(pageSevenOffsets()).toEqual([PAGE_SEVEN_OFFSET]))

    clearResultWindowPages(TAB_ID, 0)
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.pageSevenVisible)
    await vi.waitFor(() =>
      expect(pageSevenOffsets()).toEqual(EXPECTED_DUPLICATE_PAGE_SEVEN_OFFSETS)
    )

    releases.get(PAGE_SEVEN_OFFSET)?.[0]?.release()
    await Promise.resolve()
    await Promise.resolve()
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.pageSevenVisible)
    expect(pageSevenOffsets()).toEqual(EXPECTED_DUPLICATE_PAGE_SEVEN_OFFSETS)

    releases.get(PAGE_SEVEN_OFFSET)?.[1]?.release()
    await vi.waitFor(() => expect(getLoadedRow(TAB_ID, 0, PAGE_SEVEN_OFFSET)).toBeDefined())
  })

  it('routes results_expired to the expired handler', async () => {
    const expired = vi.fn()
    setWindowExpiredHandler(expired)
    ipc.override(FETCH_RESULT_WINDOW_COMMAND, () => {
      throw new Error('results_expired: evicted')
    })
    seed(MEDIUM_RESULT_ROWS)
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.staleVisible)
    await vi.waitFor(() => expect(expired).toHaveBeenCalledWith(TAB_SURFACE))
  })

  it('records a failed range for the Retry band and refetches on retry', async () => {
    const status = vi.fn()
    setWindowStatusHandler(status)
    ipc.override(FETCH_RESULT_WINDOW_COMMAND, () => {
      throw new Error('connection reset')
    })
    seed(MEDIUM_RESULT_ROWS)
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.failedVisible)
    await vi.waitFor(() =>
      expect(status).toHaveBeenCalledWith({
        surface: TAB_SURFACE,
        patch: { failedRange: EXPECTED_FAILED_WINDOW_RANGE },
        failure: { message: 'connection reset' },
      })
    )

    serveWindows(MEDIUM_RESULT_ROWS)
    retryFailedWindow(TAB_ID, 0)
    expect(status).toHaveBeenCalledWith({
      surface: TAB_SURFACE,
      patch: { failedRange: null },
      failure: undefined,
    })
    await vi.waitFor(() => expect(getLoadedRow(TAB_ID, 0, PREFETCH_CHECK_ROW)).toBeDefined())
    retryFailedWindow(UNKNOWN_TAB_ID, 0)
  })

  it('reports the pending range only after the 1 s threshold', async () => {
    vi.useFakeTimers()
    const status = vi.fn()
    setWindowStatusHandler(status)
    const releases: Array<() => void> = []
    ipc.overridePayload(
      FETCH_RESULT_WINDOW_COMMAND,
      (args) =>
        new Promise((resolve) => {
          releases.push(() =>
            resolve({
              offset: args?.offset,
              rows: [[1]],
              baseIndices: [1],
              viewRowCount: MEDIUM_RESULT_ROWS,
              viewVersion: 1,
            })
          )
        })
    )
    seed(MEDIUM_RESULT_ROWS)
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.pendingVisible)
    vi.advanceTimersByTime(RESULT_LOADING_STATUS_DELAY_MS - 1)
    expect(status).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(status).toHaveBeenCalledWith({
      surface: TAB_SURFACE,
      patch: { pendingRange: EXPECTED_PENDING_WINDOW_RANGE },
      failure: undefined,
    })
    releases.forEach((release) => release())
    await vi.waitFor(() =>
      expect(status).toHaveBeenCalledWith({
        surface: TAB_SURFACE,
        patch: { pendingRange: null },
        failure: undefined,
      })
    )
  })

  it('ignores requests for unknown or empty surfaces', () => {
    requestVisibleRange(UNKNOWN_TAB_ID, 0, WINDOW_RANGES.emptySurfaceVisible)
    seed(0, 0)
    requestVisibleRange(TAB_ID, 0, WINDOW_RANGES.emptySurfaceVisible)
    expect(windowCalls()).toEqual([])
  })
})

describe('off-window reads', () => {
  it('readViewRange fails with view_stale when the view changes mid-read', async () => {
    serveWindows(FIVE_THOUSAND_ROWS, SECOND_VIEW_VERSION)
    seed(FIVE_THOUSAND_ROWS)
    await expect(
      readViewRange({ tabId: TAB_ID, resultIndex: 0, range: WINDOW_RANGES.offWindowStale })
    ).rejects.toThrow(/view_stale/)
  })

  it('readViewRange aborts between chunks', async () => {
    serveWindows(NINE_THOUSAND_ROWS)
    seed(NINE_THOUSAND_ROWS)
    const controller = new AbortController()
    const read = readViewRange({
      tabId: TAB_ID,
      resultIndex: 0,
      range: WINDOW_RANGES.offWindowAbort,
      options: {
        signal: controller.signal,
        onProgress: () => controller.abort(),
      },
    })
    await expect(read).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('readViewRange fails for unknown surfaces', async () => {
    await expect(
      readViewRange({ tabId: UNKNOWN_TAB_ID, resultIndex: 0, range: [0, 1] })
    ).rejects.toThrow(/not available/)
  })
})
