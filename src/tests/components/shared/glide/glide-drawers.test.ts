import { describe, expect, it, vi } from 'vitest'
import {
  drawBlobText,
  drawForeignKeyEllipsis,
  drawModifiedCellIndicator,
  drawNullText,
  drawReadOnlyOverlay,
  drawSelectedRowAccent,
  drawSkeletonCell,
} from '../../../../components/shared/glide/glide-drawers'
import type { Theme } from '@glideapps/glide-data-grid'

function createCanvasContext(): CanvasRenderingContext2D {
  return {
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    fillText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    set fillStyle(_value: string) {},
    set strokeStyle(_value: string) {},
    set font(_value: string) {},
    set textAlign(_value: CanvasTextAlign) {},
  } as unknown as CanvasRenderingContext2D
}

const theme = {
  textLight: '#999',
  textMedium: '#777',
  baseFontStyle: '13px',
  fontFamily: 'monospace',
  cellHorizontalPadding: 10,
} as Theme

describe('glide-drawers', () => {
  it('draws selected row accent', () => {
    const context = createCanvasContext()
    drawSelectedRowAccent(context, { x: 1, y: 2, width: 30, height: 40 }, '#f00')
    expect(context.fillRect).toHaveBeenCalledWith(1, 2, 2, 40)
  })
  it('draws modified indicators', () => {
    const context = createCanvasContext()
    drawModifiedCellIndicator({
      context: context,
      rect: { x: 0, y: 0, width: 30, height: 20 },
      color: '#f00',
      isDark: false,
    })
    expect(context.arc).toHaveBeenCalled()
  })
  it('draws dark modified indicators', () => {
    const context = createCanvasContext()
    drawModifiedCellIndicator({
      context: context,
      rect: { x: 0, y: 0, width: 30, height: 20 },
      color: '#f00',
      isDark: true,
    })
    expect(context.moveTo).toHaveBeenCalledWith(0, 6)
    expect(context.lineTo).toHaveBeenCalledWith(0, 0)
    expect(context.lineTo).toHaveBeenCalledWith(6, 0)
    expect(context.stroke).toHaveBeenCalled()
  })
  it('draws read-only overlay', () => {
    const context = createCanvasContext()
    drawReadOnlyOverlay(context, { x: 1, y: 2, width: 30, height: 40 }, '#eee')
    expect(context.fillRect).toHaveBeenCalledWith(1, 2, 30, 40)
  })
  it('draws FK ellipsis', () => {
    const context = createCanvasContext()
    drawForeignKeyEllipsis(context, { x: 0, y: 0, width: 30, height: 20 }, '#f00')
    expect(context.fillText).toHaveBeenCalledWith('…', 22, 14)
  })
  it('draws NULL text', () => {
    const context = createCanvasContext()
    drawNullText(context, { x: 0, y: 0, width: 30, height: 20 }, theme)
    expect(context.fillText).toHaveBeenCalledWith('NULL', 10, 14)
  })
  it('draws blob text', () => {
    const context = createCanvasContext()
    drawBlobText({
      context: context,
      rect: { x: 0, y: 0, width: 30, height: 20 },
      text: '[blob]',
      theme: theme,
    })
    expect(context.fillText).toHaveBeenCalledWith('[blob]', 10, 14)
  })
})

describe('drawSkeletonCell', () => {
  it('caps the bar height to the cell and draws nothing for collapsed cells', () => {
    const context = { fillRect: vi.fn(), save: vi.fn(), restore: vi.fn(), fillStyle: '' }
    drawSkeletonCell({
      context: context as unknown as CanvasRenderingContext2D,
      rect: { x: 0, y: 0, width: 50, height: 10 },
      color: 'red',
      horizontalPadding: 4,
      lineHeight: 20,
    })
    expect(context.fillRect).toHaveBeenCalledWith(4, 2, 42, 6)

    context.fillRect.mockClear()
    drawSkeletonCell({
      context: context as unknown as CanvasRenderingContext2D,
      rect: { x: 0, y: 0, width: 8, height: 28 },
      color: 'red',
      horizontalPadding: 4,
      lineHeight: 13,
    })
    expect(context.fillRect).not.toHaveBeenCalled()
  })
})
