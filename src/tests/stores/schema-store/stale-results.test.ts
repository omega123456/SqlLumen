import { describe, it, expect, beforeEach } from 'vitest'
import { useSchemaStore, makeNodeId } from '../../../stores/schema-store'
import { ipc } from '../../ipc-mock'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { createDeferred } from '../../helpers/assertion-utils'
import { expandedMydbNodeIds, setUpSchemaStoreTest } from './test-helpers'

beforeEach(() => {
  setUpSchemaStoreTest()
})

describe('useSchemaStore — loadGeneration stale guard', () => {
  it('discards loadDatabases results when generation changes during fetch', async () => {
    const pendingDatabases = createDeferred<string[]>()
    ipc.override('list_databases', () => pendingDatabases.promise)

    const loadPromise = useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    useSchemaStore.getState().clearConnectionState(TEST_CONNECTION_ID)

    pendingDatabases.resolve(['stale_db'])

    await loadPromise

    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]).toBeUndefined()
  })

  it('discards fetchChildren results when generation changes during fetch', async () => {
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    const pendingSchemaObjects = createDeferred<string[]>()
    ipc.override('list_schema_objects', () => pendingSchemaObjects.promise)

    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    const loadPromise = useSchemaStore.getState().loadChildren(TEST_CONNECTION_ID, tablesCatId)

    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => [])
    await useSchemaStore.getState().refreshDatabase(TEST_CONNECTION_ID, 'mydb')

    pendingSchemaObjects.resolve(['stale_table'])

    await loadPromise

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const allLabels = Object.values(connState.nodes).map((node) => node.label)
    expect(allLabels).not.toContain('stale_table')
  })
})

describe('useSchemaStore — loadDatabases preserves existing children', () => {
  it('retains previously-loaded category and table nodes when loadDatabases is called again', async () => {
    const connId = 'conn-preserve'

    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(connId)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    await useSchemaStore.getState().loadChildren(connId, dbNodeId)

    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    ipc.override('list_schema_objects', () => ['users', 'orders'])
    await useSchemaStore.getState().loadChildren(connId, tablesCatId)

    useSchemaStore.getState().toggleExpand(dbNodeId, connId)
    useSchemaStore.getState().toggleExpand(tablesCatId, connId)

    const stateBefore = useSchemaStore.getState().connectionStates[connId]
    expect(Object.keys(stateBefore.nodes)).toEqual(expandedMydbNodeIds())
    expect(stateBefore.expandedNodes.has(dbNodeId)).toBe(true)
    expect(stateBefore.expandedNodes.has(tablesCatId)).toBe(true)
    const tablesNodeId = makeNodeId('table', 'mydb', 'users')
    expect(stateBefore.nodes[tablesNodeId]).toBeDefined()

    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(connId)

    const stateAfter = useSchemaStore.getState().connectionStates[connId]
    expect(stateAfter.expandedNodes.has(dbNodeId)).toBe(true)
    expect(stateAfter.expandedNodes.has(tablesCatId)).toBe(true)
    expect(stateAfter.nodes[tablesCatId]).toBeDefined()
    expect(stateAfter.nodes[tablesNodeId]).toBeDefined()
    expect(Object.keys(stateAfter.nodes)).toEqual(expandedMydbNodeIds())
  })
})
