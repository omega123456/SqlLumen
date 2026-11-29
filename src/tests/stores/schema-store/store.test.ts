import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useSchemaStore, makeNodeId, SCHEMA_CATEGORIES } from '../../../stores/schema-store'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

const CATEGORY_LABELS = SCHEMA_CATEGORIES.map((category) => category.label)

function expandedMydbNodeIds(): string[] {
  return [
    makeNodeId('database', 'mydb', 'mydb'),
    ...SCHEMA_CATEGORIES.map((category) => makeNodeId('category', 'mydb', category.type)),
    makeNodeId('table', 'mydb', 'users'),
    makeNodeId('table', 'mydb', 'orders'),
  ]
}

beforeEach(() => {
  useSchemaStore.setState({
    connectionStates: {},
  })
})

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

describe('useSchemaStore — initial state', () => {
  it('has correct initial state', () => {
    const state = useSchemaStore.getState()
    expect(state.connectionStates).toEqual({})
  })
})

// ---------------------------------------------------------------------------
// loadDatabases
// ---------------------------------------------------------------------------

describe('useSchemaStore — loadDatabases', () => {
  it('creates database nodes from backend response', async () => {
    ipc.override('list_databases', () => ['db1', 'db2', 'db3'])

    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState).toBeDefined()
    const nodeValues = Object.values(connState.nodes)
    expect(nodeValues.map((node) => node.label)).toEqual(['db1', 'db2', 'db3'])

    const db1Node = requireDefined(
      nodeValues.find((node) => node.label === 'db1'),
      'db1Node'
    )
    expect(db1Node.type).toBe('database')
    expect(db1Node.parentId).toBeNull()
    expect(db1Node.hasChildren).toBe(true)
    expect(db1Node.isLoaded).toBe(false)
  })

  it('calls listDatabases with the correct connectionId', async () => {
    ipc.override('list_databases', () => [])
    await useSchemaStore.getState().loadDatabases('conn-42')
    expect(ipc.calls('list_databases')[0]).toEqual({ connectionId: 'conn-42' })
  })

  it('propagates errors from the backend', async () => {
    ipc.override('list_databases', () => {
      throw new Error('Connection lost')
    })
    await expect(useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)).rejects.toThrow(
      'Connection lost'
    )
  })
})

// ---------------------------------------------------------------------------
// toggleExpand — database node creates category nodes
// ---------------------------------------------------------------------------

describe('useSchemaStore — toggleExpand on database', () => {
  it('creates category child nodes (no backend call)', async () => {
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    // Should NOT call any backend function for categories
    expect(ipc.payloads('list_schema_objects')).toEqual([])

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const children = Object.values(connState.nodes).filter((node) => node.parentId === dbNodeId)

    expect(children.every((child) => child.type === 'category')).toBe(true)
    expect(children.map((child) => child.label)).toEqual(CATEGORY_LABELS)

    // Each category should have metadata
    const tablesCategory = requireDefined(
      children.find((child) => child.label === 'Tables'),
      'tablesCategory'
    )
    expect(tablesCategory.metadata?.categoryType).toBe('table')
    expect(tablesCategory.metadata?.databaseName).toBe('mydb')
    expect(tablesCategory.hasChildren).toBe(true)
    expect(tablesCategory.isLoaded).toBe(false)
  })

  it('adds node to expandedNodes set', async () => {
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState.expandedNodes.has(dbNodeId)).toBe(true)
  })

  it('collapses when toggled again', async () => {
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID) // expand
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID) // collapse

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState.expandedNodes.has(dbNodeId)).toBe(false)
  })

  it('marks database node as loaded after expansion', async () => {
    ipc.override('list_databases', () => ['mydb'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    expect(connState.nodes[dbNodeId].isLoaded).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// toggleExpand — category node triggers backend fetch
// ---------------------------------------------------------------------------

describe('useSchemaStore — toggleExpand on category', () => {
  it('triggers backend fetch and creates object nodes', async () => {
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => ['users', 'orders'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Expand database first
    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    // Now expand the Tables category
    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    useSchemaStore.getState().toggleExpand(tablesCatId, TEST_CONNECTION_ID)

    // Wait for async load to complete
    await vi.waitFor(() => {
      const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(connState.nodes[tablesCatId].isLoaded).toBe(true)
    })

    expect(ipc.payloads('list_schema_objects')[0]).toEqual({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      objectType: 'table',
    })

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const tableNodes = Object.values(connState.nodes).filter(
      (node) => node.parentId === tablesCatId
    )
    expect(tableNodes.map((node) => node.label).sort()).toEqual(['orders', 'users'])
    expect(tableNodes[0].type).toBe('table')
    expect(tableNodes[0].metadata?.databaseName).toBe('mydb')
  })

  it('sets tables as having children, other types as leaf nodes', async () => {
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => ['my_proc'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    const procCatId = makeNodeId('category', 'mydb', 'procedure')
    useSchemaStore.getState().toggleExpand(procCatId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(connState.nodes[procCatId].isLoaded).toBe(true)
    })

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const procNodes = Object.values(connState.nodes).filter((node) => node.parentId === procCatId)
    expect(procNodes).toEqual([expect.objectContaining({ label: 'my_proc', hasChildren: false })])
  })
})

// ---------------------------------------------------------------------------
// loadChildren — table node loads columns
// ---------------------------------------------------------------------------

describe('useSchemaStore — loadChildren for table node', () => {
  it('loads columns from backend', async () => {
    ipc.override('list_databases', () => ['mydb'])
    ipc.override('list_schema_objects', () => ['users'])
    ipc.override('list_columns', () => [
      {
        name: 'id',
        dataType: 'int',
        nullable: false,
        columnKey: 'PRI',
        defaultValue: null,
        extra: '',
        ordinalPosition: 1,
      },
      {
        name: 'email',
        dataType: 'varchar',
        nullable: true,
        columnKey: '',
        defaultValue: null,
        extra: '',
        ordinalPosition: 2,
      },
    ])

    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Expand db → categories, then Tables → tables
    const dbNodeId = makeNodeId('database', 'mydb', 'mydb')
    useSchemaStore.getState().toggleExpand(dbNodeId, TEST_CONNECTION_ID)

    const tablesCatId = makeNodeId('category', 'mydb', 'table')
    useSchemaStore.getState().toggleExpand(tablesCatId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const cs = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(cs.nodes[tablesCatId].isLoaded).toBe(true)
    })

    // Now expand the users table
    const usersNodeId = makeNodeId('table', 'mydb', 'users')
    useSchemaStore.getState().toggleExpand(usersNodeId, TEST_CONNECTION_ID)

    await vi.waitFor(() => {
      const cs = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
      expect(cs.nodes[usersNodeId].isLoaded).toBe(true)
    })

    expect(ipc.payloads('list_columns')[0]).toEqual({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
    })

    const connState = useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]
    const colNodes = Object.values(connState.nodes).filter((node) => node.parentId === usersNodeId)
    expect(colNodes.map((node) => node.label).sort()).toEqual(['email', 'id'])
    expect(colNodes[0].type).toBe('column')
    expect(colNodes[0].hasChildren).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// selectNode
// ---------------------------------------------------------------------------

describe('useSchemaStore — selectNode', () => {
  it('updates selectedNodeId in connection state', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    useSchemaStore.getState().selectNode('some-node-id', TEST_CONNECTION_ID)
    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].selectedNodeId).toBe(
      'some-node-id'
    )
  })

  it('can change selection', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    useSchemaStore.getState().selectNode('node-1', TEST_CONNECTION_ID)
    useSchemaStore.getState().selectNode('node-2', TEST_CONNECTION_ID)
    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].selectedNodeId).toBe(
      'node-2'
    )
  })
})

// ---------------------------------------------------------------------------
// setFilter
// ---------------------------------------------------------------------------

describe('useSchemaStore — setFilter', () => {
  it('updates filterText in connection state', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    useSchemaStore.getState().setFilter('users', TEST_CONNECTION_ID)
    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].filterText).toBe('users')
  })

  it('can clear filter', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    useSchemaStore.getState().setFilter('search', TEST_CONNECTION_ID)
    useSchemaStore.getState().setFilter('', TEST_CONNECTION_ID)
    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID].filterText).toBe('')
  })
})

// ---------------------------------------------------------------------------
// clearConnectionState
// ---------------------------------------------------------------------------

describe('useSchemaStore — clearConnectionState', () => {
  it('removes all state for the connection', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)

    // Verify state exists
    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]).toBeDefined()

    useSchemaStore.getState().clearConnectionState(TEST_CONNECTION_ID)

    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]).toBeUndefined()
  })

  it('does not affect other connections', async () => {
    ipc.override('list_databases', () => ['db1'])
    await useSchemaStore.getState().loadDatabases(TEST_CONNECTION_ID)
    await useSchemaStore.getState().loadDatabases('conn-2')

    useSchemaStore.getState().clearConnectionState(TEST_CONNECTION_ID)

    expect(useSchemaStore.getState().connectionStates[TEST_CONNECTION_ID]).toBeUndefined()
    expect(useSchemaStore.getState().connectionStates['conn-2']).toBeDefined()
  })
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
