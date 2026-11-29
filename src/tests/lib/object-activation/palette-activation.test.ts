import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activateColumnFromPalette,
  activateObjectFromPalette,
  openObjectDefaultTab,
  revealObjectInTree,
} from '../../../lib/object-activation'
import { useSchemaStore } from '../../../stores/schema-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { connectionStateWith } from '../../helpers/schema-tree-fixtures'
import {
  CONNECTION_ID,
  DATABASE,
  createLazyTriggerSchemaLoaders,
  createLoadedViewNodes,
  resetObjectActivationStores,
} from './test-helpers'

describe('object-activation — palette activation', () => {
  beforeEach(() => {
    resetObjectActivationStores()
  })

  it.each([
    ['table', 'table-data'],
    ['view', 'table-data'],
    ['procedure', 'schema-info'],
    ['function', 'schema-info'],
    ['trigger', 'schema-info'],
    ['event', 'schema-info'],
  ] as const)('opens %s objects in the %s default tab', (objectType, expectedTabType) => {
    const openTab = vi.fn()
    useWorkspaceStore.setState({ openTab })

    openObjectDefaultTab({
      connectionId: CONNECTION_ID,
      database: DATABASE,
      objectType: objectType,
      name: 'users',
      label: 'Users',
    })

    expect(openTab).toHaveBeenCalledWith({
      type: expectedTabType,
      connectionId: CONNECTION_ID,
      databaseName: DATABASE,
      objectName: 'users',
      objectType: objectType,
      label: 'Users',
    })
  })

  it('loads the database and category path before selecting the object node', async () => {
    const { databaseNodeId, categoryNodeId, objectNodeId, loadDatabases, loadChildren } =
      createLazyTriggerSchemaLoaders()
    const ensurePathExpanded = vi.fn()
    const selectNode = vi.fn()

    useSchemaStore.setState({
      loadDatabases,
      loadChildren,
      ensurePathExpanded,
      selectNode,
    })

    await revealObjectInTree({
      connectionId: CONNECTION_ID,
      database: DATABASE,
      objectType: 'trigger',
      name: 'trg_users_audit',
    })

    expect(loadDatabases).toHaveBeenCalledWith(CONNECTION_ID)
    expect(loadChildren.mock.calls).toEqual([
      [CONNECTION_ID, databaseNodeId],
      [CONNECTION_ID, categoryNodeId],
    ])
    expect(ensurePathExpanded).toHaveBeenCalledWith(CONNECTION_ID, objectNodeId)
    expect(selectNode).toHaveBeenCalledWith(objectNodeId, CONNECTION_ID)
  })

  it('composes the default tab open with the tree reveal for palette activation', async () => {
    const openTab = vi.fn()
    const { objectNodeId, nodes } = createLoadedViewNodes()
    const loadDatabases = vi.fn()
    const loadChildren = vi.fn()
    const ensurePathExpanded = vi.fn()
    const selectNode = vi.fn()

    useWorkspaceStore.setState({ openTab })
    useSchemaStore.setState({
      loadDatabases: loadDatabases,
      loadChildren: loadChildren,
      ensurePathExpanded: ensurePathExpanded,
      selectNode: selectNode,
      connectionStates: {
        [CONNECTION_ID]: connectionStateWith({ nodes }),
      },
    })

    await activateObjectFromPalette({
      connectionId: CONNECTION_ID,
      database: DATABASE,
      objectType: 'view',
      name: 'active_users',
    })

    expect(openTab).toHaveBeenCalledWith({
      type: 'table-data',
      connectionId: CONNECTION_ID,
      databaseName: DATABASE,
      objectName: 'active_users',
      objectType: 'view',
      label: 'active_users',
    })
    expect(loadDatabases).not.toHaveBeenCalled()
    expect(loadChildren).not.toHaveBeenCalled()
    expect(ensurePathExpanded).toHaveBeenCalledWith(CONNECTION_ID, objectNodeId)
    expect(selectNode).toHaveBeenCalledWith(objectNodeId, CONNECTION_ID)
  })

  it('requests a column jump on the matching table tab instead of the active query tab', () => {
    const openTab = vi.fn()
    useWorkspaceStore.setState({
      openTab: openTab,
      tabsByConnection: {
        [CONNECTION_ID]: [
          {
            id: 'query-tab',
            type: 'query-editor',
            label: 'Query',
            connectionId: CONNECTION_ID,
          },
          {
            id: 'orders-tab',
            type: 'table-data',
            label: 'orders',
            connectionId: CONNECTION_ID,
            databaseName: DATABASE,
            objectName: 'orders',
            objectType: 'table',
            parentQueryTabId: 'query-tab',
          },
          {
            id: 'users-tab',
            type: 'table-data',
            label: 'users',
            connectionId: CONNECTION_ID,
            databaseName: DATABASE,
            objectName: 'users',
            objectType: 'table',
          },
        ],
      },
      activeTabByConnection: { [CONNECTION_ID]: 'query-tab' },
    })

    activateColumnFromPalette({
      connectionId: CONNECTION_ID,
      database: DATABASE,
      table: 'orders',
      columnName: 'shipping_amount',
    })

    expect(openTab).toHaveBeenCalledWith({
      type: 'table-data',
      connectionId: CONNECTION_ID,
      databaseName: DATABASE,
      objectName: 'orders',
      objectType: 'table',
      label: 'orders',
    })
    expect(useTableDataStore.getState().columnJumpRequests).toEqual({
      'orders-tab': { columnName: 'shipping_amount', nonce: 1 },
    })
  })
})
