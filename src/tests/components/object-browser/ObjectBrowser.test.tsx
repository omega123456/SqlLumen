import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../components/object-browser/ObjectBrowser'
import { useConnectionStore } from '../../../stores/connection-store'
import { useSchemaStore, makeNodeId } from '../../../stores/schema-store'
import { useSettingsStore, SETTINGS_DEFAULTS } from '../../../stores/settings-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import type { SavedConnection } from '../../../types/connection'
import type { TreeNode as TreeNodeType } from '../../../types/schema'
import { tableTab } from '../../helpers/workspace-tab-fixtures'
import * as objectActivation from '../../../lib/object-activation'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import { domRect, requireElement } from '../../helpers/dom-test-utils'
import { connectionStateWith } from '../../helpers/schema-tree-fixtures'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { silenceConsole } from '../../helpers/console-test-utils'

const CONN_ID = TEST_CONNECTION_ID
const ECOMMERCE_DB = 'ecommerce_db'
const ANALYTICS_DB = 'analytics_db'

function setupConnectedState(overrides: Partial<SavedConnection> = {}) {
  act(() => {
    useConnectionStore.setState({
      activeConnections: {
        [CONN_ID]: makeActiveConnection({ profile: makeSavedConnection(overrides) }),
      },
      activeTabId: CONN_ID,
    })
  })
}

function setConnectionState(update: Partial<ReturnType<typeof useConnectionStore.getState>>) {
  act(() => {
    useConnectionStore.setState(update)
  })
}

function setSchemaState(update: Partial<ReturnType<typeof useSchemaStore.getState>>) {
  act(() => {
    useSchemaStore.setState(update)
  })
}

function setWorkspaceState(update: Partial<ReturnType<typeof useWorkspaceStore.getState>>) {
  act(() => {
    useWorkspaceStore.setState(update)
  })
}

function setBottomPanelSetting(enabled: boolean) {
  act(() => {
    useSettingsStore.setState((state) => ({
      ...state,
      settings: {
        ...SETTINGS_DEFAULTS,
        ...state.settings,
        'results.tableTabsInBottomPanel': enabled ? 'true' : 'false',
      },
      pendingChanges: {},
    }))
  })
}

function setupDatabaseNodes() {
  const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const db2Id = makeNodeId('database', ANALYTICS_DB, ANALYTICS_DB)
  const tablesCategoryId = makeNodeId('category', ECOMMERCE_DB, 'table')
  const viewsCatId = makeNodeId('category', ECOMMERCE_DB, 'view')
  const tableId = makeNodeId('table', ECOMMERCE_DB, 'users')

  const nodes: Record<string, TreeNodeType> = {
    [databaseId]: {
      id: databaseId,
      label: ECOMMERCE_DB,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: true,
    },
    [db2Id]: {
      id: db2Id,
      label: ANALYTICS_DB,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: false,
    },
    [tablesCategoryId]: {
      id: tablesCategoryId,
      label: 'Tables',
      type: 'category',
      parentId: databaseId,
      hasChildren: true,
      isLoaded: true,
      metadata: { categoryType: 'table', databaseName: ECOMMERCE_DB },
    },
    [viewsCatId]: {
      id: viewsCatId,
      label: 'Views',
      type: 'category',
      parentId: databaseId,
      hasChildren: false,
      isLoaded: false,
      metadata: { categoryType: 'view', databaseName: ECOMMERCE_DB },
    },
    [tableId]: {
      id: tableId,
      label: 'users',
      type: 'table',
      parentId: tablesCategoryId,
      hasChildren: true,
      isLoaded: false,
      metadata: { databaseName: ECOMMERCE_DB },
    },
  }

  act(() => {
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: connectionStateWith({ nodes: nodes }),
      },
    })
  })
}

function setupCopyableObjectNodes(nodeType: 'procedure' | 'function' | 'trigger' | 'event') {
  const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const categoryId = makeNodeId('category', ECOMMERCE_DB, nodeType)
  const objectNameMap = {
    procedure: 'sp_recalc',
    function: 'fn_total',
    trigger: 'trg_audit',
    event: 'nightly_cleanup',
  } as const
  const labelMap = {
    procedure: 'Procedures',
    function: 'Functions',
    trigger: 'Triggers',
    event: 'Events',
  } as const
  const objectName = objectNameMap[nodeType]
  const nodeId = makeNodeId(nodeType, ECOMMERCE_DB, objectName)

  const nodes: Record<string, TreeNodeType> = {
    [databaseId]: {
      id: databaseId,
      label: ECOMMERCE_DB,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: true,
    },
    [categoryId]: {
      id: categoryId,
      label: labelMap[nodeType],
      type: 'category',
      parentId: databaseId,
      hasChildren: true,
      isLoaded: true,
      metadata: { categoryType: nodeType, databaseName: ECOMMERCE_DB },
    },
    [nodeId]: {
      id: nodeId,
      label: objectName,
      type: nodeType,
      parentId: categoryId,
      hasChildren: false,
      isLoaded: true,
      metadata: { databaseName: ECOMMERCE_DB },
    },
  }

  act(() => {
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: connectionStateWith({
          nodes: nodes,
          expandedNodes: new Set([databaseId, categoryId]),
        }),
      },
    })
  })

  return { objectName }
}

function setupFilteredTableNodes() {
  const dbId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const tablesId = makeNodeId('category', ECOMMERCE_DB, 'table')
  const usersId = makeNodeId('table', ECOMMERCE_DB, 'users')
  const ordersId = makeNodeId('table', ECOMMERCE_DB, 'orders')
  const userIdColumnId = makeNodeId('column', ECOMMERCE_DB, 'users.id')

  const nodes: Record<string, TreeNodeType> = {
    [dbId]: {
      id: dbId,
      label: ECOMMERCE_DB,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: true,
      databaseName: ECOMMERCE_DB,
      objectName: ECOMMERCE_DB,
    },
    [tablesId]: {
      id: tablesId,
      label: 'Tables',
      type: 'category',
      parentId: dbId,
      hasChildren: true,
      isLoaded: true,
      databaseName: ECOMMERCE_DB,
      metadata: { categoryType: 'table', databaseName: ECOMMERCE_DB },
    },
    [usersId]: {
      id: usersId,
      label: 'users',
      type: 'table',
      parentId: tablesId,
      hasChildren: true,
      isLoaded: true,
      databaseName: ECOMMERCE_DB,
      objectName: 'users',
      metadata: { databaseName: ECOMMERCE_DB },
    },
    [ordersId]: {
      id: ordersId,
      label: 'orders',
      type: 'table',
      parentId: tablesId,
      hasChildren: true,
      isLoaded: false,
      databaseName: ECOMMERCE_DB,
      objectName: 'orders',
      metadata: { databaseName: ECOMMERCE_DB },
    },
    [userIdColumnId]: {
      id: userIdColumnId,
      label: 'id',
      type: 'column',
      parentId: usersId,
      hasChildren: false,
      isLoaded: true,
      databaseName: ECOMMERCE_DB,
      objectName: 'id',
      metadata: { columnType: 'bigint', databaseName: ECOMMERCE_DB },
    },
  }

  act(() => {
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: connectionStateWith({
          nodes: nodes,
          expandedNodes: new Set([dbId, tablesId]),
          selectedNodeId: tablesId,
          filterText: 'user',
        }),
      },
    })
  })

  return { dbId, tablesId, usersId, ordersId, userIdColumnId }
}

/** Expand tree nodes so table "users" is visible */
function expandToTable() {
  const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const tablesCategoryId = makeNodeId('category', ECOMMERCE_DB, 'table')
  act(() => {
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          expandedNodes: new Set([databaseId, tablesCategoryId]),
        },
      },
    })
  })
}

/** Right-click a node to open context menu */
async function openContextMenu(user: ReturnType<typeof userEvent.setup>, nodeText: string) {
  const node = screen.getByText(nodeText)
  await user.pointer({ target: node, keys: '[MouseRight]' })
  await screen.findByTestId('object-browser-context-menu')
}

beforeEach(() => {
  vi.clearAllMocks()
  act(() => {
    resetWorkspaceStore({ visibleConnectionSessionId: CONN_ID })
    resetConnectionStore()
    useSchemaStore.setState({
      connectionStates: {},
      revealRequest: null,
      loadDatabases: vi.fn().mockResolvedValue(undefined),
      refreshDatabase: vi.fn().mockResolvedValue(undefined),
      refreshAll: vi.fn().mockResolvedValue(undefined),
    })
    resetSettingsStore()
  })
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

  it('single-clicking a table opens the table view without expanding its columns', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupFilteredTableNodes()

    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          filterText: '',
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    await user.click(screen.getByText('users'))

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'users',
        objectType: 'table',
        objectName: 'users',
        databaseName: ECOMMERCE_DB,
      }),
    ])
  })

  it('shows "Not connected" when connection is disconnected', () => {
    setConnectionState({
      activeConnections: {
        [CONN_ID]: makeActiveConnection({ status: 'disconnected' }),
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    expect(screen.getByText('Not connected')).toBeInTheDocument()
  })

  it('right-clicking a tree node shows context menu', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    const dbNode = screen.getByText(ECOMMERCE_DB)
    await user.pointer({ target: dbNode, keys: '[MouseRight]' })
    await screen.findByTestId('object-browser-context-menu')

    expect(screen.getByTestId('object-browser-context-menu')).toBeInTheDocument()
  })

  it('double-clicking a table node opens a table-data workspace tab', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    const tableNode = screen.getByText('users')
    await user.dblClick(tableNode)

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'users',
        objectType: 'table',
      }),
    ])
  })

  it('scopes a double-clicked table tab to the active query tab when the setting is enabled', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()
    setBottomPanelSetting(true)

    act(() => {
      useWorkspaceStore.getState().openQueryTab(CONN_ID, 'Query 1')
    })

    const activeQueryTabId = useWorkspaceStore.getState().activeTabByConnection[CONN_ID]
    expect(activeQueryTabId).toBeTruthy()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')
    expect(tableTabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        objectName: 'users',
        objectType: 'table',
        parentQueryTabId: activeQueryTabId,
      }),
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(activeQueryTabId)
  })

  it('auto-creates a parent query tab for a double-clicked table when the setting is enabled', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()
    setBottomPanelSetting(true)

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs).toEqual([expect.objectContaining({ type: 'query-editor' })])
    expect(tableTabs).toEqual([
      expect.objectContaining({
        parentQueryTabId: queryTabs[0].id,
        objectName: 'users',
      }),
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(queryTabs[0].id)
  })

  it('keeps table tabs standalone when the setting is disabled', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()
    setBottomPanelSetting(false)

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        objectName: 'users',
      }),
    ])
    expect(tabs[0]).not.toHaveProperty('parentQueryTabId')
    expect(state.activeTabByConnection[CONN_ID]).toBe(tabs[0].id)
  })

  it('deduplicates table opens within a query context but allows the same table in a different query tab', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()
    setBottomPanelSetting(true)

    act(() => {
      useWorkspaceStore.getState().openQueryTab(CONN_ID, 'Query 1')
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))
    await user.dblClick(screen.getByText('users'))

    let state = useWorkspaceStore.getState()
    let tabs = state.tabsByConnection[CONN_ID]
    let queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    let tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs.map((tab) => tab.label)).toEqual(['Query 1'])
    expect(tableTabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        objectName: 'users',
        parentQueryTabId: queryTabs[0].id,
      }),
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(queryTabs[0].id)

    act(() => {
      useWorkspaceStore.getState().openQueryTab(CONN_ID, 'Query 2')
    })

    const secondQueryTabId = useWorkspaceStore.getState().activeTabByConnection[CONN_ID]

    await user.dblClick(screen.getByText('users'))

    state = useWorkspaceStore.getState()
    tabs = state.tabsByConnection[CONN_ID]
    queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs.map((tab) => tab.label)).toEqual(['Query 1', 'Query 2'])
    expect(tableTabs.map((tab) => tab.parentQueryTabId)).toEqual([
      queryTabs[0].id,
      secondQueryTabId,
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(secondQueryTabId)
  })

  it('double-clicking a table row does not expand its columns', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupFilteredTableNodes()

    setSchemaState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          filterText: '',
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    await user.dblClick(screen.getByText('users'))

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'users',
        objectType: 'table',
        objectName: 'users',
        databaseName: ECOMMERCE_DB,
      }),
    ])
  })

  it('design table context menu item opens table-designer tab in alter mode', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')
    await user.click(screen.getByText('Alter table...'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-designer',
        mode: 'alter',
        objectName: 'users',
        databaseName: ECOMMERCE_DB,
        connectionId: CONN_ID,
        label: 'users',
      }),
    ])
  })

  it('copy-to-host on a database menu opens the dialog with source context and no preselection', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, ECOMMERCE_DB)
    await user.click(screen.getByText('Copy to another host...'))

    expect(await screen.findByRole('heading', { name: 'Copy to another host' })).toBeInTheDocument()
    expect(screen.getByTestId<HTMLInputElement>('copy-source-connection').value).toBe('Test DB')
    expect(screen.getByTestId<HTMLInputElement>('copy-source-database').value).toBe(ECOMMERCE_DB)
    expect(await screen.findByTestId('copy-object-tables-users')).toBeInTheDocument()
    expect(screen.getByTestId<HTMLInputElement>('copy-object-tables-users').checked).toBe(false)
  })

  it.each([
    ['table', 'users', 'copy-object-tables-users'],
    ['procedure', 'sp_recalc', 'copy-object-procedures-sp_recalc'],
    ['function', 'fn_total', 'copy-object-functions-fn_total'],
    ['trigger', 'trg_audit', 'copy-object-triggers-trg_audit'],
    ['event', 'nightly_cleanup', 'copy-object-events-nightly_cleanup'],
  ] as const)(
    'copy-to-host on a %s menu opens the dialog with the correct preselection',
    async (nodeType, nodeLabel, expectedCheckboxTestId) => {
      const user = userEvent.setup()
      setupConnectedState()
      if (nodeType === 'event') {
        ipc.override('list_copyable_objects', () => ({
          tables: [
            { name: 'users', estimatedRows: 100 },
            { name: 'orders', estimatedRows: 500 },
          ],
          procedures: ['sp_recalc'],
          functions: ['fn_total'],
          triggers: ['trg_audit'],
          events: ['nightly_cleanup'],
        }))
      }

      if (nodeType === 'table') {
        setupDatabaseNodes()
        expandToTable()
      } else {
        setupCopyableObjectNodes(nodeType)
      }

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )

      await openContextMenu(user, nodeLabel)
      await user.click(screen.getByText('Copy to another host...'))

      expect(
        await screen.findByRole('heading', { name: 'Copy to another host' })
      ).toBeInTheDocument()
      expect(await screen.findByTestId<HTMLInputElement>(expectedCheckboxTestId)).toBeChecked()
    }
  )

  it('create table context menu item on table node opens designer in create mode', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')
    await user.click(screen.getByText('Create table...'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-designer',
        mode: 'create',
        objectName: '__new_table__',
        databaseName: ECOMMERCE_DB,
        connectionId: CONN_ID,
        label: 'New table',
      }),
    ])
  })

  it('create table context menu item on database node opens designer in create mode', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, ECOMMERCE_DB)
    await user.click(screen.getByTestId('ctx-create-table'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-designer',
        mode: 'create',
        objectName: '__new_table__',
        databaseName: ECOMMERCE_DB,
        connectionId: CONN_ID,
        label: 'New table',
      }),
    ])
  })

  it('design table item disabled when connection is read-only', async () => {
    const user = userEvent.setup()
    setupConnectedState({ readOnly: true })
    setupDatabaseNodes()
    expandToTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')

    expect(screen.queryByText('Alter table...')).not.toBeInTheDocument()
  })

  it('create table item disabled when connection is read-only', async () => {
    const user = userEvent.setup()
    setupConnectedState({ readOnly: true })
    setupDatabaseNodes()
    expandToTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')

    expect(screen.queryByText('Create table...')).not.toBeInTheDocument()
  })

  it('double-clicking a view node opens a table-data tab with objectType view', async () => {
    const user = userEvent.setup()
    setupConnectedState()

    // Set up nodes with a view node visible
    const viewId = makeNodeId('view', ECOMMERCE_DB, 'user_stats')
    const viewsCategoryId = makeNodeId('category', ECOMMERCE_DB, 'view')
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)

    const nodes: Record<string, TreeNodeType> = {
      [databaseId]: {
        id: databaseId,
        label: ECOMMERCE_DB,
        type: 'database',
        parentId: null,
        hasChildren: true,
        isLoaded: true,
      },
      [viewsCategoryId]: {
        id: viewsCategoryId,
        label: 'Views',
        type: 'category',
        parentId: databaseId,
        hasChildren: true,
        isLoaded: true,
        metadata: { categoryType: 'view', databaseName: ECOMMERCE_DB },
      },
      [viewId]: {
        id: viewId,
        label: 'user_stats',
        type: 'view',
        parentId: viewsCategoryId,
        hasChildren: false,
        isLoaded: true,
        metadata: { databaseName: ECOMMERCE_DB },
      },
    }

    setSchemaState({
      connectionStates: {
        [CONN_ID]: connectionStateWith({
          nodes: nodes,
          expandedNodes: new Set([databaseId, viewsCategoryId]),
        }),
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    const viewNode = screen.getByText('user_stats')
    await user.dblClick(viewNode)

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'user_stats',
        objectType: 'view',
        objectName: 'user_stats',
      }),
    ])
  })

  it.each([
    {
      nodeType: 'view' as const,
      objectName: 'user_stats',
      expectedTabType: 'table-data' as const,
      expectedObjectType: 'view' as const,
    },
    {
      nodeType: 'procedure' as const,
      objectName: 'sp_test',
      expectedTabType: 'schema-info' as const,
      expectedObjectType: 'procedure' as const,
    },
    {
      nodeType: 'function' as const,
      objectName: 'fn_test',
      expectedTabType: 'schema-info' as const,
      expectedObjectType: 'function' as const,
    },
  ])(
    'single-clicking a $nodeType node opens the expected workspace tab',
    async ({ nodeType, objectName, expectedTabType, expectedObjectType }) => {
      const user = userEvent.setup()
      setupConnectedState()

      const nodeId = makeNodeId(nodeType, ECOMMERCE_DB, objectName)
      const categoryId = makeNodeId('category', ECOMMERCE_DB, nodeType)
      const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)

      const nodes: Record<string, TreeNodeType> = {
        [databaseId]: {
          id: databaseId,
          label: ECOMMERCE_DB,
          type: 'database',
          parentId: null,
          hasChildren: true,
          isLoaded: true,
        },
        [categoryId]: {
          id: categoryId,
          label: `${nodeType[0].toUpperCase()}${nodeType.slice(1)}s`,
          type: 'category',
          parentId: databaseId,
          hasChildren: true,
          isLoaded: true,
          metadata: { categoryType: nodeType, databaseName: ECOMMERCE_DB },
        },
        [nodeId]: {
          id: nodeId,
          label: objectName,
          type: nodeType,
          parentId: categoryId,
          hasChildren: false,
          isLoaded: true,
          metadata: { databaseName: ECOMMERCE_DB },
        },
      }

      setSchemaState({
        connectionStates: {
          [CONN_ID]: connectionStateWith({
            nodes: nodes,
            expandedNodes: new Set([databaseId, categoryId]),
          }),
        },
      })

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )

      await user.click(screen.getByText(objectName))

      const state = useWorkspaceStore.getState()
      const tabs = state.tabsByConnection[CONN_ID]
      expect(tabs).toEqual([
        expect.objectContaining({
          type: expectedTabType,
          label: objectName,
          objectType: expectedObjectType,
          objectName: objectName,
          databaseName: ECOMMERCE_DB,
        }),
      ])
    }
  )

  it('selecting a database node switches the active session database', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    const setActiveDatabase = vi.fn().mockResolvedValue(undefined)
    setConnectionState({ setActiveDatabase })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.click(screen.getByText(ANALYTICS_DB))

    await waitFor(() => {
      expect(setActiveDatabase).toHaveBeenCalledWith(CONN_ID, ANALYTICS_DB)
    })
  })

  it("selecting a table node switches the active session database to that table's database", async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToTable()
    const setActiveDatabase = vi.fn().mockResolvedValue(undefined)
    setConnectionState({ setActiveDatabase })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.click(screen.getByText('users'))

    await waitFor(() => {
      expect(setActiveDatabase).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB)
    })
  })

  // ---------------------------------------------------------------------------
  // Dialog integration tests
  // ---------------------------------------------------------------------------

  describe('dialog: Drop Database', () => {
    it('drops database, closes tabs, and refreshes tree on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      const refreshAll = vi.fn().mockResolvedValue(undefined)
      setSchemaState({ refreshAll })

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Drop database...'))
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /Drop database/ })).toBeInTheDocument()
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('drop_database')).toContainEqual({
          connectionId: CONN_ID,
          name: ECOMMERCE_DB,
        })
      })
      await waitFor(() => {
        expect(refreshAll).toHaveBeenCalledWith(CONN_ID)
      })
    })

    it('shows error on failed drop and keeps dialog open', async () => {
      ipc.override('drop_database', () => {
        throw new Error('Access denied')
      })
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Drop database...'))
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(screen.getByTestId('confirm-dialog-error')).toHaveTextContent('Access denied')
      })
      // Dialog should still be open
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    })
  })

  describe('dialog: Drop Table', () => {
    it('drops table, closes tabs, and refreshes on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToTable()
      const refreshCategory = vi.fn().mockResolvedValue(undefined)
      setSchemaState({ refreshCategory })

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, 'users')
      await user.click(screen.getByText('Drop table...'))
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /Drop table/ })).toBeInTheDocument()
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('drop_table')).toContainEqual({
          connectionId: CONN_ID,
          database: ECOMMERCE_DB,
          table: 'users',
        })
      })
      await waitFor(() => {
        expect(refreshCategory).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB, 'table')
      })
    })
  })

  describe('dialog: Truncate Table', () => {
    it('truncates table on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToTable()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, 'users')
      await user.click(screen.getByText('Truncate table...'))
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /Truncate table/ })).toBeInTheDocument()
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('truncate_table')).toContainEqual({
          connectionId: CONN_ID,
          database: ECOMMERCE_DB,
          table: 'users',
        })
      })
    })
  })

  describe('dialog: Rename Table', () => {
    it('renames table, updates tabs, and refreshes on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToTable()
      const refreshCategory = vi.fn().mockResolvedValue(undefined)
      setSchemaState({ refreshCategory })

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, 'users')
      await user.click(screen.getByText('Rename table...'))
      expect(screen.getByTestId('rename-dialog')).toBeInTheDocument()
      expect(screen.getByDisplayValue('users')).toBeInTheDocument()

      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'customers')
      await user.click(screen.getByTestId('rename-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('rename_table')).toContainEqual({
          connectionId: CONN_ID,
          database: ECOMMERCE_DB,
          oldName: 'users',
          newName: 'customers',
        })
      })
      await waitFor(() => {
        expect(refreshCategory).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB, 'table')
      })
    })

    it('shows error on failed rename and keeps dialog open', async () => {
      ipc.override('rename_table', () => {
        throw new Error('Table locked')
      })
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToTable()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, 'users')
      await user.click(screen.getByText('Rename table...'))

      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'customers')
      await user.click(screen.getByTestId('rename-confirm-button'))

      await waitFor(() => {
        expect(screen.getByTestId('rename-dialog-error')).toHaveTextContent('Table locked')
      })
      expect(screen.getByTestId('rename-dialog')).toBeInTheDocument()
    })
  })

  describe('dialog: Create Database', () => {
    it('opening and closing create database dialog does not trigger a hook-order crash', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      const consoleErrorSpy = silenceConsole()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Create database...'))

      await waitFor(() => {
        expect(screen.getByTestId('create-database-dialog')).toBeInTheDocument()
      })

      await user.click(screen.getByTestId('create-db-cancel-button'))

      await waitFor(() => {
        expect(screen.queryByTestId('create-database-dialog')).not.toBeInTheDocument()
      })

      expect(consoleErrorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('React has detected a change in the order of Hooks called')
      )
    })
  })

  describe('dialog: Alter Database', () => {
    it('opens alter database dialog via context menu', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Alter database...'))

      await waitFor(() => {
        expect(screen.getByTestId('alter-database-dialog')).toBeInTheDocument()
      })
    })
  })

  describe('dialog: Rename Database', () => {
    it('renames database, updates tabs, and refreshes on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      const refreshAll = vi.fn().mockResolvedValue(undefined)
      setSchemaState({ refreshAll })

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Rename database...'))
      expect(screen.getByTestId('rename-dialog')).toBeInTheDocument()
      expect(screen.getByTestId('rename-dialog-warning')).toBeInTheDocument()
      expect(screen.getByDisplayValue(ECOMMERCE_DB)).toBeInTheDocument()

      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'production_db')
      await user.click(screen.getByTestId('rename-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('rename_database')).toContainEqual({
          connectionId: CONN_ID,
          oldName: ECOMMERCE_DB,
          newName: 'production_db',
        })
      })
      await waitFor(() => {
        expect(refreshAll).toHaveBeenCalledWith(CONN_ID)
      })
    })
  })

  describe('closeTabsByObject: view table-data tabs', () => {
    it('closes view table-data tab when dropping a view via closeTabsByObject', () => {
      setupConnectedState()

      // Simulate an open view table-data tab
      setWorkspaceState({
        tabsByConnection: {
          [CONN_ID]: [
            tableTab('tab-view-1', {
              label: 'user_stats',
              databaseName: ECOMMERCE_DB,
              objectName: 'user_stats',
              objectType: 'view',
            }),
          ],
        },
        activeTabByConnection: {
          [CONN_ID]: 'tab-view-1',
        },
      })

      // Call closeTabsByObject with objectType 'view' — as handleDropObjectConfirm does
      useWorkspaceStore.getState().closeTabsByObject(CONN_ID, {
        databaseName: ECOMMERCE_DB,
        objectName: 'user_stats',
        objectType: 'view',
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs).toEqual([])
    })

    it('does not close a table table-data tab when dropping a view with the same name', () => {
      setupConnectedState()

      // Simulate an open TABLE tab with the same name as the view being dropped
      setWorkspaceState({
        tabsByConnection: {
          [CONN_ID]: [
            tableTab('tab-table-1', {
              label: 'shared_name',
              databaseName: ECOMMERCE_DB,
              objectName: 'shared_name',
              objectType: 'table',
            }),
          ],
        },
        activeTabByConnection: {
          [CONN_ID]: 'tab-table-1',
        },
      })

      // Dropping a VIEW named 'shared_name' should NOT close the table's tab
      useWorkspaceStore.getState().closeTabsByObject(CONN_ID, {
        databaseName: ECOMMERCE_DB,
        objectName: 'shared_name',
        objectType: 'view',
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs.map((tab) => tab.id)).toEqual(['tab-table-1'])
    })
  })

  // ---------------------------------------------------------------------------
  // Bug: F5 should refresh the selected/active database
  // ---------------------------------------------------------------------------

  it('pressing F5 on the tree calls refreshDatabase for the selected database', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
    const refreshDatabase = vi.fn().mockResolvedValue(undefined)
    setSchemaState({
      refreshDatabase: refreshDatabase,
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          selectedNodeId: databaseId,
          expandedNodes: new Set([databaseId]),
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    // Focus a tree item and press F5
    const dbNode = requireDefined(
      screen.getByText(ECOMMERCE_DB).closest('[role="treeitem"]'),
      'database treeitem'
    )
    await user.click(dbNode)
    await user.keyboard('{F5}')

    await waitFor(() => {
      expect(refreshDatabase).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB)
    })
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

  it('F5 should call refreshDatabase for selected database', async () => {
    setupConnectedState()
    setupDatabaseNodes()

    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)

    // Select a database node and set up mock before render
    const refreshMock = vi.fn().mockResolvedValue(undefined)
    const origRefresh = useSchemaStore.getState().refreshDatabase

    act(() => {
      const state = useSchemaStore.getState()
      useSchemaStore.setState({
        refreshDatabase: refreshMock,
        connectionStates: {
          ...state.connectionStates,
          [CONN_ID]: {
            ...state.connectionStates[CONN_ID],
            selectedNodeId: databaseId,
          },
        },
      })
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={vi.fn()} />
    )

    // Fire F5 keydown on the tree container
    const treeContainer = screen.getByTestId('object-browser-scroll')
    fireEvent.keyDown(treeContainer, { key: 'F5' })

    expect(refreshMock).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB)
    setSchemaState({ refreshDatabase: origRefresh })
  })

  it('preserves each connection per-tab search state when switching connection tabs', async () => {
    const CONN_A = 'conn-A'
    const CONN_B = 'conn-B'

    const dbId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
    const tablesId = makeNodeId('category', ECOMMERCE_DB, 'table')
    const usersId = makeNodeId('table', ECOMMERCE_DB, 'users')
    const ordersId = makeNodeId('table', ECOMMERCE_DB, 'orders')

    const nodes: Record<string, TreeNodeType> = {
      [dbId]: {
        id: dbId,
        label: ECOMMERCE_DB,
        type: 'database',
        parentId: null,
        hasChildren: true,
        isLoaded: true,
        databaseName: ECOMMERCE_DB,
        objectName: ECOMMERCE_DB,
      },
      [tablesId]: {
        id: tablesId,
        label: 'Tables',
        type: 'category',
        parentId: dbId,
        hasChildren: true,
        isLoaded: true,
        databaseName: ECOMMERCE_DB,
        metadata: { categoryType: 'table', databaseName: ECOMMERCE_DB },
      },
      [usersId]: {
        id: usersId,
        label: 'users',
        type: 'table',
        parentId: tablesId,
        hasChildren: false,
        isLoaded: true,
        databaseName: ECOMMERCE_DB,
        objectName: 'users',
        metadata: { databaseName: ECOMMERCE_DB },
      },
      [ordersId]: {
        id: ordersId,
        label: 'orders',
        type: 'table',
        parentId: tablesId,
        hasChildren: false,
        isLoaded: true,
        databaseName: ECOMMERCE_DB,
        objectName: 'orders',
        metadata: { databaseName: ECOMMERCE_DB },
      },
    }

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

describe('ObjectBrowser pinned database row and reveal requests', () => {
  const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const tablesCategoryId = makeNodeId('category', ECOMMERCE_DB, 'table')
  const tableId = makeNodeId('table', ECOMMERCE_DB, 'users')

  function expandEcommerce() {
    act(() => {
      useSchemaStore.setState((state) => ({
        connectionStates: {
          ...state.connectionStates,
          [CONN_ID]: {
            ...state.connectionStates[CONN_ID],
            expandedNodes: new Set([databaseId, tablesCategoryId]),
          },
        },
      }))
    })
  }

  function renderBrowser() {
    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
  }

  it('scrolls to and focuses the requested node', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView')
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    const row = screen.getByTestId(`tree-node-${tableId}`)
    await waitFor(() => expect(row).toHaveFocus())
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' })
    scrollSpy.mockRestore()
  })

  it('hides the focus ring on the revealed row until a key is pressed', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    const row = screen.getByTestId(`tree-node-${tableId}`)
    await waitFor(() => expect(row).toHaveFocus())
    expect(row).toHaveAttribute('data-suppress-focus-ring', 'true')

    fireEvent.keyDown(row, { key: 'Shift' })
    expect(row).not.toHaveAttribute('data-suppress-focus-ring')
  })

  it('restores the focus ring when the revealed row loses focus', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    const row = screen.getByTestId(`tree-node-${tableId}`)
    await waitFor(() => expect(row).toHaveAttribute('data-suppress-focus-ring', 'true'))

    act(() => {
      row.blur()
    })
    expect(row).not.toHaveAttribute('data-suppress-focus-ring')
  })

  it('does not replay a reveal request made before it mounted', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })
    renderBrowser()

    await waitFor(() => expect(screen.getByTestId(`tree-node-${tableId}`)).not.toHaveFocus())
  })

  it('ignores reveal requests for another connection', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal('other-conn', tableId)
    })

    await waitFor(() => expect(screen.getByTestId(`tree-node-${tableId}`)).not.toHaveFocus())
  })

  it('clears the filter when it hides the requested node', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    act(() => {
      useSchemaStore.getState().setFilter('analytics', CONN_ID)
    })
    renderBrowser()
    expect(screen.queryByTestId(`tree-node-${tableId}`)).not.toBeInTheDocument()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    await waitFor(() => expect(screen.getByTestId(`tree-node-${tableId}`)).toHaveFocus())
    expect(useSchemaStore.getState().connectionStates[CONN_ID].filterText).toBe('')
  })

  it('pins the scrolled-past database and scrolls back to it on click', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    const scroller = screen.getByTestId('object-browser-scroll')
    const section = requireElement(
      screen.getByTestId(`tree-node-sticky-${databaseId}`).parentElement,
      HTMLElement,
      'sticky section'
    )
    scroller.getBoundingClientRect = () => domRect({ top: 100, bottom: 400, height: 300 })
    section.getBoundingClientRect = () => domRect({ top: 40, bottom: 300, height: 260 })
    const scrollTo = vi.fn()
    scroller.scrollTo = scrollTo
    scroller.scrollTop = 200

    act(() => {
      scroller.dispatchEvent(new Event('scroll'))
    })

    const sticky = screen.getByTestId(`tree-node-sticky-${databaseId}`)
    await waitFor(() => expect(sticky).toHaveAttribute('data-pinned', 'true'))

    await user.click(screen.getByTestId(`tree-node-${databaseId}`))

    expect(scrollTo).toHaveBeenCalledWith({ top: 140, behavior: 'smooth' })
    // Clicking the pinned row must not collapse the database
    expect(useSchemaStore.getState().connectionStates[CONN_ID].expandedNodes.has(databaseId)).toBe(
      true
    )
  })
})

describe('activation', () => {
  const CONNECTION_ID = TEST_CONNECTION_ID

  describe('ObjectBrowser activation delegation', () => {
    beforeEach(() => {
      act(() => {
        useConnectionStore.setState({
          activeConnections: {
            [CONNECTION_ID]: makeActiveConnection({
              id: CONNECTION_ID,
              profile: makeSavedConnection({ id: CONNECTION_ID }),
            }),
          },
          activeTabId: CONNECTION_ID,
        })
        useSchemaStore.setState({
          connectionStates: {},
        })
      })
    })

    it('delegates object activation to the shared default-tab helper', async () => {
      const user = userEvent.setup()
      const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
      const categoryId = makeNodeId('category', ECOMMERCE_DB, 'view')
      const objectId = makeNodeId('view', ECOMMERCE_DB, 'user_stats')
      const openObjectDefaultTab = vi
        .spyOn(objectActivation, 'openObjectDefaultTab')
        .mockImplementation(() => {})
      const loadDatabases = vi.fn().mockResolvedValue(undefined)

      const nodes: Record<string, TreeNodeType> = {
        [databaseId]: {
          id: databaseId,
          label: ECOMMERCE_DB,
          type: 'database',
          parentId: null,
          hasChildren: true,
          isLoaded: true,
        },
        [categoryId]: {
          id: categoryId,
          label: 'Views',
          type: 'category',
          parentId: databaseId,
          hasChildren: true,
          isLoaded: true,
          metadata: { categoryType: 'view', databaseName: ECOMMERCE_DB },
        },
        [objectId]: {
          id: objectId,
          label: 'user_stats',
          type: 'view',
          parentId: categoryId,
          hasChildren: false,
          isLoaded: true,
          metadata: { databaseName: ECOMMERCE_DB },
        },
      }

      act(() => {
        useSchemaStore.setState({
          loadDatabases: loadDatabases,
          connectionStates: {
            [CONNECTION_ID]: connectionStateWith({
              nodes: nodes,
              expandedNodes: new Set([databaseId, categoryId]),
            }),
          },
        })
      })

      await act(async () => {
        render(
          <ObjectBrowser
            connectionId={CONNECTION_ID}
            favouritesOpen={false}
            onToggleFavourites={() => {}}
          />
        )
      })

      await act(async () => {
        await user.click(screen.getByRole('treeitem', { name: 'user_stats' }))
      })

      expect(openObjectDefaultTab).toHaveBeenCalledWith({
        connectionId: CONNECTION_ID,
        database: ECOMMERCE_DB,
        objectType: 'view',
        name: 'user_stats',
        label: 'user_stats',
      })
      expect(loadDatabases).toHaveBeenCalledWith(CONNECTION_ID)
    })
  })
})
