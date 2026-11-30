import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GlobalContextMenu } from '../../../../components/common/GlobalContextMenu'
import { domRect, selectTextRange, stubClipboard } from '../../../helpers/dom-test-utils'
import {
  CONTEXT_MENU_POINT,
  HELLO_SELECTION_END,
  CUT_SELECTION_END,
  COPY_SELECTION_END,
  selectEditableRange,
  isGlobalContextMenu,
  setUpGlobalContextMenuTest,
  cleanUpGlobalContextMenuTest,
} from './test-helpers'
import {
  DIALOG_MENU_RECT,
  DIALOG_PORTAL_CLICK_POINT,
  TRANSFORM_WRAPPER_CLICK_POINT,
  TRANSFORMED_DIALOG_CLICK_POINT,
  TRANSFORMED_DIALOG_RECT,
} from './GlobalContextMenu.fixtures'

describe('GlobalContextMenu', () => {
  beforeEach(() => {
    setUpGlobalContextMenuTest()
  })
  afterEach(() => {
    cleanUpGlobalContextMenuTest()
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
    selectEditableRange(editable, 0, HELLO_SELECTION_END)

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
    selectEditableRange(editable, 0, CUT_SELECTION_END)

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
    selectEditableRange(editable, 1, COPY_SELECTION_END)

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
    selectEditableRange(editable, 1, 1)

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

    fireEvent.contextMenu(screen.getByTestId('field'), DIALOG_PORTAL_CLICK_POINT)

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
    vi.spyOn(dlg, 'getBoundingClientRect').mockReturnValue(domRect(TRANSFORMED_DIALOG_RECT))

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (isGlobalContextMenu(this)) {
        return domRect(DIALOG_MENU_RECT)
      }
      return domRect()
    })

    fireEvent.contextMenu(screen.getByTestId('field'), TRANSFORMED_DIALOG_CLICK_POINT)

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

    fireEvent.contextMenu(screen.getByTestId('field'), TRANSFORM_WRAPPER_CLICK_POINT)

    expect(screen.getByTestId('global-context-menu').parentElement).toBe(document.body)
  })
})
