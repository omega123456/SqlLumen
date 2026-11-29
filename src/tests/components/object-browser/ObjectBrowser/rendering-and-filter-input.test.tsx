import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import { requireDefined } from '../../../helpers/assertion-utils'
import { makeActiveConnection } from '../../../helpers/connection-test-utils'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import { ECOMMERCE_DB, FILTERED_TABLE_NODE_IDS, LEAF_TABLE_NODES } from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  ANALYTICS_DB,
  setupConnectedState,
  setConnectionState,
  setSchemaState,
  setupDatabaseNodes,
  setUpObjectBrowserTest,
} from './test-helpers'

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
  it('renders the object browser with its header, filter input, scroller and database nodes', () => {
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByTestId('object-browser')).toBeInTheDocument()
    expect(screen.getByTestId('object-browser-scroll')).toBeInTheDocument()
    expect(screen.getByTestId('connection-header')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Filter objects')).toBeInTheDocument()
    expect(screen.getByText(ECOMMERCE_DB)).toBeInTheDocument()
    expect(screen.getByText(ANALYTICS_DB)).toBeInTheDocument()
  })

  it('shows empty state when no databases loaded', () => {
    setupConnectedState()
    // Set empty nodes to prevent loadDatabases from overwriting
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: connectionStateWith(),
      },
    })
    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    expect(screen.getByText('No databases loaded')).toBeInTheDocument()
  })

  it('filter input changes filterText in store', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    const input = screen.getByTestId('filter-input')
    await user.type(input, 'ecommerce')

    expect(useSchemaStore.getState().connectionStates[CONN_ID].filterText).toBe('ecommerce')
  })

  it('starts filtering when typing from the tree without focusing the filter input first', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)

    setSchemaState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          expandedNodes: new Set([databaseId]),
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    const tablesNode = requireDefined(
      screen.getByText('Tables').closest('[role="treeitem"]'),
      'Tables treeitem'
    )

    await user.click(tablesNode)
    await user.keyboard('user')

    expect(screen.getByTestId('filter-input')).toHaveValue('user')
    expect(useSchemaStore.getState().connectionStates[CONN_ID].filterText).toBe('user')
  })

  it('calls loadDatabases on mount when connected', () => {
    const loadDatabases = vi.fn().mockResolvedValue(undefined)
    useSchemaStore.setState({ loadDatabases })
    setupConnectedState()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    expect(loadDatabases).toHaveBeenCalledWith(CONN_ID)
  })

  // ---------------------------------------------------------------------------
  // Bug regression: filter text should clear on scope change
  // ---------------------------------------------------------------------------

  it('clears filter text when clicking a different database node (scope change)', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)

    // Set initial state: ecommerce_db selected with filterText 'users'
    act(() => {
      useSchemaStore.setState({
        connectionStates: {
          [CONN_ID]: {
            ...useSchemaStore.getState().connectionStates[CONN_ID],
            selectedNodeId: databaseId,
            filterText: 'users',
            expandedNodes: new Set([databaseId]),
          },
        },
      })
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    // Verify filter input shows 'users'
    expect(screen.getByTestId('filter-input')).toHaveValue('users')

    // Click analytics_db to change scope
    await user.click(screen.getByText(ANALYTICS_DB))

    // After clicking a different database, the filter should be cleared
    await waitFor(() => {
      expect(useSchemaStore.getState().connectionStates[CONN_ID].filterText).toBe('')
    })
    expect(screen.getByTestId('filter-input')).toHaveValue('')
  })

  // ---------------------------------------------------------------------------
  // Bug regression: filter input should have a clear (×) button
  // ---------------------------------------------------------------------------

  it('shows a clear button when filter has text, and clears filter on click', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    // No clear button when filter is empty
    expect(screen.queryByTestId('filter-clear-button')).not.toBeInTheDocument()

    // Type into the filter input
    const input = screen.getByTestId('filter-input')
    await user.type(input, 'users')

    // Clear button should now be visible
    expect(screen.getByTestId('filter-clear-button')).toBeInTheDocument()

    // Click the clear button
    await user.click(screen.getByTestId('filter-clear-button'))

    // Filter should be cleared
    expect(screen.getByTestId('filter-input')).toHaveValue('')
    expect(useSchemaStore.getState().connectionStates[CONN_ID].filterText).toBe('')
  })

  it('preserves each connection per-tab search state when switching connection tabs', async () => {
    const CONN_A = 'conn-A'
    const CONN_B = 'conn-B'

    const { dbId, tablesId } = FILTERED_TABLE_NODE_IDS
    const nodes = structuredClone(LEAF_TABLE_NODES)

    setConnectionState({
      activeConnections: {
        [CONN_A]: makeActiveConnection({ id: CONN_A }),
        [CONN_B]: makeActiveConnection({ id: CONN_B }),
      },
      activeTabId: CONN_A,
    })

    // Connection A: no selection (scope = whole tree), keyword "users".
    // Connection B: Tables category selected (scope = tablesId), keyword "orders".
    setSchemaState({
      connectionStates: {
        [CONN_A]: connectionStateWith({
          nodes: nodes,
          expandedNodes: new Set([dbId, tablesId]),
          filterText: 'users',
        }),
        [CONN_B]: connectionStateWith({
          nodes: nodes,
          expandedNodes: new Set([dbId, tablesId]),
          selectedNodeId: tablesId,
          filterText: 'orders',
        }),
      },
    })

    const { rerender } = render(
      <ObjectBrowser connectionId={CONN_A} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByTestId('filter-input')).toHaveValue('users')

    // Switch to connection B (same component instance, new connectionId prop).
    setConnectionState({ activeTabId: CONN_B })
    rerender(
      <ObjectBrowser connectionId={CONN_B} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('filter-input')).toHaveValue('orders')
    })
    // B's keyword must NOT be wiped by the scope-change effect on tab switch.
    expect(useSchemaStore.getState().connectionStates[CONN_B].filterText).toBe('orders')

    // Switch back to connection A; its original keyword must be intact.
    setConnectionState({ activeTabId: CONN_A })
    rerender(
      <ObjectBrowser connectionId={CONN_A} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await waitFor(() => {
      expect(screen.getByTestId('filter-input')).toHaveValue('users')
    })
    expect(useSchemaStore.getState().connectionStates[CONN_A].filterText).toBe('users')
  })
})
