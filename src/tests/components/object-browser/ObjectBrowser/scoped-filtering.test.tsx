import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import { requireDefined } from '../../../helpers/assertion-utils'
import { ECOMMERCE_DB } from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  ANALYTICS_DB,
  setupConnectedState,
  setSchemaState,
  setupDatabaseNodes,
  setupFilteredTableNodes,
  setUpObjectBrowserTest,
} from './test-helpers'

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
  it('filtered tree shows matching nodes and their ancestors', () => {
    setupConnectedState()
    setupDatabaseNodes()

    // Set filter to "users" — should show ecommerce_db > Tables > users
    act(() => {
      useSchemaStore.getState().setFilter('users', CONN_ID)
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    // "users" table matches
    expect(screen.getByText('users')).toBeInTheDocument()
    // Parent nodes should be visible as ancestors
    expect(screen.getByText(ECOMMERCE_DB)).toBeInTheDocument()
    expect(screen.getByText('Tables')).toBeInTheDocument()
    // analytics_db should be hidden (no matching descendants)
    expect(screen.queryByText(ANALYTICS_DB)).not.toBeInTheDocument()
  })

  it('with a database selected, filter is scoped to that database and other DBs stay visible', () => {
    setupConnectedState()
    setupDatabaseNodes()
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)

    act(() => {
      useSchemaStore.getState().selectNode(databaseId, CONN_ID)
      useSchemaStore.getState().setFilter('users', CONN_ID)
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByText('users')).toBeInTheDocument()
    expect(screen.getByText(ECOMMERCE_DB)).toBeInTheDocument()
    expect(screen.getByText('Tables')).toBeInTheDocument()
    expect(screen.getByText(ANALYTICS_DB)).toBeInTheDocument()
  })

  it('when the first root is filtered out, the first visible remaining row stays tabbable', () => {
    setupConnectedState()
    setupDatabaseNodes()

    act(() => {
      useSchemaStore.getState().setFilter('commerce', CONN_ID)
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    const treeItems = screen.getAllByRole('treeitem')
    expect(treeItems[0]).toHaveTextContent(ECOMMERCE_DB)
    expect(treeItems[0]).toHaveAttribute('tabindex', '0')
    expect(screen.queryByText(ANALYTICS_DB)).not.toBeInTheDocument()
  })

  it('with Tables selected, filter only affects table list; sibling Views stays visible', () => {
    setupConnectedState()
    setupDatabaseNodes()
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
    const tablesCategoryId = makeNodeId('category', ECOMMERCE_DB, 'table')

    act(() => {
      useSchemaStore.setState({
        connectionStates: {
          [CONN_ID]: {
            ...useSchemaStore.getState().connectionStates[CONN_ID],
            expandedNodes: new Set([databaseId]),
            selectedNodeId: tablesCategoryId,
            filterText: 'users',
          },
        },
      })
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByText(ANALYTICS_DB)).toBeInTheDocument()
    expect(screen.getByText('Views')).toBeInTheDocument()
    expect(screen.getByText('users')).toBeInTheDocument()
    expect(screen.getByText('Tables')).toBeInTheDocument()
  })

  it('with Tables selected, keeps Tables row visible when no table name matches', () => {
    setupConnectedState()
    setupDatabaseNodes()
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
    const tablesCategoryId = makeNodeId('category', ECOMMERCE_DB, 'table')

    act(() => {
      useSchemaStore.setState({
        connectionStates: {
          [CONN_ID]: {
            ...useSchemaStore.getState().connectionStates[CONN_ID],
            expandedNodes: new Set([databaseId]),
            selectedNodeId: tablesCategoryId,
            filterText: 'no_such_table_xyz',
          },
        },
      })
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByText('Tables')).toBeInTheDocument()
    expect(screen.queryByText('users')).not.toBeInTheDocument()
    expect(screen.getByText('Views')).toBeInTheDocument()
  })

  it('clicking a filtered table keeps sibling tables filtered out', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupFilteredTableNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByText('users')).toBeInTheDocument()
    expect(screen.queryByText('orders')).not.toBeInTheDocument()

    await user.click(screen.getByText('users'))

    expect(screen.getByTestId('filter-input')).toHaveValue('user')
    expect(screen.queryByText('orders')).not.toBeInTheDocument()
  })

  it('expanded columns stay visible even when the filter only matches the table name', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupFilteredTableNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    const usersRow = requireDefined(
      screen.getByText('users').closest<HTMLElement>('[role="treeitem"]'),
      'users treeitem'
    )

    await user.click(within(usersRow).getByTestId('tree-node-chevron'))

    expect(screen.getByText('id')).toBeInTheDocument()
    expect(screen.queryByText('orders')).not.toBeInTheDocument()
    expect(screen.getByTestId('filter-input')).toHaveValue('user')
  })

  it('with Tables selected, filtering by a column name does not surface tables or columns', () => {
    setupConnectedState()
    const { tablesId } = setupFilteredTableNodes()

    setSchemaState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          selectedNodeId: tablesId,
          filterText: 'id',
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByText('Tables')).toBeInTheDocument()
    expect(screen.queryByText('users')).not.toBeInTheDocument()
    expect(screen.queryByText('orders')).not.toBeInTheDocument()
    expect(screen.queryByText('id')).not.toBeInTheDocument()
  })

  it('with a filtered column selected, sibling tables stay filtered out and the selected column stays focusable', () => {
    setupConnectedState()
    const { usersId, userIdColumnId } = setupFilteredTableNodes()

    setSchemaState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          expandedNodes: new Set([
            makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB),
            makeNodeId('category', ECOMMERCE_DB, 'table'),
            usersId,
          ]),
          selectedNodeId: userIdColumnId,
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.getByText('users')).toBeInTheDocument()
    expect(screen.queryByText('orders')).not.toBeInTheDocument()

    const selectedColumnRow = screen.getByText('id').closest('[role="treeitem"]')
    expect(selectedColumnRow).not.toBeNull()
    expect(selectedColumnRow).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('treeitem')[0]).toHaveAttribute('tabindex', '-1')
  })

  it('backspace from the tree updates the filter without focusing the input first', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupFilteredTableNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    const tablesNode = requireDefined(
      screen.getByText('Tables').closest('[role="treeitem"]'),
      'Tables treeitem'
    )

    await user.click(tablesNode)
    await user.keyboard('{Backspace}')

    expect(screen.getByTestId('filter-input')).toHaveValue('use')
    expect(useSchemaStore.getState().connectionStates[CONN_ID].filterText).toBe('use')
  })
})
