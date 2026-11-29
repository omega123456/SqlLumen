import { makeNodeId } from '../../../../stores/schema-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import { TEST_DATABASE } from '../../../helpers/test-constants'

const dbId = makeNodeId('database', TEST_DATABASE, TEST_DATABASE)
const catId = makeNodeId('category', TEST_DATABASE, 'table')
const tableId = makeNodeId('table', TEST_DATABASE, 'users')
const viewId = makeNodeId('view', TEST_DATABASE, 'user_stats')
const procId = makeNodeId('procedure', TEST_DATABASE, 'sp_example')
const funcId = makeNodeId('function', TEST_DATABASE, 'calc_total')
const triggerId = makeNodeId('trigger', TEST_DATABASE, 'before_insert')
const eventId = makeNodeId('event', TEST_DATABASE, 'cleanup_job')
const colId = makeNodeId('column', TEST_DATABASE, 'users.id')

export const CONTEXT_MENU_NODES: Record<string, TreeNodeType> = {
  [dbId]: {
    id: dbId,
    label: TEST_DATABASE,
    type: 'database',
    parentId: null,
    hasChildren: true,
    isLoaded: true,
  },
  [catId]: {
    id: catId,
    label: 'Tables',
    type: 'category',
    parentId: dbId,
    hasChildren: true,
    isLoaded: true,
    metadata: { categoryType: 'table', databaseName: TEST_DATABASE },
  },
  [tableId]: {
    id: tableId,
    label: 'users',
    type: 'table',
    parentId: catId,
    hasChildren: true,
    isLoaded: false,
    metadata: { databaseName: TEST_DATABASE },
  },
  [viewId]: {
    id: viewId,
    label: 'user_stats',
    type: 'view',
    parentId: null,
    hasChildren: false,
    isLoaded: true,
    metadata: { databaseName: TEST_DATABASE },
  },
  [procId]: {
    id: procId,
    label: 'sp_example',
    type: 'procedure',
    parentId: null,
    hasChildren: false,
    isLoaded: true,
    metadata: { databaseName: TEST_DATABASE },
  },
  [funcId]: {
    id: funcId,
    label: 'calc_total',
    type: 'function',
    parentId: null,
    hasChildren: false,
    isLoaded: true,
    metadata: { databaseName: TEST_DATABASE },
  },
  [triggerId]: {
    id: triggerId,
    label: 'before_insert',
    type: 'trigger',
    parentId: null,
    hasChildren: false,
    isLoaded: true,
    metadata: { databaseName: TEST_DATABASE },
  },
  [eventId]: {
    id: eventId,
    label: 'cleanup_job',
    type: 'event',
    parentId: null,
    hasChildren: false,
    isLoaded: true,
    metadata: { databaseName: TEST_DATABASE },
  },
  [colId]: {
    id: colId,
    label: 'id',
    type: 'column',
    parentId: tableId,
    hasChildren: false,
    isLoaded: true,
    metadata: { columnType: 'bigint', databaseName: TEST_DATABASE },
  },
}

export const CONTEXT_MENU_NODE_IDS = {
  dbId,
  catId,
  tableId,
  viewId,
  procId,
  funcId,
  triggerId,
  eventId,
  colId,
}
