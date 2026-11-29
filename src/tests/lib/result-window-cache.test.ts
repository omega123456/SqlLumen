import { afterEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  RESULT_LOADING_STATUS_DELAY_MS,
  RESULT_MAX_PAGES,
  RESULT_PAGE_SIZE,
  applyResultView,
  applySavedRowValues,
  clearAllResultWindows,
  clearResultWindowPages,
  dropTabResultWindows,
  getLoadedRow,
  getResultSurface,
  isAbortError,
  isResultsExpiredError,
  isViewStaleError,
  parseSupersededVersion,
  readViewRange,
  requestVisibleRange,
  resultSurfaceKey,
  retryFailedWindow,
  seedResultWindow,
  setWindowExpiredHandler,
  setWindowStatusHandler,
  subscribeToResultWindow,
  subscribeToRowPatches,
} from '../../lib/result-window-cache'
import type { ColumnMeta } from '../../types/schema'
import { FIRST_WINDOW_ROWS, MAX_WINDOW_ROWS } from '../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'
import {
  EXPECTED_CLEARED_SURFACE_METADATA,
  EXPECTED_DUPLICATE_PAGE_SEVEN_OFFSETS,
  EXPECTED_FAILED_WINDOW_RANGE,
  EXPECTED_FIRST_LOADED_ROW,
  EXPECTED_FIRST_WINDOW_POSITIONS,
  EXPECTED_LAST_FIRST_WINDOW_ROW,
  EXPECTED_PENDING_WINDOW_RANGE,
  EXPECTED_PREFETCH_NOTIFIED_RANGE,
  EXPECTED_PREFETCH_OFFSETS,
  EXPECTED_SAVED_EDIT_UNCHANGED_ROW,
  EXPECTED_SEED_SURFACE_METADATA,
  EXPECTED_SMALL_SEED_RANGE,
  EXPECTED_STALE_AND_REFRESHED_WINDOW_OFFSETS,
  EXPECTED_STALE_WINDOW_OFFSETS,
} from './result-window-cache.expected'
import {
  SAVED_ROW_UPDATES,
  STALE_VIEW_OLD_RESPONSE,
  UPDATED_VIEW_METADATA,
  WINDOW_RANGES,
} from './result-window-cache.fixtures'

const TAB_ID = 'tab-w'
const OTHER_TAB_ID = 'other'
const UNKNOWN_TAB_ID = 'nope'
const FETCH_RESULT_WINDOW_COMMAND = 'fetch_result_window'

const TAB_SURFACE = { route: 'query', tabId: TAB_ID, resultIndex: 0 }
const COLUMNS: ColumnMeta[] = [{ name: 'id', dataType: 'INT' }]

const SUPERSEDED_VERSION = 7
const SECOND_RESULT_INDEX = 2
const SECOND_VIEW_VERSION = 2
const SEED_TOTAL_ROWS = 1200
const LAST_FIRST_WINDOW_INDEX = FIRST_WINDOW_ROWS - 1
const NEGATIVE_ROW_INDEX = -1
const SMALL_SEED_ROWS = 10
const SAVED_ROW_BASE_INDEX = 4
const RESEED_ROW_COUNT = 3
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

function serveWindows(total: number, viewVersion = 1) {
  ipc.overridePayload(FETCH_RESULT_WINDOW_COMMAND, (args) => {
    const offset = Math.min(Number(args?.offset), total)
    const limit = Math.min(Number(args?.limit), MAX_WINDOW_ROWS)
    const end = Math.min(total, offset + limit)
    const rows = Array.from({ length: end - offset }, (_, rowIndex) => [offset + rowIndex])
    return {
      offset: offset,
      rows: rows,
      baseIndices: rows.map((row) => row[0]),
      viewRowCount: total,
      viewVersion: viewVersion,
    }
  })
}

function seed(total: number, firstRows = Math.min(total, FIRST_WINDOW_ROWS), viewVersion = 1) {
  const rows = Array.from({ length: firstRows }, (_, rowIndex) => [rowIndex])
  seedResultWindow({
    route: 'query',
    connectionId: TEST_CONNECTION_ID,
    tabId: TAB_ID,
    resultIndex: 0,
    queryId: 'q-1',
    viewVersion: viewVersion,
    viewRowCount: total,
    columns: COLUMNS,
    window: { offset: 0, rows: rows, baseIndices: rows.map((_, rowIndex) => rowIndex) },
  })
}

function loadedPositions(): number[] {
  const total = getResultSurface(TAB_ID, 0)?.viewRowCount ?? 0
  return Array.from({ length: total }, (_, position) => position).filter(
    (position) => getLoadedRow(TAB_ID, 0, position) !== undefined
  )
}

function windowCalls(): Array<Record<string, unknown>> {
  return ipc.payloads<Record<string, unknown>>(FETCH_RESULT_WINDOW_COMMAND)
}

function windowCallOffsets(): unknown[] {
  return windowCalls().map((call) => call.offset)
}

afterEach(() => {
  vi.useRealTimers()
  setWindowStatusHandler(null)
  setWindowExpiredHandler(null)
})

describe('error helpers', () => {
  it('classify window and view errors', () => {
    expect(isViewStaleError(new Error('view_stale: old'))).toBe(true)
    expect(isViewStaleError('nope')).toBe(false)
    expect(isResultsExpiredError('results_expired: gone')).toBe(true)
    expect(parseSupersededVersion('view_superseded: current=7')).toBe(SUPERSEDED_VERSION)
    expect(parseSupersededVersion('view_superseded: ???')).toBeNull()
    expect(parseSupersededVersion(new Error('other'))).toBeNull()
    expect(isAbortError(new DOMException('x', 'AbortError'))).toBe(true)
    expect(isAbortError(new Error('x'))).toBe(false)
    expect(resultSurfaceKey('t', SECOND_RESULT_INDEX)).toBe('t:2')
  })
})

describe('seeding and reading loaded rows', () => {
  it('splits the first window into pages and serves rows by view position', () => {
    seed(SEED_TOTAL_ROWS)
    expect(getResultSurface(TAB_ID, 0)).toMatchObject(EXPECTED_SEED_SURFACE_METADATA)
    expect(getLoadedRow(TAB_ID, 0, 0)).toEqual(EXPECTED_FIRST_LOADED_ROW)
    expect(getLoadedRow(TAB_ID, 0, LAST_FIRST_WINDOW_INDEX)).toEqual(EXPECTED_LAST_FIRST_WINDOW_ROW)
    expect(getLoadedRow(TAB_ID, 0, FIRST_WINDOW_ROWS)).toBeUndefined()
    expect(getLoadedRow(TAB_ID, 0, NEGATIVE_ROW_INDEX)).toBeUndefined()
    expect(getLoadedRow('missing', 0, 0)).toBeUndefined()
    expect(loadedPositions()).toEqual(EXPECTED_FIRST_WINDOW_POSITIONS)
  })

  it('ignores a saved row edit for a replaced query or an unknown surface', () => {
    seed(SMALL_SEED_ROWS)
    const patches = vi.fn()
    subscribeToRowPatches(TAB_ID, 0, patches)
    applySavedRowValues({
      tabId: TAB_ID,
      resultIndex: 0,
      queryId: 'q-old',
      baseIndex: SAVED_ROW_BASE_INDEX,
      updates: SAVED_ROW_UPDATES,
    })
    applySavedRowValues({
      tabId: UNKNOWN_TAB_ID,
      resultIndex: 0,
      queryId: 'q-1',
      baseIndex: SAVED_ROW_BASE_INDEX,
      updates: SAVED_ROW_UPDATES,
    })
    expect(getLoadedRow(TAB_ID, 0, SAVED_ROW_BASE_INDEX)?.row).toEqual(
      EXPECTED_SAVED_EDIT_UNCHANGED_ROW
    )
    expect(patches).not.toHaveBeenCalled()
  })

  it('lets a grid subscribe before the first seed and keeps the listener', () => {
    const listener = vi.fn()
    const patches = vi.fn()
    const unsubscribe = subscribeToResultWindow(TAB_ID, 0, listener)
    const unsubscribePatches = subscribeToRowPatches('tab-early', 0, patches)
    seed(RESEED_ROW_COUNT)
    expect(listener).toHaveBeenCalledExactlyOnceWith(EXPECTED_SMALL_SEED_RANGE, { reseeded: true })
    unsubscribe()
    unsubscribePatches()
    seed(RESEED_ROW_COUNT)
    expect(listener).toHaveBeenCalledExactlyOnceWith(EXPECTED_SMALL_SEED_RANGE, { reseeded: true })
  })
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

describe('eviction and teardown', () => {
  it('clearResultWindowPages drops pages but keeps the surface metadata', () => {
    seed(SMALL_SEED_ROWS)
    clearResultWindowPages(TAB_ID, 0)
    expect(loadedPositions()).toEqual([])
    expect(getResultSurface(TAB_ID, 0)).toMatchObject(EXPECTED_CLEARED_SURFACE_METADATA)
    clearResultWindowPages(UNKNOWN_TAB_ID, 0)
  })

  it('dropTabResultWindows and clearAllResultWindows forget surfaces', () => {
    seed(SMALL_SEED_ROWS)
    seedResultWindow({
      route: 'query',
      connectionId: TEST_CONNECTION_ID,
      tabId: OTHER_TAB_ID,
      resultIndex: 0,
      queryId: 'q-2',
      viewVersion: 1,
      viewRowCount: 0,
      columns: COLUMNS,
      window: { offset: 0, rows: [], baseIndices: [] },
    })
    dropTabResultWindows(TAB_ID)
    expect(getResultSurface(TAB_ID, 0)).toBeUndefined()
    expect(getResultSurface(OTHER_TAB_ID, 0)).toBeDefined()
    clearAllResultWindows()
    expect(getResultSurface(OTHER_TAB_ID, 0)).toBeUndefined()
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
