import { afterEach, describe, expect, it, vi } from 'vitest'
import {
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
  resultSurfaceKey,
  seedResultWindow,
  subscribeToResultWindow,
  subscribeToRowPatches,
} from '../../../lib/result-window-cache'
import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  EXPECTED_CLEARED_SURFACE_METADATA,
  EXPECTED_FIRST_LOADED_ROW,
  EXPECTED_FIRST_WINDOW_POSITIONS,
  EXPECTED_LAST_FIRST_WINDOW_ROW,
  EXPECTED_SAVED_EDIT_UNCHANGED_ROW,
  EXPECTED_SEED_SURFACE_METADATA,
  EXPECTED_SMALL_SEED_RANGE,
} from './result-window-cache.expected'
import { SAVED_ROW_UPDATES } from './result-window-cache.fixtures'
import {
  COLUMNS,
  OTHER_TAB_ID,
  TAB_ID,
  UNKNOWN_TAB_ID,
  loadedPositions,
  resetResultWindowTestHandlers,
  seed,
} from './test-helpers'

const SUPERSEDED_VERSION = 7
const SECOND_RESULT_INDEX = 2
const SEED_TOTAL_ROWS = 1200
const LAST_FIRST_WINDOW_INDEX = FIRST_WINDOW_ROWS - 1
const NEGATIVE_ROW_INDEX = -1
const SMALL_SEED_ROWS = 10
const SAVED_ROW_BASE_INDEX = 4
const RESEED_ROW_COUNT = 3

afterEach(() => {
  resetResultWindowTestHandlers()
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
