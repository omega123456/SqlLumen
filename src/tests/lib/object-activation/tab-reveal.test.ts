import { beforeEach, describe, expect, it } from 'vitest'
import { getTabRevealTarget, revealTabInObjectBrowser } from '../../../lib/object-activation'
import { useConnectionStore } from '../../../stores/connection-store'
import { makeNodeId, useSchemaStore } from '../../../stores/schema-store'
import { useToastStore } from '../../../stores/toast-store'
import type { WorkspaceTab } from '../../../types/schema'
import { makeActiveConnection, makeSavedConnection } from '../../helpers/connection-test-utils'
import { connectionStateWith } from '../../helpers/schema-tree-fixtures'
import { TEST_TAB_ID } from '../../helpers/test-constants'
import { expectToast, ipc } from '../../ipc-mock'
import { CONNECTION_ID, DATABASE, resetObjectActivationStores } from './test-helpers'

const INITIAL_SCHEMA_STATE = useSchemaStore.getState()

const BASE_TAB = { id: TEST_TAB_ID, label: 'x', connectionId: CONNECTION_ID }

const SAMPLE_TABS: Record<string, WorkspaceTab> = {
  tableData: {
    ...BASE_TAB,
    type: 'table-data',
    databaseName: DATABASE,
    objectName: 'orders',
    objectType: 'table',
  },
  schemaInfo: {
    ...BASE_TAB,
    type: 'schema-info',
    databaseName: DATABASE,
    objectName: 'sp_refund',
    objectType: 'procedure',
  },
  designerAlter: {
    ...BASE_TAB,
    type: 'table-designer',
    mode: 'alter',
    databaseName: DATABASE,
    objectName: 'orders',
  },
  designerCreate: {
    ...BASE_TAB,
    type: 'table-designer',
    mode: 'create',
    databaseName: DATABASE,
    objectName: '__new_table__',
  },
  editorAlter: {
    ...BASE_TAB,
    type: 'object-editor',
    mode: 'alter',
    databaseName: DATABASE,
    objectName: 'v_revenue',
    objectType: 'view',
  },
  editorCreate: {
    ...BASE_TAB,
    type: 'object-editor',
    mode: 'create',
    databaseName: DATABASE,
    objectName: 'new_view',
    objectType: 'view',
  },
  query: { ...BASE_TAB, type: 'query-editor' },
  history: { ...BASE_TAB, type: 'history' },
  processlist: { ...BASE_TAB, type: 'processlist' },
}

function seedTree(withObject: boolean) {
  const databaseNodeId = makeNodeId('database', DATABASE, DATABASE)
  const categoryNodeId = makeNodeId('category', DATABASE, 'table')
  const objectNodeId = makeNodeId('table', DATABASE, 'orders')
  useSchemaStore.setState({
    ...INITIAL_SCHEMA_STATE,
    revealRequest: null,
    connectionStates: {
      [CONNECTION_ID]: connectionStateWith({
        nodes: {
          [databaseNodeId]: {
            id: databaseNodeId,
            label: DATABASE,
            type: 'database',
            parentId: null,
            hasChildren: true,
            isLoaded: true,
            databaseName: DATABASE,
          },
          [categoryNodeId]: {
            id: categoryNodeId,
            label: 'Tables',
            type: 'category',
            parentId: databaseNodeId,
            hasChildren: true,
            isLoaded: true,
            databaseName: DATABASE,
          },
          ...(withObject
            ? {
                [objectNodeId]: {
                  id: objectNodeId,
                  label: 'orders',
                  type: 'table' as const,
                  parentId: categoryNodeId,
                  hasChildren: true,
                  isLoaded: false,
                  databaseName: DATABASE,
                },
              }
            : {}),
        },
      }),
    },
  })
  useConnectionStore.setState({
    activeConnections: {
      [CONNECTION_ID]: makeActiveConnection({
        id: CONNECTION_ID,
        profile: makeSavedConnection({ id: 'profile-1', name: 'Local', defaultDatabase: null }),
        sessionDatabase: 'other_db',
      }),
    },
  })
  useToastStore.setState({ toasts: [] })
  return objectNodeId
}

describe('object-activation — reveal from a workspace tab', () => {
  beforeEach(() => {
    resetObjectActivationStores()
  })

  it('resolves the object behind each tab type', () => {
    expect(getTabRevealTarget(SAMPLE_TABS.tableData)).toEqual({
      database: DATABASE,
      objectType: 'table',
      name: 'orders',
    })
    expect(getTabRevealTarget(SAMPLE_TABS.schemaInfo)).toEqual({
      database: DATABASE,
      objectType: 'procedure',
      name: 'sp_refund',
    })
    expect(getTabRevealTarget(SAMPLE_TABS.designerAlter)).toEqual({
      database: DATABASE,
      objectType: 'table',
      name: 'orders',
    })
    expect(getTabRevealTarget(SAMPLE_TABS.editorAlter)).toEqual({
      database: DATABASE,
      objectType: 'view',
      name: 'v_revenue',
    })
    expect(getTabRevealTarget(SAMPLE_TABS.designerCreate)).toBeNull()
    expect(getTabRevealTarget(SAMPLE_TABS.editorCreate)).toBeNull()
    expect(getTabRevealTarget(SAMPLE_TABS.query)).toBeNull()
    expect(getTabRevealTarget(SAMPLE_TABS.history)).toBeNull()
    expect(getTabRevealTarget(SAMPLE_TABS.processlist)).toBeNull()
  })

  it('warns and leaves the active database alone when the object is missing', async () => {
    seedTree(false)

    await revealTabInObjectBrowser(SAMPLE_TABS.tableData)

    await expectToast('warning', "Couldn't find orders in the object browser")
    expect(useSchemaStore.getState().revealRequest).toBeNull()
    expect(ipc.payloads('select_database')).toEqual([])
    expect(useConnectionStore.getState().activeConnections[CONNECTION_ID].sessionDatabase).toBe(
      'other_db'
    )
  })
})
