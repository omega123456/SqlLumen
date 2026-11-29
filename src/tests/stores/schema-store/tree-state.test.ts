import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useSchemaStore, makeNodeId } from '../../../stores/schema-store'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { CATEGORY_LABELS, setUpSchemaStoreTest } from './test-helpers'

beforeEach(() => {
  setUpSchemaStoreTest()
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
