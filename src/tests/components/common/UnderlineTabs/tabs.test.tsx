import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { dispatchAuxClick } from '../../../helpers/dispatch-aux-click'
import userEvent from '@testing-library/user-event'
import { UnderlineTabBar, UnderlineTab } from '../../../../components/common/UnderlineTabs'

describe('UnderlineTabs', () => {
  it('renders simple tab and toggles data-active', () => {
    const { rerender } = render(
      <UnderlineTabBar>
        <UnderlineTab data-testid="t1" active={false} onClick={() => {}}>
          One
        </UnderlineTab>
      </UnderlineTabBar>
    )

    const btn = screen.getByTestId('t1')
    expect(btn).not.toHaveAttribute('data-active')
    expect(btn).toHaveTextContent('One')

    rerender(
      <UnderlineTabBar>
        <UnderlineTab data-testid="t1" active onClick={() => {}}>
          One
        </UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('t1')).toHaveAttribute('data-active')
  })

  it('renders split tab with suffix and marks active on cell', () => {
    render(
      <UnderlineTabBar>
        <UnderlineTab
          active
          data-testid="cell"
          onSelect={() => {}}
          prefix={<span data-testid="pfx">•</span>}
          suffix={
            <button type="button" aria-label="Close">
              ×
            </button>
          }
        >
          Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    expect(screen.getByTestId('cell')).toHaveAttribute('data-active')
    expect(screen.getByTestId('pfx')).toBeInTheDocument()
    expect(screen.getByLabelText('Close')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Label/ })).toBeInTheDocument()
  })

  it('renders a prefix before the tabs and the suffix after them', () => {
    const { rerender } = render(
      <UnderlineTabBar
        data-testid="wrap"
        variant="document"
        prefix={<span data-testid="pre">P</span>}
        suffix={<span data-testid="suf">S</span>}
      >
        <UnderlineTab data-testid="tab" onClick={() => {}}>
          A
        </UnderlineTab>
      </UnderlineTabBar>
    )
    const wrap = screen.getByTestId('wrap')
    const tab = screen.getByTestId('tab')
    expect(wrap.firstElementChild).toBe(screen.getByTestId('pre'))
    expect(screen.getByTestId('pre').compareDocumentPosition(tab)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(tab.compareDocumentPosition(screen.getByTestId('suf'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )

    rerender(
      <UnderlineTabBar data-testid="wrap" prefix={<span data-testid="pre">P</span>}>
        <UnderlineTab data-testid="tab" onClick={() => {}}>
          A
        </UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('wrap').firstElementChild).toBe(screen.getByTestId('pre'))
  })

  it('renders a prefix before the scroll area of scrollable bars', () => {
    render(
      <UnderlineTabBar data-testid="wrap" scrollable prefix={<span data-testid="pre">P</span>}>
        <UnderlineTab onClick={() => {}}>A</UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('wrap').firstElementChild).toBe(screen.getByTestId('pre'))
  })

  it('marks the selected tab with aria-selected on its focusable control', () => {
    render(
      <UnderlineTabBar>
        <UnderlineTab data-testid="simple-on" active onClick={() => {}}>
          On
        </UnderlineTab>
        <UnderlineTab data-testid="simple-off" onClick={() => {}}>
          Off
        </UnderlineTab>
        <UnderlineTab active onSelect={() => {}} suffix={<span>x</span>}>
          Split on
        </UnderlineTab>
        <UnderlineTab onSelect={() => {}} suffix={<span>x</span>}>
          Split off
        </UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('simple-on')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('simple-off')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('button', { name: 'Split on' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByRole('button', { name: 'Split off' })).toHaveAttribute(
      'aria-selected',
      'false'
    )
  })

  it('invokes onClick for simple and onSelect for split label', async () => {
    const user = userEvent.setup()
    const onSimple = vi.fn()
    const onSelect = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab onClick={onSimple}>A</UnderlineTab>
        <UnderlineTab onSelect={onSelect} suffix={<span />}>
          B
        </UnderlineTab>
      </UnderlineTabBar>
    )

    await user.click(screen.getByRole('button', { name: 'A' }))
    expect(onSimple).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))

    await user.click(screen.getByRole('button', { name: 'B' }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('invokes onSelect via Enter and Space key on split tab label', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab onSelect={onSelect} suffix={<span />}>
          Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    const labelButton = screen.getByRole('button', { name: 'Label' })
    labelButton.focus()

    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledExactlyOnceWith()

    await user.keyboard('{ }')
    expect(onSelect.mock.calls).toEqual([[], []])
  })

  it('does not invoke onSelect for non-Enter/Space keys on split tab', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab onSelect={onSelect} suffix={<span />}>
          Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    const labelButton = screen.getByRole('button', { name: 'Label' })
    labelButton.focus()

    await user.keyboard('{Tab}')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('invokes onAuxClick for simple and split tab cell', () => {
    const onAuxSimple = vi.fn()
    const onAuxSplit = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab data-testid="simple" onClick={() => {}} onAuxClick={onAuxSimple}>
          A
        </UnderlineTab>
        <UnderlineTab
          data-testid="split-cell"
          onSelect={() => {}}
          onAuxClick={onAuxSplit}
          suffix={<span />}
        >
          B
        </UnderlineTab>
      </UnderlineTabBar>
    )

    dispatchAuxClick(screen.getByTestId('simple'))
    expect(onAuxSimple).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'auxclick' })
    )

    dispatchAuxClick(screen.getByTestId('split-cell'))
    expect(onAuxSplit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'auxclick' })
    )
  })

  it('starts split-tab drag from label surface using outer draggable container', () => {
    const onDragStart = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab
          data-testid="split-cell"
          onSelect={() => {}}
          onDragStart={onDragStart}
          draggable
          suffix={<span>suffix</span>}
        >
          Drag Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    fireEvent.dragStart(screen.getByRole('button', { name: 'Drag Label' }))
    expect(onDragStart).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'dragstart' })
    )
  })
})
