import { describe, it, expect } from 'vitest'
import { ipc, expectToast, overrideIpcCommands } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import type { QueryTableEditInfo, TableDataColumnMeta } from '../../../types/schema'
import { makeEditTable, makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { flat, ID_INT_COLUMNS } from '../../helpers/query-test-utils'
import {
  aliceBobExecuteQueryResult,
  flushPendingCallbacks,
  mockJoinAnalyzeResult,
  mockOrderColumns,
  mockOrderPrimaryKey,
  mockPrimaryKey,
  mockTableColumns,
  registerQueryEditStoreSetup,
} from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  CREATED_AT_COLUMN_INDEX,
  EXPRESSION_COUNT_ONLY_ROWS,
  EXPRESSION_COUNT_WITH_NAME_ROWS,
  JOINED_ALIASED_ROWS,
  JOINED_CREATED_AT_ROWS,
  JOINED_SELECT_STAR_ROWS,
  ORDERS_ID_ONLY_ROWS,
  USERS_TABLE_KEY,
} from './edit.fixtures'

registerQueryEditStoreSetup()

describe('useQueryStore — setEditMode column bindings and joins', () => {
  it('enables edit mode for joined SELECT * results when the selected table key is duplicated by another table', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
            { name: 'email', dataType: 'VARCHAR' },
            { name: 'id', dataType: 'INT' },
            { name: 'user_id', dataType: 'INT' },
            { name: 'total', dataType: 'DECIMAL' },
          ],
          rows: JOINED_SELECT_STAR_ROWS,
        }),
      analyze_query_for_edit: () => mockJoinAnalyzeResult,
    })

    await useQueryStore
      .getState()
      .executeQuery(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'SELECT users.*, orders.* FROM users JOIN orders ON users.id = orders.user_id'
      )
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    let tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBe(USERS_TABLE_KEY)

    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state?.rowKey).toEqual({ id: 1 })
    expect(tab.view.edit.state?.originalValues).toMatchObject({
      id: 1,
      name: 'Alice',
      email: 'alice@test.com',
    })
  })

  it('enables edit mode when joined key columns are aliased in the query result', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          columns: [
            { name: 'user_id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
            { name: 'email', dataType: 'VARCHAR' },
            { name: 'order_id', dataType: 'INT' },
            { name: 'total', dataType: 'DECIMAL' },
          ],
          rows: JOINED_ALIASED_ROWS,
        }),
      analyze_query_for_edit: () => mockJoinAnalyzeResult,
    })

    await useQueryStore
      .getState()
      .executeQuery(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'SELECT users.id AS user_id, users.name, users.email, orders.id AS order_id, orders.total FROM users JOIN orders ON users.id = orders.user_id'
      )
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    let tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBe(USERS_TABLE_KEY)

    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state?.rowKey).toEqual({ id: 1 })
    expect(tab.view.edit.state?.originalValues).toMatchObject({
      id: 1,
      name: 'Alice',
      email: 'alice@test.com',
    })
  })

  it('does not warn about ambiguous non-key columns when explicit bindings disambiguate the selected table column', async () => {
    const createdAtCol = makeTableColumnMeta({ name: 'created_at', dataType: 'DATETIME' })
    const usersWithCreatedAt: TableDataColumnMeta[] = [...mockTableColumns, createdAtCol]
    const ordersWithCreatedAt: TableDataColumnMeta[] = [...mockOrderColumns, createdAtCol]
    const analyzeResultWithCreatedAt: QueryTableEditInfo[] = [
      makeEditTable({
        database: TEST_DATABASE,
        table: 'users',
        columns: usersWithCreatedAt,
        primaryKey: mockPrimaryKey,
      }),
      makeEditTable({
        database: TEST_DATABASE,
        table: 'orders',
        columns: ordersWithCreatedAt,
        primaryKey: mockOrderPrimaryKey,
      }),
    ]

    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
            { name: 'created_at', dataType: 'DATETIME' },
            { name: 'id', dataType: 'INT' },
            { name: 'created_at', dataType: 'DATETIME' },
          ],
          rows: JOINED_CREATED_AT_ROWS,
        }),
      analyze_query_for_edit: () => analyzeResultWithCreatedAt,
    })

    await useQueryStore
      .getState()
      .executeQuery(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'SELECT users.id, users.name, users.created_at, orders.id, orders.created_at FROM users JOIN orders ON users.id = orders.user_id'
      )
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(tab.view.editTarget.editableColumns.get(CREATED_AT_COLUMN_INDEX)).toBe(true)

    const warnings = useToastStore
      .getState()
      .toasts.filter(
        (toast) => toast.variant === 'warning' && toast.message?.includes('created_at')
      )
    expect(warnings).toEqual([])
  })

  it('does not enable edit mode when only another joined table contributes the key column name', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({ columns: ID_INT_COLUMNS, rows: ORDERS_ID_ONLY_ROWS }),
      analyze_query_for_edit: () => mockJoinAnalyzeResult,
    })

    await useQueryStore
      .getState()
      .executeQuery(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'SELECT orders.id FROM users JOIN orders ON users.id = orders.user_id'
      )
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.editTarget.bindings.size).toBe(0)
  })

  it('does not enable edit mode when an expression aliases itself to a key column name', async () => {
    ipc.override('execute_query', () =>
      aliceBobExecuteQueryResult({
        columns: [
          { name: 'id', dataType: 'BIGINT' },
          { name: 'name', dataType: 'VARCHAR' },
        ],
        rows: EXPRESSION_COUNT_WITH_NAME_ROWS,
      })
    )

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT COUNT(*) AS id, users.name FROM users')
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.editTarget.bindings.size).toBe(0)
    await expectToast('error', 'unique key columns')
  })

  it('does not enable edit mode for single-table expression aliases that mimic key columns', async () => {
    ipc.override('execute_query', () =>
      aliceBobExecuteQueryResult({
        columns: [{ name: 'id', dataType: 'BIGINT' }],
        rows: EXPRESSION_COUNT_ONLY_ROWS,
      })
    )

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT COUNT(*) AS id FROM users')
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.editTarget.bindings.size).toBe(0)
  })

  it('does not enable edit mode for expression aliases without AS that mimic key columns', async () => {
    ipc.override('execute_query', () =>
      aliceBobExecuteQueryResult({
        columns: [{ name: 'id', dataType: 'BIGINT' }],
        rows: EXPRESSION_COUNT_ONLY_ROWS,
      })
    )

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT id + 1 id FROM users')
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.editTarget.bindings.size).toBe(0)
  })

  it('does not enable edit mode for unresolved wildcard subquery projections', async () => {
    ipc.override('execute_query', () =>
      aliceBobExecuteQueryResult({
        columns: [
          { name: 'id', dataType: 'BIGINT' },
          { name: 'name', dataType: 'VARCHAR' },
        ],
        rows: EXPRESSION_COUNT_WITH_NAME_ROWS,
      })
    )

    await useQueryStore
      .getState()
      .executeQuery(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'SELECT x.* FROM (SELECT COUNT(*) AS id, MAX(name) AS name FROM users) x'
      )
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.editTarget.bindings.size).toBe(0)
  })

  it('enables joined edit mode on the first attempt without waiting for background analysis', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
            { name: 'email', dataType: 'VARCHAR' },
            { name: 'id', dataType: 'INT' },
            { name: 'user_id', dataType: 'INT' },
            { name: 'total', dataType: 'DECIMAL' },
          ],
          rows: JOINED_SELECT_STAR_ROWS,
        }),
      analyze_query_for_edit: () => mockJoinAnalyzeResult,
    })

    await useQueryStore
      .getState()
      .executeQuery(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'SELECT users.*, orders.* FROM users JOIN orders ON users.id = orders.user_id'
      )

    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    expect(flat(TEST_TAB_ID).view.editTarget.tableName).toBe(USERS_TABLE_KEY)
  })
})
