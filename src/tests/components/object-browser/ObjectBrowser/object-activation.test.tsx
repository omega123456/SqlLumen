import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import * as objectActivation from '../../../../lib/object-activation'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  ECOMMERCE_DB,
  USER_STATS_VIEW_NODES,
  USER_STATS_VIEW_NODE_IDS,
} from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  ANALYTICS_DB,
  setupConnectedState,
  setConnectionState,
  setSchemaState,
  setupDatabaseNodes,
  buildSingleObjectNodes,
  expandToTable,
  setUpObjectBrowserTest,
} from './test-helpers'

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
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

      const { databaseId, categoryId, nodes } = buildSingleObjectNodes({
        nodeType: nodeType,
        objectName: objectName,
        categoryLabel: `${nodeType[0].toUpperCase()}${nodeType.slice(1)}s`,
      })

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
      const { databaseId, categoryId } = USER_STATS_VIEW_NODE_IDS
      const openObjectDefaultTab = vi
        .spyOn(objectActivation, 'openObjectDefaultTab')
        .mockImplementation(() => {})
      const loadDatabases = vi.fn().mockResolvedValue(undefined)

      const nodes = structuredClone(USER_STATS_VIEW_NODES)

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
