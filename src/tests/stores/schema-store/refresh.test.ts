import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useSchemaStore, makeNodeId } from '../../../stores/schema-store'
import { ipc } from '../../ipc-mock'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { CATEGORY_LABELS, setUpSchemaStoreTest } from './test-helpers'

beforeEach(() => {
  setUpSchemaStoreTest()
})

// ---------------------------------------------------------------------------
// refreshAll
// ---------------------------------------------------------------------------

describe('useSchemaStore — refreshAll', () => {
  it('resets and reloads database list', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    ipc.override('list_databases', () => ['db1', 'db2'])
    await useSchemaStore.getState().refreshAll(TEST_CONNECTION_ID)

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const nodes = Object.values(connState.nodes)
    expect(nodes.map((node) => node.label).sort()).toEqual(['db1', 'db2'])
  })

  it('preserves filterText and selectedNodeId on refresh', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Set filter and selection
    useSchemaStore.getState().setFilter('my-filter', TEST_CONNECTION_ID)
    useSchemaStore.getState().selectNode('some-node', TEST_CONNECTION_ID)

    ipc.override('list_databases', () => ['db1', 'db2'])
    await useSchemaStore.getState().refreshAll(TEST_CONNECTION_ID)

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState.filterText).toBe('my-filter')
    expect(connState.selectedNodeId).toBe('some-node')
  })

  it('increments loadGeneration on refresh', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const genBefore = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].loadGeneration

    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().refreshAll(TEST_CONNECTION_ID)

    const genAfter = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].loadGeneration
    expect(genAfter).toBeGreaterThan(genBefore)
  })

  it('fires backend metadata cache invalidation after refresh', async () => {
    ipc.override('list_databases', () => ['db1'])

    await useSchemaStore.getState().refreshAll(TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      expect(ipc.calls('invalidate_metadata_cache')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
    })
  })
})

// ---------------------------------------------------------------------------
// refreshDatabase
// ---------------------------------------------------------------------------

describe('useSchemaStore — refreshDatabase', () => {
  it('resets a specific database subtree and re-fetches categories if expanded', async () => {
    ipc.override('list_databases', () => ['db1', 'db2'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Expand db1
    const db1Id = makeNodeId('database', 'db1', 'db1')
    useSchemaStore.getState().toggleExpand(db1Id, TEST_CONNECTION_ID)

    // db1 should have category children
    let connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const childrenBefore = Object.values(connState.nodes).filter((node) => node.parentId === db1Id)
    expect(childrenBefore.map((node) => node.label)).toEqual(CATEGORY_LABELS)

    // Refresh db1 — should keep it expanded and re-create categories
    await useSchemaStore.getState().refreshDatabase(TEST_CONNECTION_ID, 'db1')

    connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    // Database node is re-loaded with fresh category nodes
    expect(connState.nodes[db1Id].isLoaded).toBe(true) // re-loaded after refresh
    expect(connState.expandedNodes.has(db1Id)).toBe(true) // stays expanded
    const childrenAfter = Object.values(connState.nodes).filter((node) => node.parentId === db1Id)
    expect(childrenAfter.map((node) => node.label)).toEqual(CATEGORY_LABELS)

    // db2 node should still exist
    const db2Id = makeNodeId('database', 'db2', 'db2')
    expect(connState.nodes[db2Id]).toBeDefined()
  })

  it('does not re-fetch children if database was collapsed', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Do NOT expand db1
    const db1Id = makeNodeId('database', 'db1', 'db1')

    await useSchemaStore.getState().refreshDatabase(TEST_CONNECTION_ID, 'db1')

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState.nodes[db1Id].isLoaded).toBe(false) // stays unloaded
    const children = Object.values(connState.nodes).filter((node) => node.parentId === db1Id)
    expect(children).toEqual([]) // no children since it was never expanded
  })

  it('clears selectedNodeId when the selected node is removed', async () => {
    ipc.override('list_databases', () => ['db1'])
    ipc.override('list_schema_objects', () => ['users'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Expand db1 and its Tables category
    const db1Id = makeNodeId('database', 'db1', 'db1')
    useSchemaStore.getState().toggleExpand(db1Id, TEST_CONNECTION_ID)

    const tablesCatId = makeNodeId('category', 'db1', 'table')
    useSchemaStore.getState().toggleExpand(tablesCatId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const cs = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(cs.nodes[tablesCatId].isLoaded).toBe(true)
    })

    // Select the "users" table node
    const usersNodeId = makeNodeId('table', 'db1', 'users')
    useSchemaStore.getState().selectNode(usersNodeId, TEST_CONNECTION_ID)
    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].selectedNodeId).toBe(
      usersNodeId
    )

    // Refresh the database — removes all children including the selected node
    await useSchemaStore.getState().refreshDatabase(TEST_CONNECTION_ID, 'db1')

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    // "users" table node was removed; selectedNodeId should be cleared
    expect(connState.selectedNodeId).toBeNull()
  })

  it('preserves selectedNodeId when the selected node still exists', async () => {
    ipc.override('list_databases', () => ['db1', 'db2'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Select db2 node (which is NOT under db1)
    const db2Id = makeNodeId('database', 'db2', 'db2')
    useSchemaStore.getState().selectNode(db2Id, TEST_CONNECTION_ID)

    // Refresh db1 — db2 should still exist
    await useSchemaStore.getState().refreshDatabase(TEST_CONNECTION_ID, 'db1')

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState.selectedNodeId).toBe(db2Id)
  })

  it('increments loadGeneration on refreshDatabase', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const genBefore = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].loadGeneration

    await useSchemaStore.getState().refreshDatabase(TEST_CONNECTION_ID, 'db1')

    const genAfter = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].loadGeneration
    expect(genAfter).toBeGreaterThan(genBefore)
  })
})

// ---------------------------------------------------------------------------
// refreshCategory
// ---------------------------------------------------------------------------

describe('useSchemaStore — refreshCategory', () => {
  it('resets only the specified category and re-fetches its children', async () => {
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => ['users', 'orders'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Expand database → categories
    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    // Expand Tables category
    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    useSchemaStore.getState().toggleExpand(tablesCatId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const cs = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(cs.nodes[tablesCatId].isLoaded).toBe(true)
    })

    // Verify we have 2 table nodes
    let connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    let tableNodes = Object.values(connState.nodes).filter((node) => node.parentId === tablesCatId)
    expect(tableNodes.map((node) => node.label).sort()).toEqual(['orders', 'users'])

    // Now refresh with different data
    ipc.override('list_schema_objects', () => ['users', 'orders', 'products'])
    await useSchemaStore.getState().refreshCategory(TEST_CONNECTION_ID, 'mydb', 'table')

    connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    tableNodes = Object.values(connState.nodes).filter((node) => node.parentId === tablesCatId)
    expect(tableNodes.map((node) => node.label).sort()).toEqual(['orders', 'products', 'users'])
  })

  it('does not affect other categories', async () => {
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => ['my_view'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Expand database → categories
    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    // Expand Views category
    const viewsCatId = makeNodeId('category', 'mydb', 'view')
    useSchemaStore.getState().toggleExpand(viewsCatId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const cs = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(cs.nodes[viewsCatId].isLoaded).toBe(true)
    })

    // Now refresh Tables category — Views should be untouched
    ipc.override('list_schema_objects', () => ['users'])
    await useSchemaStore.getState().refreshCategory(TEST_CONNECTION_ID, 'mydb', 'table')

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    // Views category should still be loaded
    expect(connState.nodes[viewsCatId].isLoaded).toBe(true)
    const viewNodes = Object.values(connState.nodes).filter((node) => node.parentId === viewsCatId)
    expect(viewNodes.map((node) => node.label)).toEqual(['my_view'])
  })

  it('clears selectedNodeId when the selected node is removed by category refresh', async () => {
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => ['users'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    useSchemaStore.getState().toggleExpand(tablesCatId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const cs = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(cs.nodes[tablesCatId].isLoaded).toBe(true)
    })

    // Select the table node
    const usersNodeId = makeNodeId('table', 'mydb', 'users')
    useSchemaStore.getState().selectNode(usersNodeId, TEST_CONNECTION_ID)

    // Refresh category — table is removed and re-created, but selectedNodeId should clear
    // because the old node reference is removed before the re-fetch
    ipc.override('list_schema_objects', () => [])
    await useSchemaStore.getState().refreshCategory(TEST_CONNECTION_ID, 'mydb', 'table')

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState.selectedNodeId).toBeNull()
  })

  it('increments loadGeneration on refreshCategory', async () => {
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => ['users'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    useSchemaStore.getState().toggleExpand(tablesCatId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const cs = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(cs.nodes[tablesCatId].isLoaded).toBe(true)
    })

    const genBefore = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].loadGeneration

    ipc.override('list_schema_objects', () => ['users'])
    await useSchemaStore.getState().refreshCategory(TEST_CONNECTION_ID, 'mydb', 'table')

    const genAfter = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].loadGeneration
    expect(genAfter).toBeGreaterThan(genBefore)
  })
})
