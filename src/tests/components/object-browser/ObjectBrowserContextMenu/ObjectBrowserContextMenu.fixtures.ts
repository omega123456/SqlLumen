import { makeNodeId } from '../../../../stores/schema-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import { TEST_DATABASE } from '../../../helpers/test-constants'

const dbId = makeNodeId('database', TEST_DATABASE, TEST_DATABASE)
const categoryId = makeNodeId('category', TEST_DATABASE, 'table')
const tableId = makeNodeId('table', TEST_DATABASE, 'users')
const viewId = makeNodeId('view', TEST_DATABASE, 'user_stats')
const procedureId = makeNodeId('procedure', TEST_DATABASE, 'sp_example')
const functionId = makeNodeId('function', TEST_DATABASE, 'calc_total')
const triggerId = makeNodeId('trigger', TEST_DATABASE, 'before_insert')
const eventId = makeNodeId('event', TEST_DATABASE, 'cleanup_job')
const columnId = makeNodeId('column', TEST_DATABASE, 'users.id')

export const CONTEXT_MENU_NODES: Record<string, TreeNodeType> = {
  [dbId]: {
    id: dbId,
    label: TEST_DATABASE,
    type: 'database',
    parentId: null,
    hasChildren: true,
    isLoaded: true,
  },
  [categoryId]: {
    id: categoryId,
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
    parentId: categoryId,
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
  [procedureId]: {
    id: procedureId,
    label: 'sp_example',
    type: 'procedure',
    parentId: null,
    hasChildren: false,
    isLoaded: true,
    metadata: { databaseName: TEST_DATABASE },
  },
  [functionId]: {
    id: functionId,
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
  [columnId]: {
    id: columnId,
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
  categoryId,
  tableId,
  viewId,
  procedureId,
  functionId,
  triggerId,
  eventId,
  columnId,
}
