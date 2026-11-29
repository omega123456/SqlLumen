import { describe, it, expect, beforeEach } from 'vitest'
import { useSchemaStore, makeNodeId } from '../../../stores/schema-store'
import { ipc } from '../../ipc-mock'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { expandedMydbNodeIds, setUpSchemaStoreTest } from './test-helpers'

beforeEach(() => {
  setUpSchemaStoreTest()
})

// ---------------------------------------------------------------------------
// loadGeneration — stale async guard
// ---------------------------------------------------------------------------

describe('useSchemaStore — loadGeneration stale guard', () => {
  it('discards loadDatabases results when generation changes during fetch', async () => {
    let resolveListDatabases!: (value: string[]) => void
    const deferred = new Promise<string[]>((resolve) => {
      resolveListDatabases = resolve
    })
    ipc.override('list_databases', () => deferred)

    // Start loading databases
    const loadPromise = useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // While loading, clear the connection (removes state)
    useSchemaStore.getState().clearConnectionState(TEST_CONNECTION_ID)

    // Now resolve the original request
    resolveListDatabases(['stale_db'])

    await loadPromise

    // State should NOT have the stale data
    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]).toBeUndefined()
  })

  it('discards fetchChildren results when generation changes during fetch', async () => {
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Expand database to get category nodes
    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    // Set up a deferred response for list_schema_objects
    let resolveSchemaObjects!: (value: string[]) => void
    const deferredSchemaObjects = new Promise<string[]>((resolve) => {
      resolveSchemaObjects = resolve
    })
    ipc.override('list_schema_objects', () => deferredSchemaObjects)

    // Start loading children for the Tables category
    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    const loadPromise = useSchemaStore.getState().loadChildren(TEST_CONNECTION_ID, tablesCatId)

    // While loading, refresh the database (increments generation)
    // First restore list_databases to a resolved value, then override list_schema_objects for the refresh
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => []) // for the refresh's loadChildren
    await useSchemaStore.getState().refreshDatabase(TEST_CONNECTION_ID, 'mydb')

    // Now resolve the original (stale) request
    resolveSchemaObjects(['stale_table'])

    await loadPromise

    // The stale "stale_table" should NOT appear in the tree
    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const allLabels = Object.values(connState.nodes).map((node) => node.label)
    expect(allLabels).not.toContain('stale_table')
  })
})

// ---------------------------------------------------------------------------
// loadDatabases preserves child nodes (bug: tree collapses on connection switch)
// ---------------------------------------------------------------------------

describe('useSchemaStore — loadDatabases preserves existing children', () => {
  it('retains previously-loaded category and table nodes when loadDatabases is called again', async () => {
    const connId = 'conn-preserve'

    // 1. Load databases initially
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(connId)

    // 2. Expand the database node to create category children
    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    await useSchemaStore.getState().loadChildren(connId, dbNodeId)

    // 3. Expand the "Tables" category to load table nodes
    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    ipc.override('list_schema_objects', () => ['users', 'orders'])
    await useSchemaStore.getState().loadChildren(connId, tablesCatId)

    // Mark nodes as expanded
    useSchemaStore.getState().toggleExpand(dbNodeId, connId)
    useSchemaStore.getState().toggleExpand(tablesCatId, connId)

    // Verify children exist before re-calling loadDatabases
    const stateBefore = useSchemaStore.getState().connectionStates[connId]
    expect(Object.keys(stateBefore.nodes)).toEqual(expandedMydbNodeIds())
    expect(stateBefore.expandedNodes.has(dbNodeId)).toBe(true)
    expect(stateBefore.expandedNodes.has(tablesCatId)).toBe(true)
    const tablesNodeId = makeNodeId('table', 'mydb', 'users')
    expect(stateBefore.nodes[tablesNodeId]).toBeDefined()

    // 4. Call loadDatabases again (simulates switching back to this connection)
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(connId)

    // 5. Assert children are preserved
    const stateAfter = useSchemaStore.getState().connectionStates[connId]
    expect(stateAfter.expandedNodes.has(dbNodeId)).toBe(true)
    expect(stateAfter.expandedNodes.has(tablesCatId)).toBe(true)
    // THIS IS THE KEY ASSERTION: child nodes should still exist
    expect(stateAfter.nodes[tablesCatId]).toBeDefined()
    expect(stateAfter.nodes[tablesNodeId]).toBeDefined()
    expect(Object.keys(stateAfter.nodes)).toEqual(expandedMydbNodeIds())
  })
})
