import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPalette } from '../../../../components/command-palette/CommandPalette'
import {
  _clearAllCaches,
  getCache,
  loadCache,
} from '../../../../components/query-editor/schema-metadata-cache'
import { useCommandPaletteStore } from '../../../../stores/command-palette-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useQueryStore } from '../../../../stores/query-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { makeTabState } from '../../../helpers/query-test-utils'
import { seedActiveWorkspaceTab } from '../../../helpers/workspace-test-utils'
import { queryTab } from '../../../helpers/workspace-tab-fixtures'
import { ipc } from '../../../ipc-mock'
import { ORDERS_SNAPSHOT } from './CommandPalette.fixtures'
import {
  advanceSearchDebounce,
  makePaletteConnection,
  ordersTableTab,
  resetCommandPaletteTestState,
  seedOrdersConnection,
} from './test-helpers'

describe('CommandPalette opening and scoping', () => {
  beforeEach(() => {
    resetCommandPaletteTestState()
  })

  it('renders a no-connection empty state when opened without an active connection', async () => {
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    expect(await screen.findByTestId('command-palette-empty-state')).toHaveTextContent(
      'No active connection'
    )
    expect(ipc.calls('fetch_schema_metadata_full')).toEqual([])
  })

  it('reloads a schema cache that failed to load (e.g. while offline) when opened', async () => {
    const user = userEvent.setup()
    _clearAllCaches()
    ipc.override('fetch_schema_metadata_full', () => {
      throw new Error('connection lost')
    })
    await loadCache('session-1')
    expect(getCache('session-1').status).toBe('error')

    ipc.override('fetch_schema_metadata_full', () => ({ ...ORDERS_SNAPSHOT, columns: {} }))
    useConnectionStore.setState({
      activeConnections: { 'session-1': makePaletteConnection() },
      activeConnectionOrder: ['session-1'],
      activeTabId: 'session-1',
    })
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    expect(screen.getByTestId('command-palette-loading-state')).toBeInTheDocument()
    await user.type(await screen.findByTestId('command-palette-input'), 'orders')

    expect(await screen.findByRole('option', { name: /orders/ })).toBeInTheDocument()
    expect(ipc.calls('fetch_schema_metadata_full')).toEqual([
      { connectionId: 'session-1' },
      { connectionId: 'session-1' },
    ])
  })

  it('starts scoped to the active standalone table', async () => {
    seedOrdersConnection()
    seedActiveWorkspaceTab(ordersTableTab())
    useCommandPaletteStore.setState({ isOpen: true, scopeToTable: true })

    render(<CommandPalette />)

    expect(await screen.findByTestId('command-palette-pill-database')).toHaveTextContent(
      'analytics'
    )
    expect(screen.getByTestId('command-palette-pill-table')).toHaveTextContent('orders')
    expect(screen.getByRole('option', { name: /shipping_amount/ })).toHaveTextContent(
      'DECIMAL(12,2)'
    )
  })

  it('starts unscoped on a table view when not opened in table scope', async () => {
    seedOrdersConnection()
    seedActiveWorkspaceTab(ordersTableTab())
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    expect(await screen.findByTestId('command-palette-input')).toBeInTheDocument()
    expect(screen.queryByTestId('command-palette-pill-database')).not.toBeInTheDocument()
    expect(screen.queryByTestId('command-palette-pill-table')).not.toBeInTheDocument()
  })

  it('starts scoped to the visible bottom-panel table', async () => {
    seedOrdersConnection()
    useWorkspaceStore.setState({
      tabsByConnection: {
        'session-1': [
          queryTab('query-tab', 'Query', { connectionId: 'session-1' }),
          ordersTableTab({ parentQueryTabId: 'query-tab' }),
        ],
      },
      activeTabByConnection: { 'session-1': 'query-tab' },
    })
    useQueryStore.setState({
      tabs: {
        'query-tab': makeTabState({
          connectionId: 'session-1',
          activeBottomPanelItem: { type: 'table-data', tabId: 'orders-tab' },
        }),
      },
    })
    useCommandPaletteStore.setState({ isOpen: true, scopeToTable: true })

    render(<CommandPalette />)

    expect(await screen.findByTestId('command-palette-pill-database')).toHaveTextContent(
      'analytics'
    )
    expect(screen.getByTestId('command-palette-pill-table')).toHaveTextContent('orders')
  })

  it('does not scope a hidden table result when Tab is pressed in the slash dropdown', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    seedOrdersConnection()
    useCommandPaletteStore.setState({ isOpen: true })
    render(<CommandPalette />)

    const input = await screen.findByTestId('command-palette-input')
    await user.type(input, 'orders')
    await advanceSearchDebounce()
    expect(screen.getByRole('option', { name: /orders/i })).toHaveAttribute('data-active', 'true')

    await user.clear(input)
    await user.type(input, '/analytics')
    expect(screen.getByTestId('command-palette-slash-dropdown')).toBeInTheDocument()
    await user.keyboard('{Tab}')

    expect(screen.queryByTestId('command-palette-pill-table')).not.toBeInTheDocument()
  })

  it('closes on Escape and restores focus to the previously active element', async () => {
    const user = userEvent.setup()

    function Harness() {
      return (
        <div>
          <button type="button">Before</button>
          <CommandPalette />
        </div>
      )
    }

    render(<Harness />)
    const button = screen.getByRole('button', { name: 'Before' })
    button.focus()

    act(() => {
      useCommandPaletteStore.getState().open()
    })

    const input = await screen.findByTestId('command-palette-input')
    await waitFor(() => {
      expect(input).toHaveFocus()
    })

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(useCommandPaletteStore.getState().isOpen).toBe(false)
    })
    expect(button).toHaveFocus()
  })
})
