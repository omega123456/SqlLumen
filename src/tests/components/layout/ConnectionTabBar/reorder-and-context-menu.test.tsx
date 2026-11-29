import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConnectionTabBar } from '../../../../components/layout/ConnectionTabBar'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { domRect, queryElement } from '../../../helpers/dom-test-utils'
import { resetConnectionTabBarState, seedSessionTabs } from './test-helpers'

beforeEach(() => {
  resetConnectionTabBarState()
})

describe('ConnectionTabBar reorder and context menu', () => {
  it('renders connection tabs using explicit connection order', () => {
    seedSessionTabs(['sess-3', 'sess-1', 'sess-2'])

    render(<ConnectionTabBar />)

    const labels = screen.getAllByRole('button').map((el) => el.textContent ?? '')
    const compact = labels.join(' ')
    expect(compact.indexOf('Three')).toBeLessThan(compact.indexOf('One'))
    expect(compact.indexOf('One')).toBeLessThan(compact.indexOf('Two'))
  })

  it('supports pointer-driven reorder without changing active tab', async () => {
    seedSessionTabs(['sess-1', 'sess-2', 'sess-3'])

    render(<ConnectionTabBar />)

    const from = screen.getByTestId('connection-session-tab-sess-3')
    const to = screen.getByTestId('connection-session-tab-sess-1')
    vi.spyOn(to, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 100, top: 0, width: 100, height: 30 })
    )

    fireEvent.pointerDown(from, { button: 0, clientX: 280, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 198, clientY: 15 })
    await waitFor(() => expect(from).toHaveAttribute('data-dragging', 'true'))
    fireEvent.pointerUp(window, { clientX: 198, clientY: 15 })

    expect(useConnectionStore.getState().activeConnectionOrder).toEqual([
      'sess-1',
      'sess-3',
      'sess-2',
    ])
    expect(useConnectionStore.getState().activeTabId).toBe('sess-1')
  })

  it('does not initiate pointer reorder from the close button', () => {
    seedSessionTabs(['sess-1', 'sess-2'])

    render(<ConnectionTabBar />)

    const close = screen.getByLabelText('Close Two')
    fireEvent.pointerDown(close, { button: 0, clientX: 210, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 120, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 120, clientY: 15 })

    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-1', 'sess-2'])
  })

  it('starts pointer reorder from the connection tab container body (not only label hotspot)', async () => {
    seedSessionTabs(['sess-1', 'sess-2'])

    render(<ConnectionTabBar />)
    const tab = screen.getByTestId('connection-session-tab-sess-1')
    const targetTab = screen.getByTestId('connection-session-tab-sess-2')
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 220, top: 0, width: 100, height: 30 })
    )

    fireEvent.pointerDown(tab, { button: 0, clientX: 180, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 222, clientY: 15 })

    await waitFor(() => expect(tab).toHaveAttribute('data-dragging', 'true'))
    fireEvent.pointerUp(window, { clientX: 222, clientY: 15 })

    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-1', 'sess-2'])
  })

  it('opens context menu from right-click and supports move actions', async () => {
    const user = userEvent.setup()
    seedSessionTabs(['sess-1', 'sess-2'])

    render(<ConnectionTabBar />)

    fireEvent.contextMenu(screen.getByTestId('connection-session-tab-sess-2'), {
      clientX: 40,
      clientY: 50,
    })
    expect(screen.getByTestId('tab-context-menu')).toBeInTheDocument()

    await user.click(screen.getByTestId('tab-context-menu-item-move-left'))
    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-2', 'sess-1'])

    fireEvent.contextMenu(screen.getByTestId('connection-session-tab-sess-2'), {
      clientX: 40,
      clientY: 50,
    })
    await user.click(screen.getByTestId('tab-context-menu-item-move-right'))
    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-1', 'sess-2'])

    fireEvent.contextMenu(screen.getByTestId('connection-session-tab-sess-1'), {
      clientX: 40,
      clientY: 50,
    })
    await user.click(screen.getByTestId('tab-context-menu-item-move-end'))
    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-2', 'sess-1'])

    fireEvent.contextMenu(screen.getByTestId('connection-session-tab-sess-1'), {
      clientX: 40,
      clientY: 50,
    })
    await user.click(screen.getByTestId('tab-context-menu-item-move-start'))
    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-1', 'sess-2'])
  })

  it('opens context menu with Shift+F10 and Menu key and anchors from tab rectangle', () => {
    const conn1 = makeActiveConnection({ id: 'sess-1' })

    useConnectionStore.setState({
      activeConnections: { 'sess-1': conn1 },
      activeConnectionOrder: ['sess-1'],
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)

    const tab = screen.getByTestId('connection-session-tab-sess-1')
    vi.spyOn(tab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 123, top: 10, width: 100, height: 24 })
    )

    fireEvent.keyDown(tab.querySelector('[role="button"]') ?? tab, { key: 'F10', shiftKey: true })
    const menu = screen.getByTestId('tab-context-menu')
    const left = Number.parseFloat(menu.style.left)
    const top = Number.parseFloat(menu.style.top)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(top).toBeGreaterThanOrEqual(0)

    fireEvent.keyDown(tab.querySelector('[role="button"]') ?? tab, { key: 'ContextMenu' })
    expect(screen.getByTestId('tab-context-menu')).toBeInTheDocument()
  })

  it('restores focus to invoker tab after context-menu action, or active tab when invoker is missing', async () => {
    const user = userEvent.setup()
    seedSessionTabs(['sess-1', 'sess-2'])

    render(<ConnectionTabBar />)

    const tab2 = screen.getByTestId('connection-session-tab-sess-2')
    const tab2Label = queryElement(tab2, '[role="button"]', HTMLElement)
    tab2Label.focus()
    fireEvent.contextMenu(tab2, { clientX: 20, clientY: 20 })
    await user.click(screen.getByTestId('tab-context-menu-item-move-left'))
    expect(tab2Label).toHaveFocus()

    fireEvent.contextMenu(screen.getByTestId('connection-session-tab-sess-2'), {
      clientX: 20,
      clientY: 20,
    })
    act(() => {
      seedSessionTabs(['sess-1'])
    })
    fireEvent.keyDown(document, { key: 'Escape' })
    const tab1Label = queryElement(
      screen.getByTestId('connection-session-tab-sess-1'),
      '[role="button"]',
      HTMLElement
    )
    await waitFor(() => expect(tab1Label).toHaveFocus())
  })

  it('keeps duplicate suffix ordering deterministic after reorder', () => {
    const profile = makeSavedConnection({ id: 'shared', name: 'Prod' })
    const firstConnection = makeActiveConnection({ id: 'sess-a', profile: profile })
    const secondConnection = makeActiveConnection({ id: 'sess-b', profile: profile })
    const thirdConnection = makeActiveConnection({ id: 'sess-c', profile: profile })

    useConnectionStore.setState({
      activeConnections: {
        'sess-a': firstConnection,
        'sess-b': secondConnection,
        'sess-c': thirdConnection,
      },
      activeConnectionOrder: ['sess-b', 'sess-a', 'sess-c'],
      activeTabId: 'sess-b',
    })

    render(<ConnectionTabBar />)

    expect(screen.getByText(/^Prod$/)).toBeInTheDocument()
    expect(screen.getByText('Prod (2)')).toBeInTheDocument()
    expect(screen.getByText('Prod (3)')).toBeInTheDocument()
  })
})
