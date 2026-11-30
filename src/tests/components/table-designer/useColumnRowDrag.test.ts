import { act, renderHook } from '@testing-library/react'
import type { PointerEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useColumnRowDrag } from '../../../components/table-designer/useColumnRowDrag'

const THIRD_ROW_INDEX = 2
const ROW_HEIGHT_PX = 30
const DRAG_COLUMN_COUNT = 4
const DRAG_PAST_TWO_ROWS_Y = 62
const BELOW_THRESHOLD_MOVE_Y = 2
const CANCELLED_DRAG_MOVE_Y = 40
const IGNORED_DRAG_MOVE_Y = 60
const SECONDARY_MOUSE_BUTTON = 2

function makeRow(): HTMLTableRowElement {
  const row = document.createElement('tr')
  Object.defineProperty(row, 'offsetHeight', { value: ROW_HEIGHT_PX })
  row.setPointerCapture = vi.fn()
  return row
}

interface PointerInit {
  row: HTMLTableRowElement
  clientY: number
  button?: number
  target?: EventTarget
}

function pointerEvent({ row, clientY, button = 0, target = row }: PointerInit) {
  return {
    button: button,
    target: target,
    clientY: clientY,
    pointerId: 1,
    currentTarget: row,
    preventDefault: vi.fn(),
  } as unknown as PointerEvent<HTMLTableRowElement>
}

function renderDrag() {
  const onSelect = vi.fn()
  const onReorder = vi.fn()
  const hook = renderHook(() =>
    useColumnRowDrag({ columnCount: DRAG_COLUMN_COUNT, onSelect: onSelect, onReorder: onReorder })
  )
  return { hook: hook, onSelect: onSelect, onReorder: onReorder }
}

describe('useColumnRowDrag', () => {
  it('selects the clicked row when no drag happened', () => {
    const { hook, onSelect } = renderDrag()
    act(() => hook.result.current.handlers.onRowClick(THIRD_ROW_INDEX))
    expect(onSelect).toHaveBeenCalledWith(THIRD_ROW_INDEX)
  })

  it('reorders after a drag past the threshold and swallows the closing click', () => {
    const { hook, onSelect, onReorder } = renderDrag()
    const row = makeRow()
    act(() => hook.result.current.handlers.onPointerDown(pointerEvent({ row: row, clientY: 0 }), 0))
    act(() =>
      hook.result.current.handlers.onPointerMove(
        pointerEvent({ row: row, clientY: DRAG_PAST_TWO_ROWS_Y })
      )
    )
    expect(hook.result.current.drag).toEqual({
      from: 0,
      to: THIRD_ROW_INDEX,
      rowHeight: ROW_HEIGHT_PX,
    })
    expect(row.style.transform).toBe('translateY(62px)')

    act(() =>
      hook.result.current.handlers.onPointerUp(
        pointerEvent({ row: row, clientY: DRAG_PAST_TWO_ROWS_Y })
      )
    )
    expect(onReorder).toHaveBeenCalledWith({ from: 0, to: THIRD_ROW_INDEX })
    expect(hook.result.current.drag).toBeNull()
    expect(row.style.transform).toBe('')

    act(() => hook.result.current.handlers.onRowClick(0))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('ignores moves below the drag threshold', () => {
    const { hook, onReorder } = renderDrag()
    const row = makeRow()
    act(() => hook.result.current.handlers.onPointerDown(pointerEvent({ row: row, clientY: 0 }), 1))
    act(() =>
      hook.result.current.handlers.onPointerMove(
        pointerEvent({ row: row, clientY: BELOW_THRESHOLD_MOVE_Y })
      )
    )
    act(() =>
      hook.result.current.handlers.onPointerUp(
        pointerEvent({ row: row, clientY: BELOW_THRESHOLD_MOVE_Y })
      )
    )
    expect(hook.result.current.drag).toBeNull()
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('does not reorder a cancelled drag', () => {
    const { hook, onReorder } = renderDrag()
    const row = makeRow()
    act(() => hook.result.current.handlers.onPointerDown(pointerEvent({ row: row, clientY: 0 }), 0))
    act(() =>
      hook.result.current.handlers.onPointerMove(
        pointerEvent({ row: row, clientY: CANCELLED_DRAG_MOVE_Y })
      )
    )
    act(() =>
      hook.result.current.handlers.onPointerCancel(
        pointerEvent({ row: row, clientY: CANCELLED_DRAG_MOVE_Y })
      )
    )
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('does not start a drag from a secondary button or an input', () => {
    const { hook } = renderDrag()
    const row = makeRow()
    const input = document.createElement('input')
    row.appendChild(input)
    act(() =>
      hook.result.current.handlers.onPointerDown(
        pointerEvent({ row: row, clientY: 0, button: SECONDARY_MOUSE_BUTTON }),
        0
      )
    )
    act(() =>
      hook.result.current.handlers.onPointerDown(
        pointerEvent({ row: row, clientY: 0, target: input }),
        0
      )
    )
    act(() =>
      hook.result.current.handlers.onPointerMove(
        pointerEvent({ row: row, clientY: IGNORED_DRAG_MOVE_Y })
      )
    )
    expect(hook.result.current.drag).toBeNull()
    expect(row.setPointerCapture).not.toHaveBeenCalled()
  })

  it('does not capture the pointer for a press on a portalled dropdown option', () => {
    const { hook } = renderDrag()
    const row = makeRow()
    const portalledOption = document.createElement('li')
    document.body.appendChild(portalledOption)
    act(() =>
      hook.result.current.handlers.onPointerDown(
        pointerEvent({ row: row, clientY: 0, target: portalledOption }),
        0
      )
    )
    expect(row.setPointerCapture).not.toHaveBeenCalled()
    portalledOption.remove()
  })
})
