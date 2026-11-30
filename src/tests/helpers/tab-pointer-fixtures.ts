import { domRect } from './dom-test-utils'

export interface PointerPoint {
  clientX: number
  clientY: number
}

export interface TabDragScenario {
  targetRect: DOMRect
  start: PointerPoint
  end: PointerPoint
}

const TAB_ROW_CENTER_Y = 15

function tabRectAt(left: number): DOMRect {
  return domRect({ left: left, top: 0, width: 100, height: 30 })
}

function pointInTabRow(clientX: number): PointerPoint {
  return { clientX: clientX, clientY: TAB_ROW_CENTER_Y }
}

export const TAB_CONTEXT_MENU_POINT: PointerPoint = { clientX: 120, clientY: 120 }

export const TAB_ANCHOR_RECT = domRect({ left: 123, top: 10, width: 100, height: 24 })

export const TAB_DRAG_SCENARIOS = {
  dropOnRightHalfOfEarlierTab: {
    targetRect: tabRectAt(100),
    start: pointInTabRow(260),
    end: pointInTabRow(198),
  },
  dropOnLeftHalfOfEarlierTab: {
    targetRect: tabRectAt(100),
    start: pointInTabRow(260),
    end: pointInTabRow(130),
  },
  dropOnRightHalfOfLaterTab: {
    targetRect: tabRectAt(200),
    start: pointInTabRow(120),
    end: pointInTabRow(270),
  },
  dropAtLeftEdgeOfNextTab: {
    targetRect: tabRectAt(220),
    start: pointInTabRow(180),
    end: pointInTabRow(222),
  },
  dragFromCloseButton: {
    targetRect: tabRectAt(100),
    start: pointInTabRow(210),
    end: pointInTabRow(120),
  },
  shortDragOnPinnedTab: {
    targetRect: tabRectAt(100),
    start: pointInTabRow(180),
    end: pointInTabRow(188),
  },
} satisfies Record<string, TabDragScenario>
