import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConnectionHeader } from '../../../components/object-browser/ConnectionHeader'
import { useConnectionStore } from '../../../stores/connection-store'
import { useSchemaStore } from '../../../stores/schema-store'
import {
  makeActiveConnection as makeBaseActiveConnection,
  makeSavedConnection as makeBaseSavedConnection,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import type { ActiveConnection, SavedConnection } from '../../../types/connection'

function makeSavedConnection(overrides: Partial<SavedConnection> = {}): SavedConnection {
  return makeBaseSavedConnection({ name: 'Production DB', ...overrides })
}

function makeActiveConnection(overrides: Partial<ActiveConnection> = {}): ActiveConnection {
  return makeBaseActiveConnection({ profile: makeSavedConnection(), ...overrides })
}

beforeEach(() => {
  resetConnectionStore()
  useSchemaStore.setState({
    connectionStates: {},
  })
})

describe('ConnectionHeader', () => {
  it('renders data-testid="connection-header"', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    expect(screen.getByTestId('connection-header')).toBeInTheDocument()
  })

  it('renders connection name from store', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    expect(screen.getByText('Production DB')).toBeInTheDocument()
  })

  it('renders server version', () => {
    useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: makeActiveConnection({ serverVersion: '8.0.35' }),
      },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    expect(screen.getByText('8.0.35')).toBeInTheDocument()
  })

  it('renders fallback when server version is empty', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection({ serverVersion: '' }) },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    expect(screen.getByText('MySQL server')).toBeInTheDocument()
  })

  it('renders nothing when connection not found', () => {
    const { container } = render(
      <ConnectionHeader
        connectionId="nonexistent"
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    expect(container.innerHTML).toBe('')
  })

  it('refresh button calls refreshAll', async () => {
    const user = userEvent.setup()
    const refreshAll = vi.fn().mockResolvedValue(undefined)
    useSchemaStore.setState({ refreshAll })
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    const refreshBtn = screen.getByRole('button', { name: /refresh/i })
    await user.click(refreshBtn)
    expect(refreshAll).toHaveBeenCalledWith(TEST_CONNECTION_ID)
  })

  it('shows status indicator dot', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'connected' }) },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    const indicator = screen.getByTestId('connection-status-indicator')
    expect(indicator).toBeInTheDocument()
    expect(indicator).toHaveAttribute('title', 'Connected')
  })

  it('status indicator shows reconnecting state', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'reconnecting' }) },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    const indicator = screen.getByTestId('connection-status-indicator')
    expect(indicator).toHaveAttribute('title', 'Reconnecting')
  })

  it('status indicator shows disconnected state', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'disconnected' }) },
    })

    render(
      <ConnectionHeader
        connectionId={TEST_CONNECTION_ID}
        favouritesOpen={false}
        onToggleFavourites={() => {}}
      />
    )
    const indicator = screen.getByTestId('connection-status-indicator')
    expect(indicator).toHaveAttribute('title', 'Disconnected')
  })

  describe('active database line', () => {
    function renderHeader() {
      render(
        <ConnectionHeader
          connectionId={TEST_CONNECTION_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
    }

    it('shows the session database', async () => {
      useConnectionStore.setState({
        activeConnections: {
          [TEST_CONNECTION_ID]: makeActiveConnection({
            sessionDatabase: 'ecommerce_db',
            profile: makeSavedConnection({ defaultDatabase: 'analytics_db' }),
          }),
        },
      })

      renderHeader()

      const line = await screen.findByTestId('connection-active-database')
      expect(line).toHaveTextContent('Active database: ecommerce_db')
      expect(line).toHaveAttribute('title', 'Active database: ecommerce_db')
    })

    it('falls back to the profile default database', async () => {
      useConnectionStore.setState({
        activeConnections: {
          [TEST_CONNECTION_ID]: makeActiveConnection({
            profile: makeSavedConnection({ defaultDatabase: 'analytics_db' }),
          }),
        },
      })

      renderHeader()

      expect(await screen.findByTestId('connection-active-database')).toHaveTextContent(
        'analytics_db'
      )
    })

    it('says no database is selected when there is none', async () => {
      useConnectionStore.setState({
        activeConnections: {
          [TEST_CONNECTION_ID]: makeActiveConnection({ sessionDatabase: null }),
        },
      })

      renderHeader()

      const line = await screen.findByTestId('connection-active-database')
      expect(line).toHaveTextContent('No database selected')
      expect(line).toHaveAttribute('title', 'No active database')
    })
  })
})
