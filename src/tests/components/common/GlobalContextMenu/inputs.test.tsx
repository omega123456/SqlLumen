import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GlobalContextMenu } from '../../../../components/common/GlobalContextMenu'
import { domRect, selectTextRange, stubClipboard } from '../../../helpers/dom-test-utils'
import {
  CONTEXT_MENU_POINT,
  NARROW_VIEWPORT_WIDTH_PX,
  NARROW_VIEWPORT_HEIGHT_PX,
  HELLO_SELECTION_END,
  INSERT_CARET_OFFSET,
  LINE_SELECTION_END,
  isGlobalContextMenu,
  setUpGlobalContextMenuTest,
  cleanUpGlobalContextMenuTest,
} from './test-helpers'
import {
  CLAMP_CLICK_POINT,
  CLAMP_MENU_RECT,
  INPUT_CONTEXT_MENU_EVENT,
  SURFACE_CONTEXT_MENU_EVENT,
} from './GlobalContextMenu.fixtures'

describe('GlobalContextMenu', () => {
  beforeEach(() => {
    setUpGlobalContextMenuTest()
  })
  afterEach(() => {
    cleanUpGlobalContextMenuTest()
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

    fireEvent.contextMenu(surface, SURFACE_CONTEXT_MENU_EVENT)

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

    fireEvent.contextMenu(screen.getByTestId('field'), INPUT_CONTEXT_MENU_EVENT)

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
        if (isGlobalContextMenu(this)) {
          return domRect(CLAMP_MENU_RECT)
        }
        return domRect()
      })

    render(
      <>
        <GlobalContextMenu />
        <input data-testid="field" defaultValue="a" />
      </>
    )

    fireEvent.contextMenu(screen.getByTestId('field'), CLAMP_CLICK_POINT)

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
})
