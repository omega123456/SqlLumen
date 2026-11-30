import { describe, expect, it, vi } from 'vitest'
import { createMockCanvasContext } from '../../../helpers/glide-grid-harness'
import {
  drawBlobText,
  drawForeignKeyEllipsis,
  drawModifiedCellIndicator,
  drawNullText,
  drawReadOnlyOverlay,
  drawSelectedRowAccent,
  drawSkeletonCell,
} from '../../../../components/shared/glide/glide-drawers'
import {
  CELL_TEXT_POSITION,
  DARK_INDICATOR_END,
  DARK_INDICATOR_START,
  FOREIGN_KEY_ELLIPSIS_POSITION,
  READ_ONLY_OVERLAY_RECT_ARGS,
  SELECTED_ROW_ACCENT_RECT_ARGS,
  SKELETON_BAR_RECT_ARGS,
} from './glide-drawers.expected'
import {
  COLLAPSED_SKELETON_DRAW_PARAMS,
  DRAWER_THEME,
  SHORT_SKELETON_DRAW_PARAMS,
  STANDARD_CELL_RECT,
  TALL_CELL_RECT,
} from './glide-drawers.fixtures'

function createCanvasContext(): CanvasRenderingContext2D {
  return createMockCanvasContext()
}

describe('glide-drawers', () => {
  it('draws selected row accent', () => {
    const context = createCanvasContext()
    drawSelectedRowAccent(context, TALL_CELL_RECT, '#f00')
    expect(context.fillRect).toHaveBeenCalledWith(...SELECTED_ROW_ACCENT_RECT_ARGS)
  })
  it('draws modified indicators', () => {
    const context = createCanvasContext()
    drawModifiedCellIndicator({
      context: context,
      rect: STANDARD_CELL_RECT,
      color: '#f00',
      isDark: false,
    })
    expect(context.arc).toHaveBeenCalled()
  })
  it('draws dark modified indicators', () => {
    const context = createCanvasContext()
    drawModifiedCellIndicator({
      context: context,
      rect: STANDARD_CELL_RECT,
      color: '#f00',
      isDark: true,
    })
    expect(context.moveTo).toHaveBeenCalledWith(...DARK_INDICATOR_START)
    expect(context.lineTo).toHaveBeenCalledWith(0, 0)
    expect(context.lineTo).toHaveBeenCalledWith(...DARK_INDICATOR_END)
    expect(context.stroke).toHaveBeenCalled()
  })
  it('draws read-only overlay', () => {
    const context = createCanvasContext()
    drawReadOnlyOverlay(context, TALL_CELL_RECT, '#eee')
    expect(context.fillRect).toHaveBeenCalledWith(...READ_ONLY_OVERLAY_RECT_ARGS)
  })
  it('draws FK ellipsis', () => {
    const context = createCanvasContext()
    drawForeignKeyEllipsis(context, STANDARD_CELL_RECT, '#f00')
    expect(context.fillText).toHaveBeenCalledWith('…', ...FOREIGN_KEY_ELLIPSIS_POSITION)
  })
  it('draws NULL text', () => {
    const context = createCanvasContext()
    drawNullText(context, STANDARD_CELL_RECT, DRAWER_THEME)
    expect(context.fillText).toHaveBeenCalledWith('NULL', ...CELL_TEXT_POSITION)
  })
  it('draws blob text', () => {
    const context = createCanvasContext()
    drawBlobText({
      context: context,
      rect: STANDARD_CELL_RECT,
      text: '[blob]',
      theme: DRAWER_THEME,
    })
    expect(context.fillText).toHaveBeenCalledWith('[blob]', ...CELL_TEXT_POSITION)
  })
})

describe('drawSkeletonCell', () => {
  it('caps the bar height to the cell and draws nothing for collapsed cells', () => {
    const context = createMockCanvasContext()
    drawSkeletonCell({
      context: context,
      ...SHORT_SKELETON_DRAW_PARAMS,
    })
    expect(context.fillRect).toHaveBeenCalledWith(...SKELETON_BAR_RECT_ARGS)

    vi.mocked(context.fillRect).mockClear()
    drawSkeletonCell({
      context: context,
      ...COLLAPSED_SKELETON_DRAW_PARAMS,
    })
    expect(context.fillRect).not.toHaveBeenCalled()
  })
})
