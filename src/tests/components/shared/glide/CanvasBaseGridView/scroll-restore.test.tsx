import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import type { GridHandle } from '../../../../../components/shared/glide/glide-grid-types'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import {
  INITIAL_RESTORED_SCROLL_CELL,
  PIXEL_OFFSET_REGION,
  PIXEL_OFFSET_TRANSLATE_X,
  PIXEL_OFFSET_TRANSLATE_Y,
  REAPPLIED_INITIAL_SCROLL_CELL,
  REAPPLIED_SCROLL_CELL,
  RESTORED_ROW_REGION,
  RESTORED_ROW_THIRD_COLUMN_REGION,
  RESTORED_SCROLL_CELL,
  RESTORED_THIRD_COLUMN_SCROLL_CELL,
  SCROLL_TRANSLATE_X,
  SCROLL_TRANSLATE_Y,
  SMALL_TRANSLATE_X,
  SMALL_TRANSLATE_Y,
  THIRD_COLUMN_INITIAL_SCROLL_CELL,
} from './CanvasBaseGridView.fixtures'
import {
  mockGlideDataGrid,
  mockScrollToCell,
  rows,
  columns,
  installGlideDataGridStub,
  scrollRows,
  textColumn,
} from './test-helpers'

type RemountScrollGridProps = {
  onVisibleRegionChanged: (
    range: { x: number; y: number; width: number; height: number },
    tx: number,
    ty: number
  ) => void
}

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('persists visible scroll cells from range coordinates instead of pixel transforms', () => {
    const onScrollCellChange = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        onScrollCellChange={onScrollCellChange}
      />
    )

    const props = lastGridProps<{
      onVisibleRegionChanged: (
        range: { x: number; y: number; width: number; height: number },
        tx: number,
        ty: number
      ) => void
    }>(mockGlideDataGrid)

    props.onVisibleRegionChanged(
      PIXEL_OFFSET_REGION,
      PIXEL_OFFSET_TRANSLATE_X,
      PIXEL_OFFSET_TRANSLATE_Y
    )

    expect(onScrollCellChange).toHaveBeenCalledWith(PIXEL_OFFSET_REGION.y, PIXEL_OFFSET_REGION.x)
  })

  it('restores persisted scroll cell and does not replay the same cell after user scrolling', async () => {
    vi.useFakeTimers()
    const manyRows = scrollRows()
    render(
      <CanvasBaseGridView
        rows={manyRows}
        columns={columns}
        editState={null}
        initialScrollCell={INITIAL_RESTORED_SCROLL_CELL}
      />
    )

    await act(async () => {
      vi.runAllTimers()
      await Promise.resolve()
    })

    expect(mockScrollToCell.mock.calls).toEqual([[RESTORED_SCROLL_CELL]])

    const firstProps = lastGridProps<{
      onVisibleRegionChanged: (
        range: { x: number; y: number; width: number; height: number },
        tx: number,
        ty: number
      ) => void
    }>(mockGlideDataGrid)

    act(() =>
      firstProps.onVisibleRegionChanged(RESTORED_ROW_REGION, SCROLL_TRANSLATE_X, SCROLL_TRANSLATE_Y)
    )

    expect(mockScrollToCell.mock.calls).toEqual([[RESTORED_SCROLL_CELL]])
    vi.useRealTimers()
  })

  it('does not overwrite explicit navigation with a pending scroll restore', async () => {
    vi.useFakeTimers()
    const gridRef = React.createRef<GridHandle>()

    try {
      render(
        <CanvasBaseGridView
          ref={gridRef}
          rows={rows}
          columns={[...columns, { ...columns[0], key: 'right', displayName: 'Right' }]}
          editState={null}
          initialScrollCell={{ scrollRow: 0, scrollCol: 1 }}
        />
      )

      act(() => gridRef.current?.scrollToCell({ idx: 0 }, 'horizontal'))

      await act(async () => {
        vi.runAllTimers()
        await Promise.resolve()
      })

      expect(mockScrollToCell).toHaveBeenCalledExactlyOnceWith({ idx: 0 }, 'horizontal')
    } finally {
      vi.useRealTimers()
    }
  })

  it('reapplies a new persisted scroll cell when tab state changes', async () => {
    vi.useFakeTimers()
    const manyRows = scrollRows()
    const { rerender } = render(
      <CanvasBaseGridView
        rows={manyRows}
        columns={columns}
        editState={null}
        initialScrollCell={INITIAL_RESTORED_SCROLL_CELL}
      />
    )

    await act(async () => {
      vi.runAllTimers()
      await Promise.resolve()
    })

    const firstProps = lastGridProps<{
      onVisibleRegionChanged: (
        range: { x: number; y: number; width: number; height: number },
        tx: number,
        ty: number
      ) => void
    }>(mockGlideDataGrid)
    act(() =>
      firstProps.onVisibleRegionChanged(RESTORED_ROW_REGION, SMALL_TRANSLATE_X, SMALL_TRANSLATE_Y)
    )

    rerender(
      <CanvasBaseGridView
        rows={manyRows}
        columns={columns}
        editState={null}
        initialScrollCell={REAPPLIED_INITIAL_SCROLL_CELL}
      />
    )

    await act(async () => {
      vi.runAllTimers()
      await Promise.resolve()
    })

    expect(mockScrollToCell.mock.calls).toEqual([[RESTORED_SCROLL_CELL], [REAPPLIED_SCROLL_CELL]])
    vi.useRealTimers()
  })

  it('reapplies the same persisted scroll cell after remounting the grid', async () => {
    vi.useFakeTimers()
    const wideColumns = [...columns, textColumn('second', 'Second'), textColumn('third', 'Third')]
    const manyRows = scrollRows(['second', 'third'])

    try {
      const { unmount } = render(
        <CanvasBaseGridView
          rows={manyRows}
          columns={wideColumns}
          editState={null}
          initialScrollCell={THIRD_COLUMN_INITIAL_SCROLL_CELL}
        />
      )

      await act(async () => {
        vi.runAllTimers()
        await Promise.resolve()
      })

      expect(mockScrollToCell.mock.calls).toEqual([[RESTORED_THIRD_COLUMN_SCROLL_CELL]])

      const firstProps = lastGridProps<RemountScrollGridProps>(mockGlideDataGrid)

      act(() => firstProps.onVisibleRegionChanged(RESTORED_ROW_THIRD_COLUMN_REGION, 0, 0))
      unmount()

      render(
        <CanvasBaseGridView
          rows={manyRows}
          columns={wideColumns}
          editState={null}
          initialScrollCell={THIRD_COLUMN_INITIAL_SCROLL_CELL}
        />
      )

      await act(async () => {
        vi.runAllTimers()
        await Promise.resolve()
      })

      expect(mockScrollToCell.mock.calls).toEqual([
        [RESTORED_THIRD_COLUMN_SCROLL_CELL],
        [RESTORED_THIRD_COLUMN_SCROLL_CELL],
      ])
    } finally {
      vi.useRealTimers()
    }
  })
})
