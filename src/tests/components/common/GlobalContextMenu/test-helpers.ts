import { vi } from 'vitest'
import { requireDefined } from '../../../helpers/assertion-utils'
import { stubClipboard } from '../../../helpers/dom-test-utils'

export { CONTEXT_MENU_POINT } from './GlobalContextMenu.fixtures'
export const NARROW_VIEWPORT_WIDTH_PX = 320
export const NARROW_VIEWPORT_HEIGHT_PX = 240
export const HELLO_SELECTION_END = 5
export const INSERT_CARET_OFFSET = 2
export const LINE_SELECTION_END = 4
export const CUT_SELECTION_END = 2
export const COPY_SELECTION_END = 4

export function selectEditableRange(editable: HTMLElement, start: number, end: number): void {
  const textNode = requireDefined(editable.firstChild, 'editable text node')
  const range = document.createRange()
  range.setStart(textNode, start)
  range.setEnd(textNode, end)
  const selection = requireDefined(window.getSelection(), 'window selection')
  selection.removeAllRanges()
  selection.addRange(range)
}

export function isGlobalContextMenu(element: HTMLElement): boolean {
  return element.getAttribute('data-testid') === 'global-context-menu'
}

export function setUpGlobalContextMenuTest(): void {
  stubClipboard({
    readText: vi.fn<() => Promise<string>>().mockResolvedValue('pasted'),
  })
}

export function cleanUpGlobalContextMenuTest(): void {
  vi.restoreAllMocks()
}
