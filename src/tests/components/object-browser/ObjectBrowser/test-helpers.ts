import { vi } from 'vitest'
import { screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import { useSettingsStore, SETTINGS_DEFAULTS } from '../../../../stores/settings-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'
import type { SavedConnection } from '../../../../types/connection'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../../helpers/connection-test-utils'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  ECOMMERCE_DB,
  FILTERED_TABLE_NODES,
  FILTERED_TABLE_NODE_IDS,
} from './ObjectBrowser.fixtures'

export const CONN_ID = TEST_CONNECTION_ID
export const ANALYTICS_DB = 'analytics_db'

export function setupConnectedState(overrides: Partial<SavedConnection> = {}) {
  act(() => {
    useConnectionStore.setState({
      activeConnections: {
        [CONN_ID]: makeActiveConnection({ profile: makeSavedConnection(overrides) }),
      },
      activeTabId: CONN_ID,
    })
  })
}

export function setConnectionState(
  update: Partial<ReturnType<typeof useConnectionStore.getState>>
) {
  act(() => {
    useConnectionStore.setState(update)
  })
}

export function setSchemaState(update: Partial<ReturnType<typeof useSchemaStore.getState>>) {
  act(() => {
    useSchemaStore.setState(update)
  })
}

export function setWorkspaceState(update: Partial<ReturnType<typeof useWorkspaceStore.getState>>) {
  act(() => {
    useWorkspaceStore.setState(update)
  })
}

export function setBottomPanelSetting(enabled: boolean) {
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

export function setupDatabaseNodes() {
  const ecommerceDatabaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const analyticsDatabaseId = makeNodeId('database', ANALYTICS_DB, ANALYTICS_DB)
  const tablesCategoryId = makeNodeId('category', ECOMMERCE_DB, 'table')
  const viewsCategoryId = makeNodeId('category', ECOMMERCE_DB, 'view')
  const tableId = makeNodeId('table', ECOMMERCE_DB, 'users')

  const nodes: Record<string, TreeNodeType> = {
    [ecommerceDatabaseId]: {
      id: ecommerceDatabaseId,
      label: ECOMMERCE_DB,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: true,
    },
    [analyticsDatabaseId]: {
      id: analyticsDatabaseId,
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
      parentId: ecommerceDatabaseId,
      hasChildren: true,
      isLoaded: true,
      metadata: { categoryType: 'table', databaseName: ECOMMERCE_DB },
    },
    [viewsCategoryId]: {
      id: viewsCategoryId,
      label: 'Views',
      type: 'category',
      parentId: ecommerceDatabaseId,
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

export interface SingleObjectNodesParams {
  nodeType: Exclude<TreeNodeType['type'], 'database' | 'category' | 'column'>
  objectName: string
  categoryLabel: string
}

export function buildSingleObjectNodes(params: SingleObjectNodesParams) {
  const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const categoryId = makeNodeId('category', ECOMMERCE_DB, params.nodeType)
  const nodeId = makeNodeId(params.nodeType, ECOMMERCE_DB, params.objectName)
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
      label: params.categoryLabel,
      type: 'category',
      parentId: databaseId,
      hasChildren: true,
      isLoaded: true,
      metadata: { categoryType: params.nodeType, databaseName: ECOMMERCE_DB },
    },
    [nodeId]: {
      id: nodeId,
      label: params.objectName,
      type: params.nodeType,
      parentId: categoryId,
      hasChildren: false,
      isLoaded: true,
      metadata: { databaseName: ECOMMERCE_DB },
    },
  }
  return { databaseId: databaseId, categoryId: categoryId, nodes: nodes }
}

export type CopyableObjectNodeType = 'procedure' | 'function' | 'trigger' | 'event'

export function setupCopyableObjectNodes(nodeType: CopyableObjectNodeType) {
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
  const { databaseId, categoryId, nodes } = buildSingleObjectNodes({
    nodeType: nodeType,
    objectName: objectName,
    categoryLabel: labelMap[nodeType],
  })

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

export function setupFilteredTableNodes() {
  const { databaseId, tablesId, usersId, ordersId, userIdColumnId } = FILTERED_TABLE_NODE_IDS
  const nodes = structuredClone(FILTERED_TABLE_NODES)

  act(() => {
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: connectionStateWith({
          nodes: nodes,
          expandedNodes: new Set([databaseId, tablesId]),
          selectedNodeId: tablesId,
          filterText: 'user',
        }),
      },
    })
  })

  return { databaseId, tablesId, usersId, ordersId, userIdColumnId }
}

export function expandToUsersTable() {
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

export async function openContextMenu(user: ReturnType<typeof userEvent.setup>, nodeText: string) {
  const node = screen.getByText(nodeText)
  await user.pointer({ target: node, keys: '[MouseRight]' })
  await screen.findByTestId('object-browser-context-menu')
}

export function setUpObjectBrowserTest(): void {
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
}
