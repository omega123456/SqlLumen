import { makeNodeId } from '../../../../stores/schema-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'

export const ECOMMERCE_DB = 'ecommerce_db'

const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
const tablesId = makeNodeId('category', ECOMMERCE_DB, 'table')
const usersId = makeNodeId('table', ECOMMERCE_DB, 'users')
const ordersId = makeNodeId('table', ECOMMERCE_DB, 'orders')
const userIdColumnId = makeNodeId('column', ECOMMERCE_DB, 'users.id')

export const FILTERED_TABLE_NODES: Record<string, TreeNodeType> = {
  [databaseId]: {
    id: databaseId,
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
    parentId: databaseId,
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

export const FILTERED_TABLE_NODE_IDS = {
  databaseId,
  tablesId,
  usersId,
  ordersId,
  userIdColumnId,
}

export const LEAF_TABLE_NODES: Record<string, TreeNodeType> = {
  [databaseId]: {
    id: databaseId,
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
    parentId: databaseId,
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

const categoryId = makeNodeId('category', ECOMMERCE_DB, 'view')
const objectId = makeNodeId('view', ECOMMERCE_DB, 'user_stats')

export const USER_STATS_VIEW_NODE_IDS = { databaseId, categoryId, objectId }

export const USER_STATS_VIEW_NODES: Record<string, TreeNodeType> = {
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

export const COPYABLE_OBJECTS_WITH_EVENT = {
  tables: [
    { name: 'users', estimatedRows: 100 },
    { name: 'orders', estimatedRows: 500 },
  ],
  procedures: ['sp_recalc'],
  functions: ['fn_total'],
  triggers: ['trg_audit'],
  events: ['nightly_cleanup'],
}

export const PINNED_SCROLL_GEOMETRY = {
  scrollerRect: { top: 100, bottom: 400, height: 300 },
  sectionRect: { top: 40, bottom: 300, height: 260 },
  initialScrollTop: 200,
  expectedScrollToOptions: { top: 140, behavior: 'smooth' as const },
}
