import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import {
  ECHOED_USER_SCROLL_CELL,
  ECHOED_USER_SCROLLED_REGION,
  INITIAL_RESTORED_SCROLL_CELL,
  RESTORED_ROW_REGION,
  RESTORED_SCROLL_CELL,
  RETRY_USER_SCROLLED_REGION,
  TOP_LEFT_REGION,
  USER_SCROLLED_REGION,
} from './CanvasBaseGridView.fixtures'
import {
  mockGlideDataGrid,
  mockScrollToCell,
  columns,
  installGlideDataGridStub,
  scrollRows,
  textColumn,
} from './test-helpers'

type ScrollEchoGridProps = {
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
  it('ignores pre-restore visible-region resets before persisted scroll is replayed', async () => {
    vi.useFakeTimers()
    const manyRows = scrollRows()
    const onScrollCellChange = vi.fn()

    try {
      render(
        <CanvasBaseGridView
          rows={manyRows}
          columns={columns}
          editState={null}
          initialScrollCell={INITIAL_RESTORED_SCROLL_CELL}
          onScrollCellChange={onScrollCellChange}
        />
      )

      const firstProps = lastGridProps<{
        onVisibleRegionChanged: (
          range: { x: number; y: number; width: number; height: number },
          tx: number,
          ty: number
        ) => void
      }>(mockGlideDataGrid)

      act(() => firstProps.onVisibleRegionChanged(TOP_LEFT_REGION, 0, 0))
      expect(onScrollCellChange).not.toHaveBeenCalled()

      await act(async () => {
        vi.runOnlyPendingTimers()
        await Promise.resolve()
      })

      expect(mockScrollToCell).toHaveBeenCalledWith(RESTORED_SCROLL_CELL)

      act(() => firstProps.onVisibleRegionChanged(RESTORED_ROW_REGION, 0, 0))
      expect(onScrollCellChange).not.toHaveBeenCalled()

      await act(async () => {
        vi.runOnlyPendingTimers()
        await Promise.resolve()
      })

      act(() => firstProps.onVisibleRegionChanged(USER_SCROLLED_REGION, 0, 0))
      expect(onScrollCellChange).toHaveBeenCalledWith(
        USER_SCROLLED_REGION.y,
        USER_SCROLLED_REGION.x
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('retries scroll restoration when initial rAF fires before DataEditor is ready', async () => {
    vi.useFakeTimers()
    const manyRows = scrollRows()
    const onScrollCellChange = vi.fn()

    try {
      const scrollIgnoredBeforeDataEditorMounts = () => undefined
      mockScrollToCell.mockImplementationOnce(scrollIgnoredBeforeDataEditorMounts)

      render(
        <CanvasBaseGridView
          rows={manyRows}
          columns={columns}
          editState={null}
          initialScrollCell={INITIAL_RESTORED_SCROLL_CELL}
          onScrollCellChange={onScrollCellChange}
        />
      )

      await act(async () => {
        vi.runAllTimers()
        await Promise.resolve()
      })

      expect(mockScrollToCell).toHaveBeenCalledWith(RESTORED_SCROLL_CELL)

      const props = lastGridProps<{
        onVisibleRegionChanged: (
          range: { x: number; y: number; width: number; height: number },
          tx: number,
          ty: number
        ) => void
      }>(mockGlideDataGrid)

      act(() => props.onVisibleRegionChanged(TOP_LEFT_REGION, 0, 0))

      expect(onScrollCellChange).not.toHaveBeenCalled()

      await act(async () => {
        vi.runAllTimers()
        await Promise.resolve()
      })

      expect(mockScrollToCell.mock.calls).toEqual([[RESTORED_SCROLL_CELL], [RESTORED_SCROLL_CELL]])

      act(() => props.onVisibleRegionChanged(RESTORED_ROW_REGION, 0, 0))

      expect(onScrollCellChange).not.toHaveBeenCalled()

      act(() => props.onVisibleRegionChanged(RETRY_USER_SCROLLED_REGION, 0, 0))
      expect(onScrollCellChange).toHaveBeenCalledWith(
        RETRY_USER_SCROLLED_REGION.y,
        RETRY_USER_SCROLLED_REGION.x
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not replay restore when the parent echoes a user-persisted scroll cell back as props', async () => {
    vi.useFakeTimers()
    const wideColumns = [
      ...columns,
      textColumn('second', 'Second'),
      textColumn('third', 'Third'),
      textColumn('fourth', 'Fourth'),
      textColumn('fifth', 'Fifth'),
    ]
    const manyRows = scrollRows(['second', 'third', 'fourth', 'fifth'])
    const onScrollCellChange = vi.fn()

    try {
      const { rerender } = render(
        <CanvasBaseGridView
          rows={manyRows}
          columns={wideColumns}
          editState={null}
          initialScrollCell={INITIAL_RESTORED_SCROLL_CELL}
          onScrollCellChange={onScrollCellChange}
        />
      )

      await act(async () => {
        vi.runOnlyPendingTimers()
        await Promise.resolve()
      })

      const props = lastGridProps<ScrollEchoGridProps>(mockGlideDataGrid)

      act(() => props.onVisibleRegionChanged(RESTORED_ROW_REGION, 0, 0))

      await act(async () => {
        vi.runOnlyPendingTimers()
        await Promise.resolve()
      })

      act(() => props.onVisibleRegionChanged(ECHOED_USER_SCROLLED_REGION, 0, 0))
      expect(onScrollCellChange).toHaveBeenCalledWith(
        ECHOED_USER_SCROLLED_REGION.y,
        ECHOED_USER_SCROLLED_REGION.x
      )

      rerender(
        <CanvasBaseGridView
          rows={manyRows}
          columns={wideColumns}
          editState={null}
          initialScrollCell={ECHOED_USER_SCROLL_CELL}
          onScrollCellChange={onScrollCellChange}
        />
      )

      await act(async () => {
        vi.runOnlyPendingTimers()
        await Promise.resolve()
      })

      expect(mockScrollToCell.mock.calls).toEqual([[RESTORED_SCROLL_CELL]])
    } finally {
      vi.useRealTimers()
    }
  })
})
