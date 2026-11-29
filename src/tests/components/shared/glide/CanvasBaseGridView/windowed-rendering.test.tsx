import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { CompactSelection, GridCellKind } from '@glideapps/glide-data-grid'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import {
  BOTH_CHECKED_ROW_INDICES,
  CHECKED_SOURCE_ROW_COUNT,
  FIRST_THREE_ROW_INDICES,
  FULL_WINDOWED_RANGE,
  INITIAL_CHECKED_RANGES,
  LOADED_RANGE_COVERING_VISIBLE,
  LOADED_RANGE_OUTSIDE_VISIBLE,
  LOADING_ROW_INDEX,
  REPAINTED_VISIBLE_CELLS,
  SELECT_ALL_RANGE,
  SELECT_ALL_RANGES,
  SELECT_ALL_ROW_COUNT,
  SKELETON_BAR_RECT_ARGS,
  SKELETON_CELL_RECT,
  SKELETON_CELL_THEME,
  SMALL_ROW_COUNT,
  UNLOADED_ROW_INDEX,
  UNLOADED_SKELETON_ROW,
  VISIBLE_RANGE_AT_ROW_100,
  VISIBLE_RANGE_AT_ROW_4000,
  VISIBLE_REGION_AT_ROW_100,
  VISIBLE_REGION_AT_ROW_4000,
  WINDOWED_ROW_COUNT,
} from './CanvasBaseGridView.fixtures'
import {
  mockUpdateCells,
  windowedColumns,
  fakeSource,
  gridProps,
  selection,
  renderWindowed,
  setSelection,
  installGlideDataGridStub,
  setUpWindowedGridTest,
  cleanUpWindowedGridTest,
} from './test-helpers'

beforeEach(() => {
  installGlideDataGridStub()
})

describe('windowed rendering and actions over unloaded rows', () => {
  beforeEach(() => {
    setUpWindowedGridTest()
  })
  afterEach(() => {
    cleanUpWindowedGridTest()
  })

  describe('CanvasBaseGridView — windowed rendering', () => {
    it('passes the row count, turns off Glide copy/cut and serves loading cells for unloaded rows', () => {
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set([0, 1]))
      renderWindowed(source)
      const props = gridProps()
      expect(props.rows).toEqual([])
      expect(props.rowCount).toBe(WINDOWED_ROW_COUNT)
      expect(props.keybindings).toEqual({ copy: false, cut: false })
      expect(props.getCellContent([0, 0]).kind).toBe(GridCellKind.Text)
      expect(props.getCellContent([0, UNLOADED_ROW_INDEX]).kind).toBe(GridCellKind.Loading)
    })

    it('getCellsForSelection serves loaded cells only and never fetches', () => {
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set([0]))
      renderWindowed(source)
      const cells = gridProps().getCellsForSelection?.({
        x: 0,
        y: 0,
        width: 1,
        height: 3,
      }) as Array<Array<{ kind: string }>>
      expect(cells.map((row) => row[0].kind)).toEqual([
        GridCellKind.Text,
        GridCellKind.Loading,
        GridCellKind.Loading,
      ])
      expect(source.readRange).not.toHaveBeenCalled()
    })

    it('keeps array mode on Glide copy with getCellsForSelection = true', () => {
      render(
        <CanvasBaseGridView rows={[{ name: 'a' }]} columns={windowedColumns} editState={null} />
      )
      expect(gridProps().keybindings).toBeUndefined()
      expect(gridProps().getCellsForSelection).toBeUndefined()
    })

    it('draws a flat skeleton bar for unloaded rows instead of the cell content', () => {
      document.documentElement.style.setProperty(
        '--color-light-fill-neutral-selected',
        'rgb(1, 2, 3)'
      )
      const source = fakeSource(SMALL_ROW_COUNT, new Set([0]))
      renderWindowed(source)
      const ctx = { save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), fillStyle: '' }
      const drawContent = vi.fn()
      gridProps().drawCell(
        {
          ctx: ctx,
          row: UNLOADED_SKELETON_ROW,
          col: 0,
          rect: SKELETON_CELL_RECT,
          theme: SKELETON_CELL_THEME,
        },
        drawContent
      )
      expect(drawContent).not.toHaveBeenCalled()
      expect(ctx.fillRect).toHaveBeenCalledWith(...SKELETON_BAR_RECT_ARGS)
      expect(ctx.fillStyle).toBe('rgb(1, 2, 3)')
    })

    it('reports the visible range and repaints only visible cells of newly loaded rows', () => {
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set())
      renderWindowed(source)
      act(() => {
        gridProps().onVisibleRegionChanged(VISIBLE_REGION_AT_ROW_100)
      })
      expect(source.onVisibleRangeChange).toHaveBeenCalledWith(VISIBLE_RANGE_AT_ROW_100)

      act(() => {
        source.emit(LOADED_RANGE_COVERING_VISIBLE)
      })
      expect(mockUpdateCells).toHaveBeenCalledWith(REPAINTED_VISIBLE_CELLS)
      mockUpdateCells.mockClear()
      act(() => {
        source.emit(LOADED_RANGE_OUTSIDE_VISIBLE)
      })
      expect(mockUpdateCells).not.toHaveBeenCalled()
    })

    it('re-requests the visible range when the source is re-seeded (re-run without a remount)', () => {
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set())
      renderWindowed(source)
      // Before any region was reported, a re-seed has nothing to re-request.
      act(() => {
        source.emit(FULL_WINDOWED_RANGE, { reseeded: true })
      })
      expect(source.onVisibleRangeChange).not.toHaveBeenCalled()

      act(() => {
        gridProps().onVisibleRegionChanged(VISIBLE_REGION_AT_ROW_4000)
      })
      source.onVisibleRangeChange.mockClear()
      act(() => {
        source.emit(FULL_WINDOWED_RANGE)
      })
      expect(source.onVisibleRangeChange).not.toHaveBeenCalled()
      act(() => {
        source.emit(FULL_WINDOWED_RANGE, { reseeded: true })
      })
      expect(source.onVisibleRangeChange).toHaveBeenCalledWith(VISIBLE_RANGE_AT_ROW_4000)
    })

    it('ignores a single checkbox click on a loading row but keeps header select-all as a range', async () => {
      const onRowMarkerRangesChange = vi.fn()
      const source = fakeSource(SELECT_ALL_ROW_COUNT, new Set([0]))
      renderWindowed(source, {
        rowMarkers: 'checkbox',
        onRowMarkerRangesChange: onRowMarkerRangesChange,
      })

      await setSelection(selection(CompactSelection.fromSingleSelection(LOADING_ROW_INDEX)))
      expect(onRowMarkerRangesChange).not.toHaveBeenCalled()

      await setSelection(selection(CompactSelection.fromSingleSelection(SELECT_ALL_RANGE)))
      expect(onRowMarkerRangesChange).toHaveBeenLastCalledWith(SELECT_ALL_RANGES)
      expect(source.readRange).not.toHaveBeenCalled()
    })

    it('starts from its initial checked ranges and reports when they are cleared', async () => {
      const onRowMarkerRangesChange = vi.fn()
      const source = fakeSource(CHECKED_SOURCE_ROW_COUNT, new Set(FIRST_THREE_ROW_INDICES))
      renderWindowed(source, {
        rowMarkers: 'checkbox',
        onRowMarkerRangesChange: onRowMarkerRangesChange,
        initialCheckedRanges: INITIAL_CHECKED_RANGES,
      })
      const seeded = gridProps().selection
      expect([...seeded.rows]).toEqual(BOTH_CHECKED_ROW_INDICES)

      await setSelection(selection(CompactSelection.empty()))
      expect(onRowMarkerRangesChange).toHaveBeenLastCalledWith([])
    })
  })
})
