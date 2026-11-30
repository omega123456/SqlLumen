import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useShortcut } from '../../hooks/useShortcut'
import { useShortcutStore, DEFAULT_SHORTCUTS } from '../../stores/shortcut-store'

function fireKeydown(
  key: string,
  options: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean } = {},
  target?: HTMLElement
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: key,
    ctrlKey: options.ctrlKey ?? false,
    shiftKey: options.shiftKey ?? false,
    altKey: options.altKey ?? false,
    metaKey: options.metaKey ?? false,
    bubbles: true,
    cancelable: true,
  })

  if (target) {
    Object.defineProperty(event, 'target', { value: target, writable: false })
  }

  window.dispatchEvent(event)
  return event
}

function setActiveElement(element: Element): void {
  Object.defineProperty(document, 'activeElement', {
    value: element,
    configurable: true,
  })
}

function focusInsideMonacoEditor(): HTMLDivElement {
  const monacoContainer = document.createElement('div')
  monacoContainer.classList.add('monaco-editor')
  const innerElement = document.createElement('div')
  monacoContainer.appendChild(innerElement)
  document.body.appendChild(monacoContainer)
  setActiveElement(innerElement)
  return monacoContainer
}

function releaseMonacoEditorFocus(monacoContainer: HTMLDivElement): void {
  setActiveElement(document.body)
  document.body.removeChild(monacoContainer)
}

beforeEach(() => {
  useShortcutStore.setState({
    shortcuts: { ...DEFAULT_SHORTCUTS },
    recordingActionId: null,
    conflictActionId: null,
    _pendingBinding: null,
    _pendingActionId: null,
    _actions: {},
  })
})

afterEach(() => {
  const state = useShortcutStore.getState()
  for (const key of Object.keys(state._actions)) {
    delete state._actions[key]
  }
})

describe('useShortcut', () => {
  it('dispatches registered action on matching keydown', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('execute-query', callback)

    const { unmount } = renderHook(() => useShortcut())

    fireKeydown('F9')
    expect(callback).toHaveBeenCalledExactlyOnceWith()

    unmount()
  })

  it('does NOT fire when typing in an INPUT element', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('execute-query', callback)

    const { unmount } = renderHook(() => useShortcut())

    const input = document.createElement('input')
    document.body.appendChild(input)
    fireKeydown('F9', {}, input)

    expect(callback).not.toHaveBeenCalled()

    document.body.removeChild(input)
    unmount()
  })

  it('does NOT fire when typing in a TEXTAREA element', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('execute-query', callback)

    const { unmount } = renderHook(() => useShortcut())

    const textarea = document.createElement('textarea')
    document.body.appendChild(textarea)
    fireKeydown('F9', {}, textarea)

    expect(callback).not.toHaveBeenCalled()

    document.body.removeChild(textarea)
    unmount()
  })

  it('does NOT fire when typing in a SELECT element', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('execute-query', callback)

    const { unmount } = renderHook(() => useShortcut())

    const select = document.createElement('select')
    document.body.appendChild(select)
    fireKeydown('F9', {}, select)

    expect(callback).not.toHaveBeenCalled()

    document.body.removeChild(select)
    unmount()
  })

  it('fires editor-context shortcuts when Monaco editor is focused', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('execute-query', callback)

    const { unmount } = renderHook(() => useShortcut())

    const monacoContainer = focusInsideMonacoEditor()

    fireKeydown('F9')
    expect(callback).toHaveBeenCalledExactlyOnceWith()

    releaseMonacoEditorFocus(monacoContainer)
    unmount()
  })

  it('fires new-query-tab shortcut (Ctrl+T) when Monaco editor is focused', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('new-query-tab', callback)

    const { unmount } = renderHook(() => useShortcut())

    const monacoContainer = focusInsideMonacoEditor()

    fireKeydown('T', { ctrlKey: true })
    expect(callback).toHaveBeenCalledExactlyOnceWith()

    releaseMonacoEditorFocus(monacoContainer)
    unmount()
  })

  it('does NOT fire non-editor-context shortcuts when Monaco editor is focused', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('settings', callback)

    const { unmount } = renderHook(() => useShortcut())

    const monacoContainer = focusInsideMonacoEditor()

    fireKeydown(',', { ctrlKey: true })
    expect(callback).not.toHaveBeenCalled()

    releaseMonacoEditorFocus(monacoContainer)
    unmount()
  })

  it('handles modifier key combos correctly', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('save-file', callback)

    const { unmount } = renderHook(() => useShortcut())

    fireKeydown('S', { ctrlKey: true })
    expect(callback).toHaveBeenCalledExactlyOnceWith()

    unmount()
  })

  it('does not match when modifier keys are wrong', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('save-file', callback)

    const { unmount } = renderHook(() => useShortcut())

    fireKeydown('S')
    expect(callback).not.toHaveBeenCalled()

    unmount()
  })

  it('cleans up listener on unmount', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('execute-query', callback)

    const { unmount } = renderHook(() => useShortcut())
    unmount()

    fireKeydown('F9')
    expect(callback).not.toHaveBeenCalled()
  })

  it('fires global actions (zoom-in) when focus is on INPUT element', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('zoom-in', callback)

    const { unmount } = renderHook(() => useShortcut())

    const input = document.createElement('input')
    document.body.appendChild(input)
    fireKeydown('=', { ctrlKey: true }, input)

    expect(callback).toHaveBeenCalledExactlyOnceWith()

    document.body.removeChild(input)
    unmount()
  })

  it('fires global actions (zoom-out) when focus is on TEXTAREA element', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('zoom-out', callback)

    const { unmount } = renderHook(() => useShortcut())

    const textarea = document.createElement('textarea')
    document.body.appendChild(textarea)
    fireKeydown('-', { ctrlKey: true }, textarea)

    expect(callback).toHaveBeenCalledExactlyOnceWith()

    document.body.removeChild(textarea)
    unmount()
  })

  it('fires global actions (zoom-reset) when focus is on SELECT element', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('zoom-reset', callback)

    const { unmount } = renderHook(() => useShortcut())

    const select = document.createElement('select')
    document.body.appendChild(select)
    fireKeydown('0', { ctrlKey: true }, select)

    expect(callback).toHaveBeenCalledExactlyOnceWith()

    document.body.removeChild(select)
    unmount()
  })

  it('does NOT fire non-global actions on INPUT/TEXTAREA/SELECT elements', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('execute-query', callback)

    const { unmount } = renderHook(() => useShortcut())

    const input = document.createElement('input')
    document.body.appendChild(input)
    fireKeydown('F9', {}, input)
    expect(callback).not.toHaveBeenCalled()

    const textarea = document.createElement('textarea')
    document.body.appendChild(textarea)
    fireKeydown('F9', {}, textarea)
    expect(callback).not.toHaveBeenCalled()

    const select = document.createElement('select')
    document.body.appendChild(select)
    fireKeydown('F9', {}, select)
    expect(callback).not.toHaveBeenCalled()

    document.body.removeChild(input)
    document.body.removeChild(textarea)
    document.body.removeChild(select)
    unmount()
  })

  it('fires global actions (zoom-in) inside Monaco context', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('zoom-in', callback)

    const { unmount } = renderHook(() => useShortcut())

    const monacoContainer = focusInsideMonacoEditor()

    fireKeydown('=', { ctrlKey: true })
    expect(callback).toHaveBeenCalledExactlyOnceWith()

    releaseMonacoEditorFocus(monacoContainer)
    unmount()
  })

  it('normalizes + key to = and triggers zoom-in (Cmd+Shift+=)', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('zoom-in', callback)

    const { unmount } = renderHook(() => useShortcut())

    // Browsers report Shift+= with e.key '+'.
    fireKeydown('+', { ctrlKey: true, shiftKey: true })
    expect(callback).toHaveBeenCalledExactlyOnceWith()

    unmount()
  })

  it('fires reveal-in-object-browser (Shift+F1) from Monaco and from an input', () => {
    const callback = vi.fn()
    useShortcutStore.getState().registerAction('reveal-in-object-browser', callback)

    const { unmount } = renderHook(() => useShortcut())

    fireKeydown('F1', { shiftKey: true })
    expect(callback.mock.calls).toEqual([[]])

    const input = document.createElement('input')
    document.body.appendChild(input)
    fireKeydown('F1', { shiftKey: true }, input)
    expect(callback.mock.calls).toEqual([[], []])
    document.body.removeChild(input)

    const monacoContainer = focusInsideMonacoEditor()

    fireKeydown('F1', { shiftKey: true })
    expect(callback.mock.calls).toEqual([[], [], []])

    releaseMonacoEditorFocus(monacoContainer)

    fireKeydown('F1')
    expect(callback.mock.calls).toEqual([[], [], []])
    unmount()
  })
})
