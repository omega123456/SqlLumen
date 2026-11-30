import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { domRect } from '../../helpers/dom-test-utils'
import {
  isDragHandleBlocked,
  usePointerTabDrag,
} from '../../../components/shared/use-pointer-tab-drag'
import {
  FIRST_TAB_POINTER_DOWN,
  FIRST_TAB_POINTER_POSITION,
  OUTSIDE_TABS_POINTER_POSITION,
  SUB_THRESHOLD_POINTER_POSITION,
  THIRD_TAB_POINTER_DOWN,
  THIRD_TAB_POINTER_POSITION,
  THIRD_TAB_SECONDARY_POINTER_DOWN,
} from './use-pointer-tab-drag.fixtures'

const TAB_IDS = ['first', 'second', 'third']
const TAB_TEST_ID_PREFIX = 'drag-tab-'
const TAB_TOP = 0
const TAB_BOTTOM = 30
const TAB_WIDTH = 100

interface DragHarnessProps {
  onReorder: (tabId: string, insertIndex: number) => void
  onSelect: (tabId: string) => void
}

function DragHarness({ onReorder, onSelect }: DragHarnessProps) {
  const { draggingTabId, dropIndicatorFor, startPointerDrag, isSelectSuppressed } =
    usePointerTabDrag({
      tabIds: TAB_IDS,
      tabTestIdPrefix: TAB_TEST_ID_PREFIX,
      onReorder: onReorder,
    })
  return (
    <div>
      <span data-testid="dragging-tab">{draggingTabId ?? 'none'}</span>
      {TAB_IDS.map((tabId) => (
        <div
          key={tabId}
          data-testid={`${TAB_TEST_ID_PREFIX}${tabId}`}
          data-drop-indicator={dropIndicatorFor(tabId) ?? 'none'}
          onPointerDown={(event) => startPointerDrag(tabId, event)}
          onClick={() => {
            if (isSelectSuppressed()) return
            onSelect(tabId)
          }}
        >
          {tabId}
          <button type="button">close {tabId}</button>
        </div>
      ))}
    </div>
  )
}

function mockTabRects(): void {
  TAB_IDS.forEach((tabId, index) => {
    const left = index * TAB_WIDTH
    vi.spyOn(
      screen.getByTestId(`${TAB_TEST_ID_PREFIX}${tabId}`),
      'getBoundingClientRect'
    ).mockReturnValue(domRect({ left: left, top: TAB_TOP, width: TAB_WIDTH, height: TAB_BOTTOM }))
  })
}

function renderHarness() {
  const onReorder = vi.fn()
  const onSelect = vi.fn()
  render(<DragHarness onReorder={onReorder} onSelect={onSelect} />)
  mockTabRects()
  return { onReorder: onReorder, onSelect: onSelect }
}

describe('isDragHandleBlocked', () => {
  it('blocks drags that start on interactive controls', () => {
    const button = document.createElement('button')
    expect(isDragHandleBlocked(button)).toBe(true)
  })

  it('allows drags from plain elements and non-element targets', () => {
    expect(isDragHandleBlocked(document.createElement('div'))).toBe(false)
    expect(isDragHandleBlocked(null)).toBe(false)
  })
})

describe('usePointerTabDrag', () => {
  it('reorders a tab dropped before another tab', () => {
    const { onReorder } = renderHarness()

    fireEvent.pointerDown(screen.getByTestId('drag-tab-third'), THIRD_TAB_POINTER_DOWN)
    fireEvent.pointerMove(window, FIRST_TAB_POINTER_POSITION)

    expect(screen.getByTestId('dragging-tab')).toHaveTextContent('third')
    expect(screen.getByTestId('drag-tab-first')).toHaveAttribute('data-drop-indicator', 'before')

    fireEvent.pointerUp(window, FIRST_TAB_POINTER_POSITION)

    expect(onReorder).toHaveBeenCalledWith('third', 0)
    expect(screen.getByTestId('dragging-tab')).toHaveTextContent('none')
  })

  it('ignores pointer movement below the drag threshold', () => {
    const { onReorder } = renderHarness()

    fireEvent.pointerDown(screen.getByTestId('drag-tab-first'), FIRST_TAB_POINTER_DOWN)
    fireEvent.pointerMove(window, SUB_THRESHOLD_POINTER_POSITION)
    fireEvent.pointerUp(window, SUB_THRESHOLD_POINTER_POSITION)

    expect(onReorder).not.toHaveBeenCalled()
  })

  it('clears the drop target when the pointer leaves every tab', () => {
    const { onReorder } = renderHarness()

    fireEvent.pointerDown(screen.getByTestId('drag-tab-first'), FIRST_TAB_POINTER_DOWN)
    fireEvent.pointerMove(window, THIRD_TAB_POINTER_POSITION)
    expect(screen.getByTestId('drag-tab-third')).toHaveAttribute('data-drop-indicator', 'after')

    fireEvent.pointerMove(window, OUTSIDE_TABS_POINTER_POSITION)
    expect(screen.getByTestId('drag-tab-third')).toHaveAttribute('data-drop-indicator', 'none')

    fireEvent.pointerUp(window, OUTSIDE_TABS_POINTER_POSITION)
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('does not commit a cancelled drag', () => {
    const { onReorder } = renderHarness()

    fireEvent.pointerDown(screen.getByTestId('drag-tab-third'), THIRD_TAB_POINTER_DOWN)
    fireEvent.pointerMove(window, FIRST_TAB_POINTER_POSITION)
    fireEvent.pointerCancel(window)

    expect(onReorder).not.toHaveBeenCalled()
  })

  it('ignores secondary buttons and drags from blocked controls', () => {
    const { onReorder } = renderHarness()

    fireEvent.pointerDown(screen.getByTestId('drag-tab-third'), THIRD_TAB_SECONDARY_POINTER_DOWN)
    fireEvent.pointerDown(screen.getByText('close third'), THIRD_TAB_POINTER_DOWN)
    fireEvent.pointerMove(window, FIRST_TAB_POINTER_POSITION)
    fireEvent.pointerUp(window, FIRST_TAB_POINTER_POSITION)

    expect(onReorder).not.toHaveBeenCalled()
  })

  it('suppresses the select that follows a completed drag', () => {
    const { onSelect } = renderHarness()

    fireEvent.pointerDown(screen.getByTestId('drag-tab-third'), THIRD_TAB_POINTER_DOWN)
    fireEvent.pointerMove(window, FIRST_TAB_POINTER_POSITION)
    fireEvent.pointerUp(window, FIRST_TAB_POINTER_POSITION)
    fireEvent.click(screen.getByTestId('drag-tab-third'))

    expect(onSelect).not.toHaveBeenCalled()
  })
})
