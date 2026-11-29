import { act, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateView } from '../../../../../stores/data-view/route-registry'
import {
  AUTO_SIZE_SAMPLE_LIMIT,
  getAutoSizedColumnWidth,
} from '../../../../../lib/grid-column-style'
import { ipc } from '../../../../ipc-mock'
import { dataViewResult, seedDataView } from '../../../../helpers/data-view-test-utils'
import {
  AUTO_SIZE_ROW_COUNT,
  BOTH_ROWS_RANGE,
  CHECKED_MARKER_RANGES,
  CHECKED_VIEW_RANGES,
  DRAFT_ROW_INDEX,
  ID_AND_NAME_BINDINGS,
  LONG_CELL_LENGTH,
  NAME_SORT_VIEW_REQUESTS,
  READ_ONLY_SELECTION_SYNC_DELAY_MS,
  ROWS_WITH_DRAFT_COUNT,
  ROWS_WITH_MISSING_NAME,
  SECOND_ROW_THROUGH_DRAFT_RANGE,
  STORED_CHECKED_RANGES,
  UNLOADED_ROW_INDEX,
  UNSAMPLED_LONG_ROW_INDEX,
} from './DataGridView.fixtures'
import {
  dirtyEditState,
  editFixture,
  gridProps,
  lastSetResultViewPayload,
  nameColumn,
  readOnlyFixture,
  renderGrid,
  setupDataGridViewMocks,
  teardownDataGridViewMocks,
} from './test-helpers'

beforeEach(setupDataGridViewMocks)
afterEach(teardownDataGridViewMocks)

describe('DataGridView rows', () => {
  it('serves the view rows through a windowed row source backed by the page cache', async () => {
    renderGrid({
      ...readOnlyFixture,
      rows: ROWS_WITH_MISSING_NAME,
    })

    expect(screen.getByTestId('mock-grid')).toHaveAttribute('data-row-count', '2')
    const props = gridProps()
    expect(props.testId).toBe('result-grid')
    expect(props.scrollToRowIndex).toBeNull()
    expect(props.columns.map((column) => column.displayName)).toEqual(['id', 'name'])
    expect(props.rows[0]).toMatchObject({ col_0: 1, col_1: 'Ada', __rowIdx: 0, __baseIdx: 0 })
    expect(props.rows[1]).toMatchObject({ col_1: null })
    const source = props.rowSource
    expect(source.kind).toBe('windowed')
    expect(source.isLoaded(UNLOADED_ROW_INDEX)).toBe(false)
    expect(source.getRow(1)).toBe(source.getRow(1))
    source.onVisibleRangeChange?.(BOTH_ROWS_RANGE)
    expect(ipc.payloads('fetch_result_window')).toEqual([])
    await expect(source.readRange?.(BOTH_ROWS_RANGE)).resolves.toEqual([
      expect.objectContaining({ __rowIdx: 0, col_1: 'Ada' }),
      expect.objectContaining({ __rowIdx: 1, col_1: null }),
    ])
    source.subscribe?.(vi.fn())?.()
  })

  it('serves the clone draft as a virtual row after the last view row', async () => {
    renderGrid({
      ...readOnlyFixture,
      draftRow: [null, 'Draft'],
      editMode: 'users',
      editState: {
        rowKey: { id: null },
        originalValues: { name: 'Draft' },
        currentValues: { name: 'Edited draft' },
        modifiedColumns: new Set(['name']),
        isNewRow: true,
      },
      editingRowIndex: DRAFT_ROW_INDEX,
      editColumnBindings: ID_AND_NAME_BINDINGS,
    })

    const source = gridProps().rowSource
    expect(source.rowCount).toBe(ROWS_WITH_DRAFT_COUNT)
    expect(source.getRow(DRAFT_ROW_INDEX)).toMatchObject({
      __rowIdx: DRAFT_ROW_INDEX,
      __baseIdx: -1,
      col_1: 'Edited draft',
    })
    const rows = await source.readRange?.(SECOND_ROW_THROUGH_DRAFT_RANGE)
    expect(rows?.map((row) => row.col_1)).toEqual(['Bob', 'Edited draft'])
    expect(gridProps().editState?.isNewRow).toBe(true)
    expect(gridProps().scrollToRowIndex).toBe(DRAFT_ROW_INDEX)
  })

  it('overlays current edit values onto the edited row only and keeps other row objects', () => {
    const source = renderGrid({
      ...editFixture,
      rows: [['Ada'], ['Bob'], ['Cy']],
      editState: null,
      editingRowIndex: null,
    })
    const before = gridProps().rows

    act(() => {
      updateView(source.ref, {
        edit: {
          rowIndex: 1,
          baseIndex: 1,
          state: { ...dirtyEditState, currentValues: { name: 'Bobby' } },
        },
      })
    })
    const editing = gridProps().rows
    expect(editing[0]).toBe(before[0])
    expect(editing[2]).toBe(before[2])
    expect(editing[1]).toEqual({ __rowIdx: 1, __baseIdx: 1, col_0: 'Bobby' })
    expect(gridProps().isModifiedCell(editing[1], 'col_0')).toBe(true)
    expect(gridProps().isModifiedCell(editing[0], 'col_0')).toBe(false)
    expect(gridProps().isModifiedCell(editing[1], 'col_99')).toBe(false)
  })

  it('auto-sizes columns from the sampled rows only', () => {
    const rows = Array.from({ length: AUTO_SIZE_ROW_COUNT }, (_, rowIndex) => [
      rowIndex === UNSAMPLED_LONG_ROW_INDEX ? 'x'.repeat(LONG_CELL_LENGTH) : 'ab',
    ])
    renderGrid({ ...editFixture, rows: rows, editState: null, editingRowIndex: null })

    const props = gridProps()
    const width = props.autoSizeConfig.computeWidth(
      { key: 'col_0', displayName: 'name' },
      props.rows
    )

    const sampled = rows.slice(0, AUTO_SIZE_SAMPLE_LIMIT).map((row) => [row[0]])
    expect(width).toBe(
      getAutoSizedColumnWidth({
        column: nameColumn,
        columnIndex: 0,
        rows: sampled,
        displayName: 'name',
        headerIconWidthPx: 0,
      })
    )
  })
})

describe('DataGridView checked rows', () => {
  it('uses checkbox row markers and forwards checked rows as view ranges without the draft row', () => {
    renderGrid(readOnlyFixture)
    expect(gridProps().rowMarkers).toBe('checkbox')

    act(() => {
      gridProps().onRowMarkerRangesChange(CHECKED_MARKER_RANGES)
    })

    expect(dataViewResult().checked.ranges).toEqual(CHECKED_VIEW_RANGES)
  })

  it('seeds the grid with the stored checked rows and bumps resetSelectionKey when they clear', () => {
    renderGrid({ ...readOnlyFixture, checkedRanges: STORED_CHECKED_RANGES })
    expect(gridProps().initialCheckedRanges).toEqual(STORED_CHECKED_RANGES)
    const initialKey = gridProps().resetSelectionKey

    seedDataView({ ...readOnlyFixture, checkedRanges: [] })

    expect(gridProps().resetSelectionKey).toBe(initialKey + 1)
  })
})

describe('DataGridView sort', () => {
  it('requests a view sort by column name and clears it with the sorted column', async () => {
    renderGrid(readOnlyFixture)

    await act(async () => gridProps().onSortChange('col_1', 'DESC'))
    expect(lastSetResultViewPayload()).toMatchObject({
      viewSpec: { sort: { column: 'name', direction: 'desc' } },
    })

    seedDataView({ ...readOnlyFixture, sort: { column: 'name', direction: 'asc' } })
    await act(async () => gridProps().onSortChange(null, null))
    expect(lastSetResultViewPayload()).toMatchObject({ viewSpec: { sort: null } })

    await act(async () => gridProps().onSortChange('col_99', 'ASC'))
    expect(ipc.payloads('set_result_view')).toEqual(NAME_SORT_VIEW_REQUESTS)
  })
})

describe('DataGridView selection', () => {
  it('syncs selection immediately in edit mode, once per cell, and ignores invalid positions', () => {
    renderGrid({ ...editFixture, editState: null, editingRowIndex: null, selectedRowIndex: null })

    act(() => {
      gridProps().onSelectedCellChange({ rowIdx: 99, idx: 99 })
    })
    expect(dataViewResult().selection).toEqual({ rowIndex: null, cell: null })

    act(() => {
      gridProps().onSelectedCellChange({ rowIdx: 1, idx: 0 })
    })
    expect(dataViewResult().selection).toEqual({
      rowIndex: 1,
      cell: { columnKey: 'name', value: 'Bob' },
    })
  })

  it('defers read-only selection syncs and keeps only the latest one', () => {
    vi.useFakeTimers()
    renderGrid(readOnlyFixture)

    const props = gridProps()
    act(() => {
      props.onCellSelectionChange?.({ rowIdx: 0, columnKey: 'col_0', rowData: props.rows[0] })
      props.onCellSelectionChange?.({ rowIdx: 1, columnKey: 'col_1', rowData: props.rows[1] })
    })
    expect(dataViewResult().selection.rowIndex).toBeNull()

    act(() => {
      vi.advanceTimersByTime(READ_ONLY_SELECTION_SYNC_DELAY_MS)
    })

    expect(dataViewResult().selection).toEqual({
      rowIndex: 1,
      cell: { columnKey: 'name', value: 'Bob' },
    })
  })

  it('passes the selected cell position and row classes for read-only and editing rows', () => {
    renderGrid({ ...readOnlyFixture, selectedRowIndex: 1 })
    let props = gridProps()
    expect(props.isEditMode).toBe(false)
    expect(props.selectedCellPosition).toEqual({ rowIdx: 1, idx: 0 })
    expect(props.rowKeyGetter(props.rows[1])).toBe('1')
    expect(props.getRowClass(props.rows[1])).toBe('grid-row-precision-selected')

    seedDataView({ ...editFixture, selectedCell: { columnKey: 'name', value: 'Ada' } })
    props = gridProps()
    expect(props.selectedCellPosition).toEqual({ rowIdx: 0, idx: 0 })
    expect(props.getRowClass(props.rows[0])).toBe('grid-editing-row grid-row-precision-selected')
  })
})
