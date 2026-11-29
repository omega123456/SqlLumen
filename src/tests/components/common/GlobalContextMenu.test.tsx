import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GlobalContextMenu } from '../../../components/common/GlobalContextMenu'
import { domRect, selectTextRange, stubClipboard } from '../../helpers/dom-test-utils'

const CONTEXT_MENU_POINT = { clientX: 1, clientY: 2 }
const NARROW_VIEWPORT_WIDTH_PX = 320
const NARROW_VIEWPORT_HEIGHT_PX = 240
const HELLO_SELECTION_END = 5
const INSERT_CARET_OFFSET = 2
const LINE_SELECTION_END = 4
const CUT_SELECTION_END = 2
const COPY_SELECTION_END = 4

describe('GlobalContextMenu', () => {
  beforeEach(() => {
    stubClipboard({
      readText: vi.fn<() => Promise<string>>().mockResolvedValue('pasted'),
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('prevents default browser context menu on non-editable surfaces', () => {
    render(
      <>
        <GlobalContextMenu />
        <div data-testid="surface">x</div>
      </>
    )

    const surface = screen.getByTestId('surface')
    const spy = vi.fn((event: Event) => {
      expect(event.defaultPrevented).toBe(true)
    })
    surface.addEventListener('contextmenu', spy)

    fireEvent.contextMenu(surface, { clientX: 12, clientY: 34, bubbles: true })

    expect(spy).toHaveBeenCalled()
    expect(screen.queryByTestId('global-context-menu')).not.toBeInTheDocument()
  })

  it('opens Cut/Copy/Paste menu on text input right-click and stops propagation', () => {
    const onParentMenu = vi.fn()

    render(
      <div onContextMenu={onParentMenu}>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="hello" />
      </div>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), { clientX: 50, clientY: 60, bubbles: true })

    expect(onParentMenu).not.toHaveBeenCalled()
    const menu = screen.getByTestId('global-context-menu')
    expect(menu).toBeInTheDocument()
    expect(screen.getByTestId('global-context-cut')).toBeInTheDocument()
    expect(screen.getByTestId('global-context-copy')).toBeInTheDocument()
    expect(screen.getByTestId('global-context-paste')).toBeInTheDocument()
  })

  it('dismisses on Escape', () => {
    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="a" />
      </>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), CONTEXT_MENU_POINT)
    expect(screen.getByTestId('global-context-menu')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('global-context-menu')).not.toBeInTheDocument()
  })

  it('dismisses on outside mousedown', () => {
    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="a" />
        <div data-testid="outside">out</div>
      </>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), CONTEXT_MENU_POINT)
    expect(screen.getByTestId('global-context-menu')).toBeInTheDocument()

    fireEvent.mouseDown(screen.getByTestId('outside'))
    expect(screen.queryByTestId('global-context-menu')).not.toBeInTheDocument()
  })

  it('clamps menu position to the viewport', () => {
    const innerWidth = vi
      .spyOn(window, 'innerWidth', 'get')
      .mockReturnValue(NARROW_VIEWPORT_WIDTH_PX)
    const innerHeight = vi
      .spyOn(window, 'innerHeight', 'get')
      .mockReturnValue(NARROW_VIEWPORT_HEIGHT_PX)

    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute('data-testid') === 'global-context-menu') {
          return domRect({ width: 280, height: 40 })
        }
        return domRect()
      })

    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="a" />
      </>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), { clientX: 300, clientY: 200 })

    const menu = screen.getByTestId('global-context-menu')
    expect(menu).toHaveStyle({ left: '36px', top: '196px' })

    rectSpy.mockRestore()
    innerWidth.mockRestore()
    innerHeight.mockRestore()
  })

  it('copies selected text from an input', async () => {
    const user = userEvent.setup()
    const { writeText } = stubClipboard()

    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="hello world" />
      </>
    )

    const input = screen.getByTestId<HTMLInputElement>('field')
    selectTextRange(input, 0, HELLO_SELECTION_END)

    fireEvent.contextMenu(input, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-copy'))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('hello')
    })
  })

  it('stops propagation for disabled inputs without opening the menu', () => {
    const onParent = vi.fn()
    render(
      <div onContextMenu={onParent}>
        <GlobalContextMenu />
        <input data-testid="field" disabled defaultValue="x" />
      </div>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), { ...CONTEXT_MENU_POINT, bubbles: true })

    expect(onParent).not.toHaveBeenCalled()
    expect(screen.queryByTestId('global-context-menu')).not.toBeInTheDocument()
  })

  it('cuts selected text from an input', async () => {
    const user = userEvent.setup()
    const { writeText } = stubClipboard()

    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="hello world" />
      </>
    )

    const input = screen.getByTestId<HTMLInputElement>('field')
    selectTextRange(input, 0, HELLO_SELECTION_END)

    fireEvent.contextMenu(input, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-cut'))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('hello')
      expect(input.value).toBe(' world')
    })
  })

  it('pastes into an input at the selection snapshot', async () => {
    const user = userEvent.setup()
    const readText = vi.fn().mockResolvedValue('NEW')
    stubClipboard({ readText: readText })

    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="hello" />
      </>
    )

    const input = screen.getByTestId<HTMLInputElement>('field')
    input.setSelectionRange(INSERT_CARET_OFFSET, INSERT_CARET_OFFSET)

    fireEvent.contextMenu(input, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-paste'))

    await waitFor(() => {
      expect(input.value).toBe('heNEWllo')
    })
  })

  it('disables cut and paste for read-only inputs', () => {
    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" readOnly defaultValue="abc" />
      </>
    )

    const input = screen.getByTestId<HTMLInputElement>('field')
    input.setSelectionRange(0, 1)

    fireEvent.contextMenu(input, CONTEXT_MENU_POINT)

    expect(screen.getByTestId('global-context-cut')).toBeDisabled()
    expect(screen.getByTestId('global-context-paste')).toBeDisabled()
    expect(screen.getByTestId('global-context-copy')).not.toBeDisabled()
  })

  it('copies from a textarea', async () => {
    const user = userEvent.setup()
    const { writeText } = stubClipboard()

    render(
      <>
        <GlobalContextMenu />
        <textarea data-testid="field" defaultValue="line one" />
      </>
    )

    const textarea = screen.getByTestId<HTMLTextAreaElement>('field')
    textarea.setSelectionRange(0, LINE_SELECTION_END)

    fireEvent.contextMenu(textarea, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-copy'))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('line')
    })
  })

  it('enables cut and copy when contenteditable has a selection', () => {
    render(
      <>
        <GlobalContextMenu />
        <div data-testid="ce" contentEditable="true" suppressContentEditableWarning>
          hello world
        </div>
      </>
    )

    const editable = screen.getByTestId('ce')
    const textNode = editable.firstChild as Text
    const range = document.createRange()
    range.setStart(textNode, 0)
    range.setEnd(textNode, HELLO_SELECTION_END)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.contextMenu(editable, CONTEXT_MENU_POINT)

    expect(screen.getByTestId('global-context-cut')).not.toBeDisabled()
    expect(screen.getByTestId('global-context-copy')).not.toBeDisabled()
    expect(screen.getByTestId('global-context-paste')).not.toBeDisabled()
  })

  it('invokes execCommand for cut on contenteditable', async () => {
    const user = userEvent.setup()
    const execSpy = vi.fn().mockReturnValue(true)
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execSpy,
    })
    stubClipboard()

    render(
      <>
        <GlobalContextMenu />
        <div data-testid="ce" contentEditable="true" suppressContentEditableWarning>
          hello
        </div>
      </>
    )

    const editable = screen.getByTestId('ce')
    const textNode = editable.firstChild as Text
    const range = document.createRange()
    range.setStart(textNode, 0)
    range.setEnd(textNode, CUT_SELECTION_END)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.contextMenu(editable, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-cut'))

    await waitFor(() => {
      expect(execSpy).toHaveBeenCalledWith('cut')
    })
  })

  it('invokes execCommand for copy on contenteditable', async () => {
    const user = userEvent.setup()
    const execSpy = vi.fn().mockReturnValue(true)
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execSpy,
    })
    stubClipboard()

    render(
      <>
        <GlobalContextMenu />
        <div data-testid="ce" contentEditable="true" suppressContentEditableWarning>
          hello
        </div>
      </>
    )

    const editable = screen.getByTestId('ce')
    const textNode = editable.firstChild as Text
    const range = document.createRange()
    range.setStart(textNode, 1)
    range.setEnd(textNode, COPY_SELECTION_END)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.contextMenu(editable, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-copy'))

    await waitFor(() => {
      expect(execSpy).toHaveBeenCalledWith('copy')
    })
  })

  it('pastes into contenteditable when execCommand paste fails', async () => {
    const user = userEvent.setup()
    const readText = vi.fn().mockResolvedValue('INS')
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(false),
    })
    stubClipboard({ readText: readText })

    render(
      <>
        <GlobalContextMenu />
        <div data-testid="ce" contentEditable="true" suppressContentEditableWarning>
          ab
        </div>
      </>
    )

    const editable = screen.getByTestId('ce')
    const textNode = editable.firstChild as Text
    const range = document.createRange()
    range.setStart(textNode, 1)
    range.setEnd(textNode, 1)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)

    fireEvent.contextMenu(editable, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-paste'))

    await waitFor(() => {
      expect(editable.textContent).toContain('INS')
      expect(editable.textContent).toContain('a')
      expect(editable.textContent).toContain('b')
    })
  })

  it('closes the menu when copy throws', async () => {
    const user = userEvent.setup()
    stubClipboard({
      writeText: vi
        .fn<(text: string) => Promise<void>>()
        .mockRejectedValue(new Error('clipboard failed')),
    })

    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="hello world" />
      </>
    )

    const input = screen.getByTestId<HTMLInputElement>('field')
    selectTextRange(input, 0, HELLO_SELECTION_END)

    fireEvent.contextMenu(input, CONTEXT_MENU_POINT)
    await user.click(screen.getByTestId('global-context-copy'))

    await waitFor(() => {
      expect(screen.queryByTestId('global-context-menu')).not.toBeInTheDocument()
    })
  })

  it('prevents default on menu mousedown to avoid stealing focus', () => {
    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="a" />
      </>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), CONTEXT_MENU_POINT)
    const menu = screen.getByTestId('global-context-menu')

    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    const preventSpy = vi.spyOn(ev, 'preventDefault')
    menu.dispatchEvent(ev)
    expect(preventSpy).toHaveBeenCalled()
  })

  it('portals the text context menu into an open dialog (top layer)', () => {
    render(
      <>
        <dialog open data-testid="modal-dlg">
          <input data-testid="field" defaultValue="test" />
        </dialog>
        <GlobalContextMenu />
      </>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), { clientX: 100, clientY: 120 })

    const menu = screen.getByTestId('global-context-menu')
    expect(screen.getByTestId('modal-dlg').contains(menu)).toBe(true)
  })

  it('uses dialog-local coordinates when the field is inside a transformed dialog', () => {
    render(
      <>
        <dialog open data-testid="modal-dlg">
          <input data-testid="field" defaultValue="x" />
        </dialog>
        <GlobalContextMenu />
      </>
    )

    const dlg = screen.getByTestId('modal-dlg')
    vi.spyOn(dlg, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 50, top: 40, width: 800, height: 600 })
    )

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('data-testid') === 'global-context-menu') {
        return domRect({ width: 160, height: 48 })
      }
      return domRect()
    })

    fireEvent.contextMenu(screen.getByTestId('field'), { clientX: 300, clientY: 220 })

    const menu = screen.getByTestId('global-context-menu')
    expect(menu).toHaveStyle({ left: '250px', top: '180px', position: 'absolute' })

    vi.restoreAllMocks()
  })

  it('portals to document.body when the input is only inside a CSS-transform wrapper', () => {
    render(
      <>
        <GlobalContextMenu />
        <div style={{ transform: 'translate(40px, 20px)' }}>
          <input data-testid="field" defaultValue="x" />
        </div>
      </>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), { clientX: 200, clientY: 100 })

    expect(screen.getByTestId('global-context-menu').parentElement).toBe(document.body)
  })
})
