import { fireEvent, screen } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

export interface DomRectInit {
  x?: number
  y?: number
  left?: number
  top?: number
  width?: number
  height?: number
  right?: number
  bottom?: number
}

export function domRect(partial: DomRectInit = {}): DOMRect {
  const left = partial.left ?? partial.x ?? 0
  const top = partial.top ?? partial.y ?? 0
  const width = partial.width ?? 0
  const height = partial.height ?? 0
  const right = partial.right ?? left + width
  const bottom = partial.bottom ?? top + height
  return {
    x: left,
    y: top,
    left: left,
    top: top,
    width: width,
    height: height,
    right: right,
    bottom: bottom,
    toJSON: () => ({}),
  }
}

type ScrollMetric =
  'scrollWidth' | 'clientWidth' | 'scrollLeft' | 'scrollHeight' | 'clientHeight' | 'scrollTop'

export function defineScrollMetric(element: Element, metric: ScrollMetric, value: number): void {
  Object.defineProperty(element, metric, {
    configurable: true,
    writable: true,
    value: value,
  })
}

export interface ClipboardStub {
  writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>
  readText: ReturnType<typeof vi.fn<() => Promise<string>>>
}

export function stubClipboard(overrides: Partial<ClipboardStub> = {}): ClipboardStub {
  const clipboard: ClipboardStub = {
    writeText: overrides.writeText ?? vi.fn<(text: string) => Promise<void>>().mockResolvedValue(),
    readText: overrides.readText ?? vi.fn<() => Promise<string>>().mockResolvedValue(''),
  }
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    writable: true,
    value: clipboard,
  })
  return clipboard
}

export function requireElement<TElement extends Element>(
  element: Element | null,
  elementType: abstract new () => TElement,
  description: string
): TElement {
  if (!(element instanceof elementType)) {
    throw new Error(`Expected ${description} to be an instance of ${elementType.name}`)
  }
  return element
}

export function queryElement<TElement extends Element>(
  root: ParentNode,
  selector: string,
  elementType: abstract new () => TElement
): TElement {
  return requireElement(root.querySelector(selector), elementType, selector)
}

export function getInputByTestId(testId: string): HTMLInputElement {
  return requireElement(screen.getByTestId(testId), HTMLInputElement, `[data-testid="${testId}"]`)
}

export function getTextAreaByTestId(testId: string): HTMLTextAreaElement {
  return requireElement(
    screen.getByTestId(testId),
    HTMLTextAreaElement,
    `[data-testid="${testId}"]`
  )
}

export function getButtonByTestId(testId: string): HTMLButtonElement {
  return requireElement(screen.getByTestId(testId), HTMLButtonElement, `[data-testid="${testId}"]`)
}

export function setInputValue(testId: string, value: string): HTMLElement {
  const input = screen.getByTestId(testId)
  fireEvent.change(input, { target: { value: value } })
  return input
}

export function checkboxIn(testId: string): HTMLInputElement {
  const wrapper = screen.getByTestId(testId)
  if (wrapper instanceof HTMLInputElement) return wrapper
  const input = wrapper.querySelector('input')
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`No checkbox input found inside [data-testid="${testId}"]`)
  }
  return input
}

export function selectTextRange(
  element: HTMLInputElement | HTMLTextAreaElement,
  start: number,
  end: number
): void {
  element.focus()
  element.setSelectionRange(start, end)
}

interface ExportRestoration {
  target: object
  key: PropertyKey
  descriptor: PropertyDescriptor | undefined
}

const exportRestorations: ExportRestoration[] = []

afterEach(() => {
  while (exportRestorations.length > 0) {
    const entry = exportRestorations.pop()
    if (!entry) continue
    if (entry.descriptor) {
      Object.defineProperty(entry.target, entry.key, entry.descriptor)
      continue
    }
    delete (entry.target as Record<PropertyKey, unknown>)[entry.key]
  }
})

export function replaceModuleExport<Module extends object, Key extends keyof Module>(
  moduleObject: Module,
  exportName: Key,
  replacement: Module[Key]
): void {
  const descriptor = Object.getOwnPropertyDescriptor(moduleObject, exportName)
  exportRestorations.push({ target: moduleObject, key: exportName, descriptor: descriptor })
  Object.defineProperty(moduleObject, exportName, {
    configurable: true,
    writable: true,
    value: replacement,
  })
}
