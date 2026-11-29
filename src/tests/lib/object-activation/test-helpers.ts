import { vi } from 'vitest'
import { makeNodeId, useSchemaStore } from '../../../stores/schema-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { connectionStateWith } from '../../helpers/schema-tree-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

export const CONNECTION_ID = TEST_CONNECTION_ID
export const DATABASE = 'app_db'

export function resetObjectActivationStores(): void {
  useWorkspaceStore.setState({
    tabsByConnection: {},
    activeTabByConnection: {},
  })
  useSchemaStore.setState({
    connectionStates: {},
  })
  useTableDataStore.setState({
    columnJumpRequests: {},
    highlightedColumnByTab: {},
  })
}

export function buildDatabaseNode(databaseNodeId: string, isLoaded: boolean) {
  return {
    id: databaseNodeId,
    label: DATABASE,
    type: 'database' as const,
    parentId: null,
    hasChildren: true,
    isLoaded: isLoaded,
    databaseName: DATABASE,
    objectName: DATABASE,
  }
}

const TRIGGER_DATABASE_NODE_ID = makeNodeId('database', DATABASE, DATABASE)
const TRIGGER_CATEGORY_NODE_ID = makeNodeId('category', DATABASE, 'trigger')
const TRIGGER_OBJECT_NODE_ID = makeNodeId('trigger', DATABASE, 'trg_users_audit')

function seedTriggerCategory(): void {
  const current = useSchemaStore.getState().connectionStates[CONNECTION_ID]
  useSchemaStore.setState({
    connectionStates: {
      [CONNECTION_ID]: {
        ...current,
        nodes: {
          ...current.nodes,
          [TRIGGER_DATABASE_NODE_ID]: {
            ...current.nodes[TRIGGER_DATABASE_NODE_ID],
            isLoaded: true,
          },
          [TRIGGER_CATEGORY_NODE_ID]: {
            id: TRIGGER_CATEGORY_NODE_ID,
            label: 'Triggers',
            type: 'category',
            parentId: TRIGGER_DATABASE_NODE_ID,
            hasChildren: true,
            isLoaded: false,
            databaseName: DATABASE,
            metadata: { categoryType: 'trigger', databaseName: DATABASE },
          },
        },
        childIdsByParentId: {
          __root__: [TRIGGER_DATABASE_NODE_ID],
          [TRIGGER_DATABASE_NODE_ID]: [TRIGGER_CATEGORY_NODE_ID],
        },
      },
    },
  })
}

function seedTriggerObject(): void {
  const current = useSchemaStore.getState().connectionStates[CONNECTION_ID]
  useSchemaStore.setState({
    connectionStates: {
      [CONNECTION_ID]: {
        ...current,
        nodes: {
          ...current.nodes,
          [TRIGGER_CATEGORY_NODE_ID]: {
            ...current.nodes[TRIGGER_CATEGORY_NODE_ID],
            isLoaded: true,
          },
          [TRIGGER_OBJECT_NODE_ID]: {
            id: TRIGGER_OBJECT_NODE_ID,
            label: 'trg_users_audit',
            type: 'trigger',
            parentId: TRIGGER_CATEGORY_NODE_ID,
            hasChildren: false,
            isLoaded: true,
            databaseName: DATABASE,
            objectName: 'trg_users_audit',
            metadata: { databaseName: DATABASE },
          },
        },
        childIdsByParentId: {
          ...current.childIdsByParentId,
          [TRIGGER_CATEGORY_NODE_ID]: [TRIGGER_OBJECT_NODE_ID],
        },
      },
    },
  })
}

export function createLazyTriggerSchemaLoaders() {
  const loadDatabases = vi.fn(async () => {
    useSchemaStore.setState({
      connectionStates: {
        [CONNECTION_ID]: connectionStateWith({
          nodes: {
            [TRIGGER_DATABASE_NODE_ID]: buildDatabaseNode(TRIGGER_DATABASE_NODE_ID, false),
          },
        }),
      },
    })
  })

  const loadChildren = vi.fn(async (_connectionId: string, nodeId: string) => {
    if (nodeId === TRIGGER_DATABASE_NODE_ID) {
      seedTriggerCategory()
      return
    }
    if (nodeId === TRIGGER_CATEGORY_NODE_ID) {
      seedTriggerObject()
    }
  })

  return {
    databaseNodeId: TRIGGER_DATABASE_NODE_ID,
    categoryNodeId: TRIGGER_CATEGORY_NODE_ID,
    objectNodeId: TRIGGER_OBJECT_NODE_ID,
    loadDatabases: loadDatabases,
    loadChildren: loadChildren,
  }
}

export function createLoadedViewNodes() {
  const databaseNodeId = makeNodeId('database', DATABASE, DATABASE)
  const categoryNodeId = makeNodeId('category', DATABASE, 'view')
  const objectNodeId = makeNodeId('view', DATABASE, 'active_users')

  const nodes = {
    [databaseNodeId]: buildDatabaseNode(databaseNodeId, true),
    [categoryNodeId]: {
      id: categoryNodeId,
      label: 'Views',
      type: 'category' as const,
      parentId: databaseNodeId,
      hasChildren: true,
      isLoaded: true,
      databaseName: DATABASE,
      metadata: { categoryType: 'view' as const, databaseName: DATABASE },
    },
    [objectNodeId]: {
      id: objectNodeId,
      label: 'active_users',
      type: 'view' as const,
      parentId: categoryNodeId,
      hasChildren: false,
      isLoaded: true,
      databaseName: DATABASE,
      objectName: 'active_users',
      metadata: { databaseName: DATABASE },
    },
  }

  return { objectNodeId: objectNodeId, nodes: nodes }
}
