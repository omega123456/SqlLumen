import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import {
  dispatchAuxClick,
  dispatchSecondaryButtonAuxClick,
} from '../../../helpers/dispatch-aux-click'
import userEvent from '@testing-library/user-event'
import { ConnectionTabBar } from '../../../../components/layout/ConnectionTabBar'
import { currentTheme } from '../../../../lib/theme-tokens'
import { useThemeStore } from '../../../../stores/theme-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useConnectionsPageStore } from '../../../../stores/connections-page-store'
import { useCommandPaletteStore } from '../../../../stores/command-palette-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { resetConnectionTabBarState } from './test-helpers'

beforeEach(() => {
  resetConnectionTabBarState()
})

describe('ConnectionTabBar tabs and controls', () => {
  it('renders the Show connections button', () => {
    render(<ConnectionTabBar />)
    expect(screen.getByLabelText('Show connections')).toBeInTheDocument()
  })

  it('renders the theme toggle button', () => {
    render(<ConnectionTabBar />)
    expect(screen.getByTestId('theme-toggle')).toBeInTheDocument()
  })

  it('renders the settings gear button', () => {
    render(<ConnectionTabBar />)
    expect(screen.getByLabelText('Settings')).toBeInTheDocument()
  })

  it('renders empty tab bar with only utility buttons when no connections active', () => {
    render(<ConnectionTabBar />)
    expect(screen.getByLabelText('Show connections')).toBeInTheDocument()
    expect(screen.getByTestId('theme-toggle')).toBeInTheDocument()
    expect(screen.getByLabelText('Settings')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Close/ })).not.toBeInTheDocument()
  })

  it('shows Unnamed connection when profile name is blank', () => {
    const profile = makeSavedConnection({ name: '   ' })
    const conn = makeActiveConnection({ profile })

    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<ConnectionTabBar />)

    expect(screen.getByText('Unnamed connection')).toBeInTheDocument()
    const closeBtn = screen.getByLabelText('Close Unnamed connection')
    expect(closeBtn).toBeInTheDocument()
  })

  it('renders a tab for each active connection with correct name and color', () => {
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    const profile2 = makeSavedConnection({ id: 'conn-2', name: 'Staging DB', color: '#ef4444' })
    const secondConnection = makeActiveConnection({ id: 'sess-2', profile: profile2 })

    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection, 'sess-2': secondConnection },
      activeConnectionOrder: ['sess-1', 'sess-2'],
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)

    expect(screen.getByText('Test DB')).toBeInTheDocument()
    expect(screen.getByText('Staging DB')).toBeInTheDocument()
  })

  it('disambiguates duplicate profiles with (2), (3) in tab labels', () => {
    const profile = makeSavedConnection({ id: TEST_CONNECTION_ID, name: 'Prod' })
    const connA = makeActiveConnection({ id: 'sess-a', profile: profile })
    const connB = makeActiveConnection({ id: 'sess-b', profile: profile })
    const connC = makeActiveConnection({ id: 'sess-c', profile: profile })

    useConnectionStore.setState({
      activeConnections: { 'sess-a': connA, 'sess-b': connB, 'sess-c': connC },
      activeConnectionOrder: ['sess-a', 'sess-b', 'sess-c'],
      activeTabId: 'sess-a',
    })

    render(<ConnectionTabBar />)

    expect(screen.getByText(/^Prod$/)).toBeInTheDocument()
    expect(screen.getByText('Prod (2)')).toBeInTheDocument()
    expect(screen.getByText('Prod (3)')).toBeInTheDocument()
  })

  it('clicking a tab switches to it, and over the connections page it asks before leaving edits', async () => {
    const user = userEvent.setup()
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    const profile2 = makeSavedConnection({ id: 'conn-2', name: 'Staging DB' })
    const secondConnection = makeActiveConnection({ id: 'sess-2', profile: profile2 })

    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection, 'sess-2': secondConnection },
      activeConnectionOrder: ['sess-1', 'sess-2'],
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)

    await user.click(screen.getByText('Staging DB'))
    expect(useConnectionStore.getState().activeTabId).toBe('sess-2')

    await user.click(screen.getByLabelText('Show connections'))
    expect(useConnectionsPageStore.getState().isOpen).toBe(true)
    act(() => useConnectionsPageStore.getState().setUnsavedEdits(true))
    await user.click(screen.getByText('Test DB'))
    expect(useConnectionStore.getState().activeTabId).toBe('sess-2')

    act(() => useConnectionsPageStore.getState().confirmLeave())
    expect(useConnectionStore.getState().activeTabId).toBe('sess-1')
    expect(useConnectionsPageStore.getState().isOpen).toBe(false)
  })

  it('clicking close button calls closeConnection(id)', async () => {
    const user = userEvent.setup()
    const firstConnection = makeActiveConnection({ id: 'sess-1' })

    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection },
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)

    const closeBtn = screen.getByLabelText('Close Test DB')
    await user.click(closeBtn)

    await waitFor(() => {
      expect(useConnectionStore.getState().activeConnections['sess-1']).toBeUndefined()
    })
  })

  it('middle-click on a connection tab opens close confirmation', async () => {
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection },
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)

    await act(async () => {
      dispatchAuxClick(screen.getByTestId('connection-session-tab-sess-1'))
    })

    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Close connection\?/ })).toBeInTheDocument()
  })

  it('middle-click confirm dialog Cancel does not call closeConnection', async () => {
    const user = userEvent.setup()
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    const closeSpy = vi
      .spyOn(useConnectionStore.getState(), 'closeConnection')
      .mockResolvedValue(true)

    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection },
      activeTabId: 'sess-1',
    })

    try {
      render(<ConnectionTabBar />)
      await act(async () => {
        dispatchAuxClick(screen.getByTestId('connection-session-tab-sess-1'))
      })
      await user.click(screen.getByTestId('confirm-cancel-button'))
      expect(closeSpy).not.toHaveBeenCalled()
      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    } finally {
      closeSpy.mockRestore()
    }
  })

  it('middle-click confirm dialog Close connection calls closeConnection(id)', async () => {
    const user = userEvent.setup()
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    const closeSpy = vi
      .spyOn(useConnectionStore.getState(), 'closeConnection')
      .mockResolvedValue(true)

    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection },
      activeTabId: 'sess-1',
    })

    try {
      render(<ConnectionTabBar />)
      await act(async () => {
        dispatchAuxClick(screen.getByTestId('connection-session-tab-sess-1'))
      })
      await user.click(screen.getByTestId('confirm-confirm-button'))
      expect(closeSpy).toHaveBeenCalledWith('sess-1')
    } finally {
      closeSpy.mockRestore()
    }
  })

  it('renders a 3x16 colour marker on every tab whose profile or group has a colour', () => {
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    const profile2 = makeSavedConnection({ id: 'conn-2', name: 'Staging DB', color: '#ef4444' })
    const secondConnection = makeActiveConnection({ id: 'sess-2', profile: profile2 })
    const profile3 = makeSavedConnection({ id: 'conn-3', name: 'Plain DB', color: null })
    const conn3 = makeActiveConnection({ id: 'sess-3', profile: profile3 })
    const profile4 = makeSavedConnection({ id: 'conn-4', name: 'Team DB', groupId: 'grp-team' })
    const conn4 = makeActiveConnection({ id: 'sess-4', profile: profile4 })

    useConnectionStore.setState({
      savedConnections: [{ ...profile4, color: null }],
      connectionGroups: [
        {
          id: 'grp-team',
          name: 'Team',
          parentId: null,
          sortOrder: 0,
          createdAt: '',
          color: '#22c55e',
        },
      ],
      activeConnections: {
        'sess-1': firstConnection,
        'sess-2': secondConnection,
        'sess-3': conn3,
        'sess-4': conn4,
      },
      activeConnectionOrder: ['sess-1', 'sess-2', 'sess-3', 'sess-4'],
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)
    expect(screen.getByTestId('connection-color-marker-sess-1')).toHaveStyle({
      backgroundColor: '#3b82f6',
    })
    expect(screen.getByTestId('connection-color-marker-sess-2')).toHaveStyle({
      backgroundColor: '#ef4444',
    })
    expect(screen.queryByTestId('connection-color-marker-sess-3')).not.toBeInTheDocument()
    expect(screen.getByTestId('connection-color-marker-sess-4')).toHaveStyle({
      backgroundColor: '#22c55e',
    })
    expect(screen.getByTestId('connection-session-tab-sess-4')).toHaveAttribute(
      'title',
      expect.stringContaining('· Team group')
    )
  })

  it("paints the workspace edge in the active connection's colour", () => {
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    const profile2 = makeSavedConnection({ id: 'conn-2', name: 'Plain DB', color: null })
    const secondConnection = makeActiveConnection({ id: 'sess-2', profile: profile2 })

    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection, 'sess-2': secondConnection },
      activeConnectionOrder: ['sess-1', 'sess-2'],
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)
    const strip = screen.getByTestId('connection-tab-bar')
    expect(strip).toHaveAttribute('data-connection-edge')
    expect(screen.getByTestId('connection-tab-bar-edge')).toHaveStyle({
      backgroundColor: '#3b82f6',
    })

    act(() => {
      useConnectionStore.setState({ activeTabId: 'sess-2' })
    })
    expect(strip).not.toHaveAttribute('data-connection-edge')
    expect(screen.getByTestId('connection-tab-bar-edge').style.backgroundColor).toBe('')
  })

  it('falls back to the stroke edge when no connection is open', () => {
    render(<ConnectionTabBar />)
    expect(screen.getByTestId('connection-tab-bar')).not.toHaveAttribute('data-connection-edge')
    expect(screen.getByTestId('connection-tab-bar-edge').style.backgroundColor).toBe('')
  })

  it('opens the command palette from the search box, like the palette shortcut', async () => {
    const user = userEvent.setup()
    act(() => {
      useCommandPaletteStore.setState({ isOpen: false, openInstance: 0, scopeToTable: false })
    })
    render(<ConnectionTabBar />)

    const search = screen.getByTestId('connection-strip-search')
    expect(search).toHaveTextContent('Search tables, views, routines')
    expect(search).toHaveTextContent('F2')

    await user.click(search)
    expect(useCommandPaletteStore.getState().isOpen).toBe(true)
    expect(useCommandPaletteStore.getState().openInstance).toBe(1)
    expect(useCommandPaletteStore.getState().scopeToTable).toBe(false)
    act(() => {
      useCommandPaletteStore.getState().close()
    })
  })

  it('renders a read-only padlock icon for read-only connections', () => {
    const profile = makeSavedConnection({ readOnly: true })
    const conn = makeActiveConnection({ id: 'sess-1', profile: profile })

    useConnectionStore.setState({
      activeConnections: { 'sess-1': conn },
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)
    expect(screen.getByLabelText('Read-only connection')).toBeInTheDocument()
  })

  it('does not render a read-only padlock icon for writable connections', () => {
    const profile = makeSavedConnection({ readOnly: false })
    const conn = makeActiveConnection({ id: 'sess-1', profile: profile })

    useConnectionStore.setState({
      activeConnections: { 'sess-1': conn },
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)
    expect(screen.queryByLabelText('Read-only connection')).not.toBeInTheDocument()
  })

  it('right-click (auxclick button 2) on a tab does NOT open close confirmation', async () => {
    const firstConnection = makeActiveConnection({ id: 'sess-1' })
    useConnectionStore.setState({
      activeConnections: { 'sess-1': firstConnection },
      activeTabId: 'sess-1',
    })

    render(<ConnectionTabBar />)

    const tab = screen.getByTestId('connection-session-tab-sess-1')
    await act(async () => {
      dispatchSecondaryButtonAuxClick(tab)
    })

    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
  })

  it('clicking theme toggle switches from light to dark', async () => {
    const user = userEvent.setup()
    render(<ConnectionTabBar />)

    const toggleButton = screen.getByTestId('theme-toggle')
    await user.click(toggleButton)

    expect(useThemeStore.getState().resolvedTheme).toBe('dark')
    expect(currentTheme()).toBe('dark')
  })

  it('clicking theme toggle switches from dark to light', async () => {
    useThemeStore.setState({ theme: 'dark', resolvedTheme: 'dark' })

    const user = userEvent.setup()
    render(<ConnectionTabBar />)

    const toggleButton = screen.getByTestId('theme-toggle')
    await user.click(toggleButton)

    expect(useThemeStore.getState().resolvedTheme).toBe('light')
  })
})
