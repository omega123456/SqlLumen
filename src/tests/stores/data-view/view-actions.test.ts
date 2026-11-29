import { countRanges } from '../../../lib/view-ranges'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { expectToast } from '../../ipc-mock'
import { flat, withRows } from '../../helpers/query-test-utils'
import { patchResult, registerQueryStoreSetup } from '../../helpers/query-store-fixtures'
import { DEFAULT_ROW_CEILING } from '../../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const SIMPLE_QUERY_SQL = 'SELECT 1'
const SAME_ROW_TAB_ID = 'tab-same-row'
const SAME_CELL_TAB_ID = 'tab-same-cell'
const TEXT_SAVE_FAIL_TAB_ID = 'tab-text-save-fail'
const COLUMN_WIDTHS_TAB_ID = 'tab-widths'
const COLUMN_WIDTHS_RERUN_TAB_ID = 'tab-widths-rerun'
const CHECKED_TAB_ID = 'tab-chk'

const INITIAL_SELECTED_ROW_INDEX = 2
const FIRST_COLUMN_WIDTH_PX = 180
const SECOND_COLUMN_WIDTH_PX = 90
const TARGET_SELECTED_ROW_INDEX = 5
const TARGET_SCROLL_ROW = 10
const TARGET_SCROLL_COLUMN = 5
const CHECKED_VIEW_VERSION = 4

registerQueryStoreSetup()

describe('setViewMode', () => {
  it('sets the view mode to form, text and back to grid', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, SIMPLE_QUERY_SQL)

    useQueryStore.getState().setViewMode(activeQuerySurfaceRef(TEST_TAB_ID), 'form')
    expect(flat(TEST_TAB_ID).view.mode).toBe('form')

    useQueryStore.getState().setViewMode(activeQuerySurfaceRef(TEST_TAB_ID), 'text')
    expect(flat(TEST_TAB_ID).view.mode).toBe('text')

    useQueryStore.getState().setViewMode(activeQuerySurfaceRef(TEST_TAB_ID), 'grid')
    expect(flat(TEST_TAB_ID).view.mode).toBe('grid')
  })

  it('does not update selected row when the same row is selected again', () => {
    useQueryStore.getState().setContent(SAME_ROW_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(SAME_ROW_TAB_ID, {
      view: { selection: { rowIndex: INITIAL_SELECTED_ROW_INDEX } },
    })

    useQueryStore
      .getState()
      .setSelectedRow(activeQuerySurfaceRef(SAME_ROW_TAB_ID), INITIAL_SELECTED_ROW_INDEX)

    expect(flat(SAME_ROW_TAB_ID).view.selection.rowIndex).toBe(INITIAL_SELECTED_ROW_INDEX)
  })

  it('does not update selected cell when the same value is set again', () => {
    useQueryStore.getState().setContent(SAME_CELL_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(SAME_CELL_TAB_ID, {
      view: { selection: { cell: { columnKey: 'name', value: 'Ada' } } },
    })

    useQueryStore
      .getState()
      .setSelectedCell(activeQuerySurfaceRef(SAME_CELL_TAB_ID), { columnKey: 'name', value: 'Ada' })

    expect(flat(SAME_CELL_TAB_ID).view.selection.cell).toEqual({ columnKey: 'name', value: 'Ada' })
  })

  it('shows an error toast when autosave fails while switching to text view', async () => {
    useQueryStore.getState().setContent(TEXT_SAVE_FAIL_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(TEXT_SAVE_FAIL_TAB_ID, {
      resultStatus: 'success' as const,
      view: {
        mode: 'grid' as const,
        slot: { queryId: 'q-save-fail', columns: [{ name: 'id', dataType: 'INT' }], totalRows: 1 },
        edit: {
          state: {
            rowKey: { id: 1 },
            originalValues: { id: 1 },
            currentValues: { id: 1 },
            modifiedColumns: new Set(['id']),
            isNewRow: false,
          },
          saveError: 'still broken',
        },
      },
      ...withRows([[1]]),
    })

    useQueryStore.getState().setViewMode(activeQuerySurfaceRef(TEXT_SAVE_FAIL_TAB_ID), 'text')
    await Promise.resolve()
    await Promise.resolve()

    expect(flat(TEXT_SAVE_FAIL_TAB_ID).view.mode).toBe('grid')
    await expectToast('error', 'Cannot switch to text view')
  })
})

describe('setResultColumnWidth', () => {
  it('remembers each resized column width on the active result', async () => {
    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, COLUMN_WIDTHS_TAB_ID, SIMPLE_QUERY_SQL)

    useQueryStore
      .getState()
      .setResultColumnWidth(
        activeQuerySurfaceRef(COLUMN_WIDTHS_TAB_ID),
        'col_0',
        FIRST_COLUMN_WIDTH_PX
      )
    useQueryStore
      .getState()
      .setResultColumnWidth(
        activeQuerySurfaceRef(COLUMN_WIDTHS_TAB_ID),
        'col_1',
        SECOND_COLUMN_WIDTH_PX
      )
    useQueryStore
      .getState()
      .setResultColumnWidth(activeQuerySurfaceRef(COLUMN_WIDTHS_TAB_ID), 'col_2', NaN)

    expect(flat(COLUMN_WIDTHS_TAB_ID).view.layout.columnWidths).toEqual({
      col_0: FIRST_COLUMN_WIDTH_PX,
      col_1: SECOND_COLUMN_WIDTH_PX,
    })
  })

  it('forgets the widths when the query runs again', async () => {
    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, COLUMN_WIDTHS_RERUN_TAB_ID, SIMPLE_QUERY_SQL)
    useQueryStore
      .getState()
      .setResultColumnWidth(
        activeQuerySurfaceRef(COLUMN_WIDTHS_RERUN_TAB_ID),
        'col_0',
        FIRST_COLUMN_WIDTH_PX
      )

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, COLUMN_WIDTHS_RERUN_TAB_ID, SIMPLE_QUERY_SQL)

    expect(flat(COLUMN_WIDTHS_RERUN_TAB_ID).view.layout.columnWidths).toEqual({})
  })
})

describe('setSelectedRow', () => {
  it('sets and clears the selected row index', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(TEST_TAB_ID, {})

    useQueryStore
      .getState()
      .setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), TARGET_SELECTED_ROW_INDEX)
    expect(flat(TEST_TAB_ID).view.selection.rowIndex).toBe(TARGET_SELECTED_ROW_INDEX)

    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), null)
    expect(flat(TEST_TAB_ID).view.selection.rowIndex).toBeNull()
  })
})

describe('setResultScrollCell', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useQueryStore.setState({ tabs: {} })
    useQueryStore.getState().setContent(TEST_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(TEST_TAB_ID, { resultStatus: 'success' })
  })

  it('persists scroll position on the active result', () => {
    useQueryStore.getState().setResultScrollCell(activeQuerySurfaceRef(TEST_TAB_ID), {
      scrollRow: TARGET_SCROLL_ROW,
      scrollColumn: TARGET_SCROLL_COLUMN,
    })
    const result = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
    expect(result.view.layout.scrollRow).toBe(TARGET_SCROLL_ROW)
    expect(result.view.layout.scrollCol).toBe(TARGET_SCROLL_COLUMN)
  })

  it('does not create a new state reference when values are unchanged', () => {
    useQueryStore.getState().setResultScrollCell(activeQuerySurfaceRef(TEST_TAB_ID), {
      scrollRow: TARGET_SCROLL_ROW,
      scrollColumn: TARGET_SCROLL_COLUMN,
    })
    const before = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
    useQueryStore.getState().setResultScrollCell(activeQuerySurfaceRef(TEST_TAB_ID), {
      scrollRow: TARGET_SCROLL_ROW,
      scrollColumn: TARGET_SCROLL_COLUMN,
    })
    const after = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
    expect(before).toBe(after)
  })

  it('no-ops for non-existent tab', () => {
    useQueryStore.getState().setResultScrollCell(activeQuerySurfaceRef('nonexistent'), {
      scrollRow: TARGET_SCROLL_ROW,
      scrollColumn: TARGET_SCROLL_COLUMN,
    })
    expect(useQueryStore.getState().tabs['nonexistent']).toBeUndefined()
  })

  it('defaults scroll position to zero', () => {
    const result = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
    expect(result.view.layout.scrollRow).toBe(0)
    expect(result.view.layout.scrollCol).toBe(0)
  })
})

describe('setCheckedRanges', () => {
  it('stores checked view ranges tagged with the current view version', () => {
    useQueryStore.getState().setContent(CHECKED_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(CHECKED_TAB_ID, {
      view: { slot: { viewVersion: CHECKED_VIEW_VERSION }, checked: { ranges: [] } },
    })

    useQueryStore
      .getState()
      .setCheckedRanges(activeQuerySurfaceRef(CHECKED_TAB_ID), [[0, DEFAULT_ROW_CEILING]])
    expect(flat(CHECKED_TAB_ID).view.checked.ranges).toEqual([[0, DEFAULT_ROW_CEILING]])
    expect(flat(CHECKED_TAB_ID).view.checked.viewVersion).toBe(CHECKED_VIEW_VERSION)
    expect(countRanges(flat(CHECKED_TAB_ID).view.checked.ranges)).toBe(DEFAULT_ROW_CEILING)

    useQueryStore.getState().setCheckedRanges(activeQuerySurfaceRef(CHECKED_TAB_ID), [])
    expect(flat(CHECKED_TAB_ID).view.checked.ranges).toEqual([])
    useQueryStore.getState().setCheckedRanges(activeQuerySurfaceRef(CHECKED_TAB_ID), [])
    useQueryStore.getState().setCheckedRanges(activeQuerySurfaceRef('missing'), [[0, 1]])
  })
})
