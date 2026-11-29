import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Sidebar } from '../../../components/layout/Sidebar'
import { useConnectionStore } from '../../../stores/connection-store'
import { useSchemaStore } from '../../../stores/schema-store'
import { makeActiveConnection, resetConnectionStore } from '../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

beforeEach(() => {
  resetConnectionStore()
  // Mock loadDatabases to prevent real IPC calls in tests
  useSchemaStore.setState({
    connectionStates: {},
    revealRequest: null,
    loadDatabases: vi.fn().mockResolvedValue(undefined),
  })
})

describe('Sidebar', () => {
  it('renders nothing without an active connection', () => {
    const { container } = render(<Sidebar />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders ObjectBrowser when connected', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<Sidebar />)
    expect(screen.getByTestId('object-browser')).toBeInTheDocument()
    expect(screen.getByTestId('sidebar-inner')).toBeInTheDocument()
  })

  it('shows ObjectBrowser when connection is disconnected (preserves context)', () => {
    useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'disconnected' }),
      },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<Sidebar />)
    expect(screen.getByTestId('object-browser')).toBeInTheDocument()
  })

  it('switches from favourites back to the tree when a reveal is requested', async () => {
    const user = userEvent.setup()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<Sidebar />)
    await user.click(screen.getByTestId('favourites-toggle'))
    expect(await screen.findByTestId('favourites-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('filter-input')).not.toBeInTheDocument()

    act(() => {
      useSchemaStore.getState().requestReveal(TEST_CONNECTION_ID, 'table:x:y')
    })

    expect(await screen.findByTestId('filter-input')).toBeInTheDocument()

    // Favourites can still be reopened after a reveal
    await user.click(screen.getByTestId('favourites-toggle'))
    expect(await screen.findByTestId('favourites-empty')).toBeInTheDocument()
  })

  it('keeps favourites open when a reveal is requested for another connection', async () => {
    const user = userEvent.setup()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<Sidebar />)
    await user.click(screen.getByTestId('favourites-toggle'))
    expect(await screen.findByTestId('favourites-empty')).toBeInTheDocument()

    act(() => {
      useSchemaStore.getState().requestReveal('conn-2', 'table:x:y')
    })

    expect(screen.getByTestId('favourites-empty')).toBeInTheDocument()
  })
})
