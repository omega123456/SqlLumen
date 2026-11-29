import { describe, it, expect, beforeEach } from 'vitest'
import { ipc, expectToast, overrideIpcCommands } from '../../ipc-mock'
import {
  useQueryStore,
  isEditableSelectSql,
  activeQuerySurfaceRef,
  querySurfaceRef,
  type SingleResultState,
} from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import { retryViewChange, retryWindow } from '../../../stores/data-view/view-actions'
import type { QueryTableEditInfo, TableDataColumnMeta } from '../../../types/schema'
import {
  makeEditTable,
  makePrimaryKey,
  makeTableColumnMeta,
} from '../../helpers/column-meta-fixtures'
import { silenceConsole } from '../../helpers/console-test-utils'
import {
  flat,
  ID_INT_COLUMNS,
  makeTabState,
  rowsOf,
  windowedItem,
  windowedResponse,
  withRows,
} from '../../helpers/query-test-utils'
import { act } from '@testing-library/react'
import {
  getResultSurface,
  requestVisibleRange,
  seedResultWindow,
} from '../../../lib/result-window-cache'
import {
  aliceBobExecuteQueryResult,
  beginEditingFirstRow,
  executeAndAnalyze,
  flushPendingCallbacks,
  mockAnalyzeResult,
  mockJoinAnalyzeResult,
  mockOrderColumns,
  mockOrderPrimaryKey,
  mockPrimaryKey,
  mockTableColumns,
  registerQueryEditStoreSetup,
  resultWith,
} from '../../helpers/query-store-fixtures'
import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  AMBIGUOUS_PK_ROWS,
  CHANGE_ROW_LIMIT_VALUE,
  CLONE_INSERTED_ROW_ID,
  CREATED_AT_COLUMN_INDEX,
  DML_AFFECTED_ROWS,
  DML_EXECUTION_TIME_MS,
  EXPECTED_PATCHED_WINDOW_ROWS,
  EXPRESSION_COUNT_ONLY_ROWS,
  EXPRESSION_COUNT_WITH_NAME_ROWS,
  FLUSH_MICROTASK_TICKS,
  JOINED_ALIASED_ROWS,
  JOINED_CREATED_AT_ROWS,
  JOINED_SELECT_STAR_ROWS,
  LARGE_VIEW_ROW_COUNT,
  ORDERS_ID_ONLY_ROWS,
  OUT_OF_RANGE_RESULT_INDEX,
  PEOPLE_BASE_INDICES_ALL,
  PEOPLE_CHARLIE_BASE_INDICES,
  PEOPLE_CHARLIE_ONLY_ROWS,
  PEOPLE_COLUMNS,
  PEOPLE_DESC_AFTER_TOMBSTONE_ROWS,
  PEOPLE_FILTER_A,
  PEOPLE_FILTERED_BASE_INDICES,
  PEOPLE_FILTERED_ROW_COUNT,
  PEOPLE_FILTERED_ROWS,
  PEOPLE_REVERSED_BASE_INDICES,
  PEOPLE_REVERSED_ROWS,
  PEOPLE_ROWS,
  PEOPLE_SERVER_MOVED_WINDOW,
  PEOPLE_TOMBSTONE_WINDOW,
  PEOPLE_TOTAL_ROWS,
  RERUN_WINDOW_BASE_INDICES,
  RERUN_WINDOW_ROWS,
  ROW_LIMIT_10,
  ROW_LIMIT_25,
  ROW_LIMIT_50,
  SEEDED_SORTED_BASE_INDICES,
  SEEDED_SORTED_WINDOW_ROWS,
  STALE_REPLACEMENT_VIEW_VERSION,
  UNLOADED_VISIBLE_RANGE,
  USERS_TABLE_KEY,
  VIEW_VERSION_2,
  VIEW_VERSION_3,
  VIEW_VERSION_4,
  WINDOWED_COLUMNS,
  WINDOWED_EXPECTED_SPEC,
  WINDOWED_FILTERS,
  WINDOWED_INITIAL_VIEW_VERSION,
  WINDOWED_ROWS_AFTER_INSERT,
  WINDOWED_TAB_ID,
  WINDOWED_TOTAL_ROWS,
  WINDOWED_VIEW_ROW_COUNT,
  peopleViewResponse,
} from './edit.fixtures'

registerQueryEditStoreSetup()

// ---------------------------------------------------------------------------
// setEditMode
// ---------------------------------------------------------------------------

describe('useQueryStore — setEditMode', () => {
  it('enables edit mode for a valid table', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'testdb.users')

    const result = flat(TEST_TAB_ID)
    expect(result.view.editTarget.tableName).toBe('testdb.users')
    expect(result.view.editTarget.editableColumns.size).toBeGreaterThan(0)
    expect(result.view.slot.connectionId).toBe(TEST_CONNECTION_ID)
    expect(result.view.edit.state).toBeNull()
  })

  it('maps single-column foreign keys into editForeignKeys when enabling edit mode', async () => {
    const analyzeWithForeignKeys: QueryTableEditInfo[] = [
      {
        ...mockAnalyzeResult[0],
        foreignKeys: [
          {
            name: 'fk_users_email',
            columnName: 'email',
            referencedDatabase: TEST_DATABASE,
            referencedTable: 'accounts',
            referencedColumn: 'id',
            onDelete: 'CASCADE',
            onUpdate: 'CASCADE',
          },
        ],
      },
    ]

    ipc.override('analyze_query_for_edit', () => analyzeWithForeignKeys)

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'testdb.users')

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.foreignKeys).toEqual([
      {
        columnName: 'email',
        referencedDatabase: TEST_DATABASE,
        referencedTable: 'accounts',
        referencedColumn: 'id',
        constraintName: 'fk_users_email',
      },
    ])
  })

  it('disables edit mode when tableName is null', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'testdb.users')
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), null)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.editTarget.editableColumns.size).toBe(0)
    expect(tab.view.editTarget.bindings.size).toBe(0)
    expect(tab.view.editTarget.boundIndexByName.size).toBe(0)
  })

  it('shows error toast when table metadata is not available', async () => {
    overrideIpcCommands({
      execute_query: () => aliceBobExecuteQueryResult({ columns: ID_INT_COLUMNS, rows: [[1]] }),
      analyze_query_for_edit: () => [],
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT 1')
    await flushPendingCallbacks()
    await useQueryStore
      .getState()
      .setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'somedb.nonexistent')

    expect(flat(TEST_TAB_ID).view.editTarget.tableName).toBeNull()
    await expectToast('error', 'nonexistent')
  })

  it('shows error toast when PK columns are missing from result', async () => {
    ipc.override('execute_query', () =>
      aliceBobExecuteQueryResult({
        columns: [{ name: 'name', dataType: 'VARCHAR' }],
        rows: [['Alice']],
      })
    )

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT name FROM users')
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'testdb.users')

    expect(flat(TEST_TAB_ID).view.editTarget.tableName).toBeNull()
    await expectToast('error', 'unique key columns')
  })

  it('shows error toast when PK columns are ambiguous', async () => {
    ipc.override('execute_query', () =>
      aliceBobExecuteQueryResult({
        columns: [
          { name: 'id', dataType: 'INT' },
          { name: 'name', dataType: 'VARCHAR' },
          { name: 'id', dataType: 'INT' },
        ],
        rows: AMBIGUOUS_PK_ROWS,
      })
    )

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM users JOIN orders')
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    expect(flat(TEST_TAB_ID).view.editTarget.tableName).toBeNull()

    const errorToasts = useToastStore.getState().toasts.filter((toast) => toast.variant === 'error')
    expect(errorToasts).toEqual([expect.objectContaining({ variant: 'error' })])
  })

  it('shows warning toast for ambiguous non-key columns but enables editing', async () => {
    ipc.override('execute_query', () =>
      aliceBobExecuteQueryResult({
        columns: [
          { name: 'id', dataType: 'INT' },
          { name: 'name', dataType: 'VARCHAR' },
          { name: 'name', dataType: 'VARCHAR' },
        ],
        rows: [[1, 'Alice', 'Bob']],
      })
    )

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'testdb.users')

    expect(flat(TEST_TAB_ID).view.editTarget.tableName).toBe('testdb.users')
    await expectToast('warning', 'ambiguous')
  })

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

  it('uses cached metadata on second call', async () => {
    let analyzeCallCount = 0
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
          ],
          rows: [[1, 'Alice']],
        }),
      analyze_query_for_edit: () => {
        analyzeCallCount++
        return mockAnalyzeResult
      },
    })

    await executeAndAnalyze()
    const countBefore = analyzeCallCount

    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    const countAfterFirst = analyzeCallCount

    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), null)
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    const countAfterSecond = analyzeCallCount

    expect(countAfterSecond).toBe(countAfterFirst)
    expect(countAfterFirst).toBe(countBefore)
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

  it('shows error toast when no primary key exists', async () => {
    const noPkResult: QueryTableEditInfo[] = [
      makeEditTable({
        database: TEST_DATABASE,
        table: 'users',
        columns: mockTableColumns,
        primaryKey: null,
      }),
    ]

    overrideIpcCommands({
      execute_query: () => aliceBobExecuteQueryResult({ columns: ID_INT_COLUMNS, rows: [[1]] }),
      analyze_query_for_edit: () => noPkResult,
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'testdb.users')

    expect(flat(TEST_TAB_ID).view.editTarget.tableName).toBeNull()
    await expectToast('error', 'no primary')
  })
})

describe('useQueryStore — clearEditState', () => {
  it('resets all edit-related fields to defaults', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Changed' })

    useQueryStore.getState().clearEditState(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.editTarget.editableColumns.size).toBe(0)
    expect(tab.view.editTarget.tables).toEqual({})
    expect(tab.isAnalyzingQuery).toBe(false)
    expect(tab.view.edit.saveError).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
  })

  it('is called when executeQuery runs', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Changed' })

    expect(flat(TEST_TAB_ID).view.editTarget.tableName).toBe('testdb.users')

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT 1')
    await flushPendingCallbacks()

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.editTarget.tableName).toBeNull()
    expect(tab.view.edit.state).toBeNull()
  })
})

describe('useQueryStore — executeQuery background analysis', () => {
  it('populates editTableMetadata after successful query with columns', async () => {
    await executeAndAnalyze()

    const tab = flat(TEST_TAB_ID)
    const tables = Object.values(tab.view.editTarget.tables)
    expect(tables.map((table) => table.table)).toEqual(['users'])
    expect(tab.view.editTarget.tables[USERS_TABLE_KEY]).toBeDefined()
    expect(tab.isAnalyzingQuery).toBe(false)
  })

  it('does not analyze for DML results (no columns)', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-dml',
          columns: [],
          rows: [],
          executionTimeMs: DML_EXECUTION_TIME_MS,
          affectedRows: DML_AFFECTED_ROWS,
        }),
      analyze_query_for_edit: () => {
        throw new Error('Should not be called for DML')
      },
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'DELETE FROM users')
    await flushPendingCallbacks()

    expect(Object.keys(flat(TEST_TAB_ID).view.editTarget.tables)).toEqual([])
  })

  it('handles analysis failure gracefully', async () => {
    const consoleSpy = silenceConsole('error')
    overrideIpcCommands({
      execute_query: () => aliceBobExecuteQueryResult({ columns: ID_INT_COLUMNS, rows: [[1]] }),
      analyze_query_for_edit: () => {
        throw new Error('Analysis failed')
      },
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT 1')
    await flushPendingCallbacks()

    expect(consoleSpy).not.toHaveBeenCalled()

    const tab = flat(TEST_TAB_ID)
    expect(tab.isAnalyzingQuery).toBe(false)
    expect(Object.keys(tab.view.editTarget.tables)).toEqual([])
    expect(tab.resultStatus).toBe('success')
  })

  it('does not analyze for SHOW/DESCRIBE/EXPLAIN even when columns are returned', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-show',
          columns: [{ name: 'Tables_in_db', dataType: 'VARCHAR' }],
          rows: [['users'], ['orders'], ['products']],
          executionTimeMs: DML_EXECUTION_TIME_MS,
        }),
      analyze_query_for_edit: () => {
        throw new Error('Should not be called for SHOW')
      },
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SHOW TABLES')
    await flushPendingCallbacks()

    const tab = flat(TEST_TAB_ID)
    expect(Object.keys(tab.view.editTarget.tables)).toEqual([])
    expect(tab.isAnalyzingQuery).toBe(false)
    expect(tab.resultStatus).toBe('success')
  })

  it('discards stale analysis when queryId has changed', async () => {
    const analysisResolvers: Array<(tables: unknown[]) => void> = []
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-' + Math.random(),
          columns: ID_INT_COLUMNS,
          rows: [[1]],
        }),
      analyze_query_for_edit: () =>
        new Promise((resolve) => {
          analysisResolvers.push(resolve)
        }),
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM users')
    const [resolveFirstAnalysis] = analysisResolvers

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM orders')

    resolveFirstAnalysis(mockAnalyzeResult)
    await flushPendingCallbacks()

    expect(Object.keys(flat(TEST_TAB_ID).view.editTarget.tables)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// getTabState — new defaults
// ---------------------------------------------------------------------------

describe('useQueryStore — getTabState default edit fields', () => {
  it('returns default edit fields for unknown tab', () => {
    const state = flat('unknown')
    expect(state.view.editTarget.tableName).toBeNull()
    expect(state.view.editTarget.tables).toEqual({})
    expect(state.view.edit.state).toBeNull()
    expect(state.isAnalyzingQuery).toBe(false)
    expect(state.view.editTarget.editableColumns).toBeInstanceOf(Map)
    expect(state.view.editTarget.editableColumns.size).toBe(0)
    expect(state.view.prompts.pendingNavigation).toBeNull()
    expect(state.view.edit.saveError).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// isEditableSelectSql
// ---------------------------------------------------------------------------

describe('isEditableSelectSql', () => {
  it('returns true for SELECT queries', () => {
    expect(isEditableSelectSql('SELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('  select id from t')).toBe(true)
    expect(isEditableSelectSql('SELECT 1')).toBe(true)
  })

  it('returns true for WITH (CTE) queries', () => {
    expect(isEditableSelectSql('WITH cte AS (SELECT 1) SELECT * FROM cte')).toBe(true)
    expect(isEditableSelectSql('  with RECURSIVE cte AS (...) SELECT ...')).toBe(true)
  })

  it('returns false for SHOW/DESCRIBE/EXPLAIN', () => {
    expect(isEditableSelectSql('SHOW TABLES')).toBe(false)
    expect(isEditableSelectSql('DESCRIBE users')).toBe(false)
    expect(isEditableSelectSql('DESC users')).toBe(false)
    expect(isEditableSelectSql('EXPLAIN SELECT * FROM users')).toBe(false)
  })

  it('returns false for DML/DDL', () => {
    expect(isEditableSelectSql('INSERT INTO users VALUES (1)')).toBe(false)
    expect(isEditableSelectSql('UPDATE users SET name = "foo"')).toBe(false)
    expect(isEditableSelectSql('DELETE FROM users')).toBe(false)
    expect(isEditableSelectSql('CREATE TABLE t (id INT)')).toBe(false)
    expect(isEditableSelectSql('DROP TABLE t')).toBe(false)
  })

  it('returns false for null/empty', () => {
    expect(isEditableSelectSql(null)).toBe(false)
    expect(isEditableSelectSql('')).toBe(false)
    expect(isEditableSelectSql('  ')).toBe(false)
  })

  it('returns true for SELECT with leading block comments', () => {
    expect(isEditableSelectSql('/* note */ SELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('/* a */ /* b */ SELECT 1')).toBe(true)
    expect(isEditableSelectSql('  /* spaced */ SELECT id FROM t')).toBe(true)
  })

  it('returns true for SELECT with leading line comments (-- style)', () => {
    expect(isEditableSelectSql('-- comment\nSELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('-- a\n-- b\nSELECT 1')).toBe(true)
  })

  it('returns true for SELECT with leading # comments', () => {
    expect(isEditableSelectSql('# comment\nSELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('# a\n# b\nSELECT 1')).toBe(true)
  })

  it('returns true for SELECT with mixed leading comments', () => {
    expect(isEditableSelectSql('/* block */ -- line\nSELECT 1')).toBe(true)
    expect(isEditableSelectSql('-- line\n/* block */ SELECT 1')).toBe(true)
    expect(isEditableSelectSql('# hash\n/* block */ SELECT 1')).toBe(true)
  })

  it('returns true for SELECT with nested block comments', () => {
    expect(isEditableSelectSql('/* outer /* inner */ still outer */ SELECT 1')).toBe(true)
  })

  it('returns false for non-SELECT with leading comments', () => {
    expect(isEditableSelectSql('/* note */ SHOW TABLES')).toBe(false)
    expect(isEditableSelectSql('-- comment\nINSERT INTO t VALUES (1)')).toBe(false)
    expect(isEditableSelectSql('# hash\nUPDATE t SET x = 1')).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// changeRowLimit — clears edit state before re-execution
// ---------------------------------------------------------------------------

describe('useQueryStore — changeRowLimit clears edit state', () => {
  it('clears edit mode, editableColumnMap, editTableMetadata, editState, and editingRowIndex', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Changed')

    const before = flat(TEST_TAB_ID)
    expect(before.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(before.view.edit.state).not.toBeNull()
    expect(before.view.editTarget.editableColumns.size).toBeGreaterThan(0)
    expect(Object.keys(before.view.editTarget.tables)).toEqual([USERS_TABLE_KEY])
    expect(before.view.edit.rowIndex).toBe(0)

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, CHANGE_ROW_LIMIT_VALUE)
    await flushPendingCallbacks()

    const after = flat(TEST_TAB_ID)
    expect(after.view.editTarget.tableName).toBeNull()
    expect(after.view.edit.state).toBeNull()
    expect(after.view.editTarget.editableColumns.size).toBe(0)
    expect(after.view.editTarget.bindings.size).toBe(0)
    expect(after.view.editTarget.boundIndexByName.size).toBe(0)
    expect(after.view.edit.rowIndex).toBeNull()
    expect(after.resultStatus).toBe('success')
  })
})

describe('useQueryStore — sortResults sort-clear clears edit state', () => {
  it('clearing a sort keeps edit mode but drops the editing row (no re-run)', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Changed')

    const before = flat(TEST_TAB_ID)
    expect(before.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(before.view.edit.state).not.toBeNull()

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: null })
    await flushPendingCallbacks()

    const after = flat(TEST_TAB_ID)
    expect(after.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(after.view.editTarget.editableColumns.size).toBeGreaterThan(0)
    expect(after.view.edit.state).toBeNull()
    expect(after.view.edit.rowIndex).toBeNull()
    expect(after.view.edit.baseIndex).toBeNull()
    expect(after.resultStatus).toBe('success')
    expect(ipc.payloads('execute_query')).toEqual([expect.objectContaining({ tabId: TEST_TAB_ID })])
  })

  it('does not clear edit state for normal sort (asc/desc)', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'asc' })

    const after = flat(TEST_TAB_ID)
    expect(after.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(after.view.editTarget.editableColumns.size).toBeGreaterThan(0)
  })
})

describe('result view filter and sort', () => {
  const TAB = TEST_TAB_ID
  const CONN = TEST_CONNECTION_ID

  interface Pending {
    args: Record<string, unknown>
    resolve: (value: unknown) => void
    reject: (error: Error) => void
  }

  function deferSetResultView(): Pending[] {
    const pending: Pending[] = []
    ipc.overridePayload(
      'set_result_view',
      (args) =>
        new Promise((resolve, reject) => {
          pending.push({ args: args ?? {}, resolve: resolve, reject: reject })
        })
    )
    return pending
  }

  function result() {
    return useQueryStore.getState().tabs[TAB].results[0]
  }

  async function flush() {
    for (let tick = 0; tick < FLUSH_MICROTASK_TICKS; tick++) await Promise.resolve()
  }

  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TAB]: makeTabState({
            connectionId: CONN,
            status: 'success',
            view: {
              slot: { columns: PEOPLE_COLUMNS, queryId: 'q-1', viewVersion: 1 },
              selection: { rowIndex: 1 },
            },
            rows: PEOPLE_ROWS,
            lastExecutedSql: 'SELECT * FROM people',
            checkedRowIndices: [0],
          }),
        },
      })
    })
  })

  describe('applyQueryFilters', () => {
    it('sends the whole view spec with the latest known version and paints the first window', async () => {
      ipc.override('set_result_view', () =>
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
      )

      await act(async () => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
        expect(result().view.spec.applying).toBe('filter')
        await flush()
      })

      expect(ipc.payloads('set_result_view')).toEqual([
        {
          connectionId: CONN,
          tabId: TAB,
          resultIndex: 0,
          queryId: 'q-1',
          baseViewVersion: 1,
          viewSpec: { sort: null, filters: PEOPLE_FILTER_A },
        },
      ])
      const painted = result()
      expect(painted.view.spec.applying).not.toBe('filter')
      expect(painted.view.spec.filters).toEqual(PEOPLE_FILTER_A)
      expect(painted.view.slot.viewVersion).toBe(VIEW_VERSION_2)
      expect(painted.view.slot.viewRowCount).toBe(PEOPLE_FILTERED_ROW_COUNT)
      expect(painted.view.slot.totalRows).toBe(PEOPLE_TOTAL_ROWS)
      expect(rowsOf(TAB)).toEqual(PEOPLE_FILTERED_ROWS)
      expect(painted.view.checked.ranges).toEqual([])
      expect(painted.view.checked.viewVersion).toBe(VIEW_VERSION_2)
      expect(painted.view.selection.rowIndex).toBeNull()
      expect(ipc.payloads('execute_query')).toEqual([])
    })

    it('keeps the current sort when filtering', async () => {
      act(() => {
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...state.tabs[TAB],
              results: [
                resultWith(
                  {
                    view: { spec: { sort: { column: 'name', direction: 'desc' } } },
                  },
                  result()
                ),
              ],
            },
          },
        }))
      })
      ipc.override('set_result_view', () =>
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_CHARLIE_ONLY_ROWS, PEOPLE_CHARLIE_BASE_INDICES)
      )

      await act(async () => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
        await flush()
      })

      expect(ipc.payloads('set_result_view')).toEqual([
        expect.objectContaining({
          viewSpec: { sort: { column: 'name', direction: 'desc' }, filters: PEOPLE_FILTER_A },
        }),
      ])
      expect(result().view.spec.sort?.column).toBe('name')
    })

    it('clearing filters restores the unfiltered view in Rust without a re-run', async () => {
      ipc.override('set_result_view', () =>
        peopleViewResponse(VIEW_VERSION_3, PEOPLE_ROWS, PEOPLE_BASE_INDICES_ALL)
      )

      await act(async () => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), [])
        await flush()
      })

      expect(ipc.payloads('set_result_view')).toEqual([
        expect.objectContaining({
          viewSpec: { sort: null, filters: [] },
        }),
      ])
      expect(result().view.spec.filters).toEqual([])
      expect(rowsOf(TAB)).toEqual(PEOPLE_ROWS)
      expect(ipc.payloads('execute_query')).toEqual([])
      expect(ipc.payloads('reexecute_single_result')).toEqual([])
    })

    it('ignores an out-of-range result index', () => {
      useQueryStore
        .getState()
        .applyQueryFilters(querySurfaceRef(TAB, OUT_OF_RANGE_RESULT_INDEX), PEOPLE_FILTER_A)
      useQueryStore.getState().applyQueryFilters(querySurfaceRef('missing', 0), PEOPLE_FILTER_A)
      expect(ipc.payloads('set_result_view')).toEqual([])
    })
  })

  describe('sortResults', () => {
    it('shows the sorting overlay while the view request is pending', async () => {
      const pending = deferSetResultView()
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
      })
      expect(result().view.spec.applying).toBe('sort')
      await act(async () => {
        pending[0].resolve(peopleViewResponse(VIEW_VERSION_2, PEOPLE_ROWS, PEOPLE_BASE_INDICES_ALL))
        await sortPromise
      })
      expect(result().view.spec.applying).not.toBe('sort')
    })

    it('discards a response for a result that was replaced meanwhile', async () => {
      const pending = deferSetResultView()
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
      })
      act(() => {
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...state.tabs[TAB],
              results: [
                resultWith(
                  {
                    view: { slot: { queryId: 'q-new' } },
                  },
                  result()
                ),
              ],
            },
          },
        }))
      })
      await act(async () => {
        pending[0].resolve(
          peopleViewResponse(
            STALE_REPLACEMENT_VIEW_VERSION,
            PEOPLE_CHARLIE_ONLY_ROWS,
            PEOPLE_CHARLIE_BASE_INDICES
          )
        )
        await sortPromise
      })
      expect(result().view.slot.viewVersion).toBe(1)
      expect(result().view.spec.sort).toBeNull()
    })
  })

  describe('overlapping view changes (D15)', () => {
    it('an older success updates the latest known version; a superseded newer request is re-issued once and painted', async () => {
      const pending = deferSetResultView()

      act(() => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
      })
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'asc' })
      })
      expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1])
      expect(pending[1].args.viewSpec).toEqual({
        sort: { column: 'name', direction: 'asc' },
        filters: PEOPLE_FILTER_A,
      })

      await act(async () => {
        pending[0].resolve(
          peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
        )
        await flush()
      })
      expect(result().latestKnownViewVersion).toBe(VIEW_VERSION_2)
      expect(result().view.slot.viewVersion).toBe(1)
      expect(result().view.spec.filters).toEqual([])

      await act(async () => {
        pending[1].reject(new Error('view_superseded: current=2'))
        await flush()
      })
      expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1, VIEW_VERSION_2])

      await act(async () => {
        pending[2].resolve(
          peopleViewResponse(VIEW_VERSION_3, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
        )
        await sortPromise
      })
      const painted = result()
      expect(painted.view.slot.viewVersion).toBe(VIEW_VERSION_3)
      expect(painted.view.spec.sort?.column).toBe('name')
      expect(painted.view.spec.filters).toEqual(PEOPLE_FILTER_A)
      expect(painted.view.spec.error).toBeNull()

      ipc.overridePayload('fetch_result_window', (args) => ({
        offset: args?.offset,
        rows: [],
        baseIndices: [],
        viewRowCount: PEOPLE_FILTERED_ROW_COUNT,
        viewVersion: VIEW_VERSION_3,
      }))
      expect(getResultSurface(TAB, 0)?.viewVersion).toBe(VIEW_VERSION_3)
    })

    it('a second refusal reverts to the latest successful view and shows the view-error band', async () => {
      const pending = deferSetResultView()
      act(() => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
      })
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'asc' })
      })
      await act(async () => {
        pending[0].resolve(
          peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
        )
        pending[1].reject(new Error('view_superseded: current=2'))
        await flush()
      })
      await act(async () => {
        pending[2].reject(new Error('view_superseded: current=2'))
        await sortPromise
      })

      expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1, VIEW_VERSION_2])
      const reverted = result()
      expect(reverted.view.slot.viewVersion).toBe(VIEW_VERSION_2)
      expect(reverted.view.spec.filters).toEqual(PEOPLE_FILTER_A)
      expect(reverted.view.spec.sort).toBeNull()
      expect(reverted.view.spec.error).toBe('view_superseded: current=2')
      expect(reverted.view.spec.applying).not.toBe('sort')
      expect(rowsOf(TAB)).toEqual(PEOPLE_FILTERED_ROWS)
      await expectToast('error', "Couldn't apply sort or filter")
    })

    it('a newer request failing with a non-superseded error reverts to the latest success without re-issuing', async () => {
      const pending = deferSetResultView()
      act(() => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
      })
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'missing', direction: 'asc' })
      })
      await act(async () => {
        pending[0].resolve(
          peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
        )
        pending[1].reject(new Error("Sort column 'missing' not found"))
        await sortPromise
      })

      expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1])
      expect(result().view.slot.viewVersion).toBe(VIEW_VERSION_2)
      expect(result().view.spec.filters).toEqual(PEOPLE_FILTER_A)
      expect(result().view.spec.error).toBe("Sort column 'missing' not found")
    })

    it('with no successful view, keeps the server view and refetches it when its version moved on', async () => {
      const pending = deferSetResultView()
      ipc.override('fetch_result_window', () => PEOPLE_SERVER_MOVED_WINDOW)
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
      })
      await act(async () => {
        pending[0].reject(new Error('view_superseded: current=4'))
        await flush()
      })
      await act(async () => {
        pending[1].reject(new Error('view_superseded: current=4'))
        await sortPromise
      })

      expect(ipc.payloads('fetch_result_window')).toEqual([
        expect.objectContaining({ viewVersion: VIEW_VERSION_4, offset: 0 }),
      ])
      expect(result().view.slot.viewVersion).toBe(VIEW_VERSION_4)
      expect(result().view.spec.error).toBe('view_superseded: current=4')
      expect(rowsOf(TAB)).toEqual([PEOPLE_ROWS[1]])
    })

    it('with no successful view and no newer version, only shows the band', async () => {
      ipc.override('set_result_view', () => {
        throw new Error('boom')
      })
      await act(async () => {
        await useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
      })
      expect(result().view.slot.viewVersion).toBe(1)
      expect(result().view.spec.sort).toBeNull()
      expect(result().view.spec.error).toBe('boom')
      expect(rowsOf(TAB)).toEqual(PEOPLE_ROWS)
    })

    it('keeps the band when refetching the server view also fails', async () => {
      const pending = deferSetResultView()
      ipc.override('fetch_result_window', () => {
        throw new Error('offline')
      })
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
      })
      await act(async () => {
        pending[0].reject(new Error('view_superseded: current=4'))
        await flush()
        pending[1].reject(new Error('view_superseded: current=4'))
        await sortPromise
      })
      expect(result().view.spec.error).toBe('view_superseded: current=4')
      expect(result().view.spec.applying).not.toBe('sort')
    })

    it('a success older than a tombstone write repaints the server view with its spec', async () => {
      const pending = deferSetResultView()
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'desc' })
      })
      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB]
          return {
            tabs: {
              ...state.tabs,
              [TAB]: {
                ...tab,
                results: [
                  resultWith(
                    {
                      view: { slot: { viewVersion: VIEW_VERSION_3 } },
                      latestKnownViewVersion: VIEW_VERSION_3,
                    },
                    tab.results[0]
                  ),
                ],
              },
            },
          }
        })
      })
      ipc.override('fetch_result_window', () => PEOPLE_TOMBSTONE_WINDOW)
      await act(async () => {
        pending[0].resolve(
          peopleViewResponse(VIEW_VERSION_2, PEOPLE_REVERSED_ROWS, PEOPLE_REVERSED_BASE_INDICES)
        )
        await sortPromise
      })

      expect(ipc.payloads('fetch_result_window')).toEqual([
        expect.objectContaining({
          viewVersion: VIEW_VERSION_3,
          offset: 0,
          limit: FIRST_WINDOW_ROWS,
        }),
      ])
      const painted = result()
      expect(painted.view.slot.viewVersion).toBe(VIEW_VERSION_3)
      expect(painted.view.spec.sort).toEqual({ column: 'name', direction: 'desc' })
      expect(painted.view.spec.applying).not.toBe('sort')
      expect(painted.view.spec.error).toBeNull()
      expect(rowsOf(TAB)).toEqual(PEOPLE_DESC_AFTER_TOMBSTONE_ROWS)
    })

    it('settles with the view-error band when repainting the server view fails', async () => {
      const pending = deferSetResultView()
      let sortPromise: Promise<void> = Promise.resolve()
      act(() => {
        sortPromise = useQueryStore
          .getState()
          .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'desc' })
      })
      act(() => {
        useQueryStore.setState((state) => {
          const tab = state.tabs[TAB]
          return {
            tabs: {
              ...state.tabs,
              [TAB]: {
                ...tab,
                results: [{ ...tab.results[0], latestKnownViewVersion: VIEW_VERSION_3 }],
              },
            },
          }
        })
      })
      ipc.override('fetch_result_window', () => {
        throw new Error('offline')
      })
      await act(async () => {
        pending[0].resolve(peopleViewResponse(VIEW_VERSION_2, PEOPLE_ROWS, PEOPLE_BASE_INDICES_ALL))
        await sortPromise
      })
      expect(result().view.spec.applying).not.toBe('sort')
      expect(result().view.spec.error).toBe('offline')
    })

    it('Retry re-issues the latest requested spec', async () => {
      ipc.override('set_result_view', () => {
        throw new Error('boom')
      })
      await act(async () => {
        useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
        await flush()
      })
      expect(result().view.spec.error).toBe('boom')

      ipc.override('set_result_view', () =>
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
      )
      await act(async () => {
        retryViewChange(activeQuerySurfaceRef(TAB))
        await flush()
      })
      expect(ipc.payloads('set_result_view')[1]).toMatchObject({
        viewSpec: { sort: null, filters: PEOPLE_FILTER_A },
      })
      expect(result().view.spec.error).toBeNull()
      expect(result().view.spec.filters).toEqual(PEOPLE_FILTER_A)
    })

    it('retryViewChange is a no-op for unknown tabs', () => {
      retryViewChange(activeQuerySurfaceRef('missing'))
      expect(ipc.payloads('set_result_view')).toEqual([])
    })
  })

  describe('window retry', () => {
    it('retryResultWindow clears the failed range and refetches it', async () => {
      ipc.override('fetch_result_window', () => {
        throw new Error('offline')
      })
      act(() => {
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...state.tabs[TAB],
              results: [
                resultWith(
                  {
                    view: { slot: { viewRowCount: LARGE_VIEW_ROW_COUNT } },
                  },
                  result()
                ),
              ],
            },
          },
        }))
      })
      useQueryStore.setState((state) => state)
      const surface = getResultSurface(TAB, 0)
      expect(surface).toBeDefined()
      await act(async () => {
        requestVisibleRange(TAB, 0, UNLOADED_VISIBLE_RANGE)
        await flush()
      })
      act(() => {
        retryWindow(activeQuerySurfaceRef(TAB))
      })
      expect(result().view.window.failedRange).toBeNull()
    })
  })
})

describe('windowed results', () => {
  const TAB = WINDOWED_TAB_ID
  const CONN = TEST_CONNECTION_ID

  function setTab(results: SingleResultState[], content = 'SELECT id, name FROM t') {
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TAB]: makeTabState({
            content: content,
            tabStatus: 'success',
            connectionId: CONN,
            results: results,
          }),
        },
      })
    })
  }

  const SORTED_FILTERED = resultWith({
    resultStatus: 'success',
    latestKnownViewVersion: WINDOWED_INITIAL_VIEW_VERSION,
    lastExecutedSql: 'SELECT id, name FROM t',
    reExecutable: true,
    ...withRows(RERUN_WINDOW_ROWS),
    view: {
      slot: {
        queryId: 'q-old',
        columns: WINDOWED_COLUMNS,
        totalRows: WINDOWED_TOTAL_ROWS,
        viewVersion: WINDOWED_INITIAL_VIEW_VERSION,
      },
      spec: { filters: WINDOWED_FILTERS, sort: { column: 'name', direction: 'desc' } },
    },
  })

  beforeEach(() => {
    ipc.override('analyze_query_for_edit', () => [])
  })

  describe('re-runs keep the view spec (D18)', () => {
    it('a row-limit change re-executes with the view spec and paints the returned window', async () => {
      setTab([SORTED_FILTERED])
      ipc.override('execute_query', () =>
        windowedResponse({
          queryId: 'q-new',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_TOTAL_ROWS,
          viewRowCount: WINDOWED_VIEW_ROW_COUNT,
          viewVersion: 1,
          firstWindow: {
            offset: 0,
            rows: RERUN_WINDOW_ROWS,
            baseIndices: RERUN_WINDOW_BASE_INDICES,
          },
        })
      )

      await act(async () => {
        await useQueryStore.getState().changeRowLimit(CONN, TAB, ROW_LIMIT_50)
      })

      expect(ipc.payloads('execute_query')).toEqual([
        expect.objectContaining({
          rowLimit: ROW_LIMIT_50,
          viewSpec: WINDOWED_EXPECTED_SPEC,
        }),
      ])
      expect(ipc.payloads('set_result_view')).toEqual([])
      const result = useQueryStore.getState().tabs[TAB].results[0]
      expect(result.view.slot.queryId).toBe('q-new')
      expect(result.view.spec.sort?.column).toBe('name')
      expect(result.view.spec.filters).toEqual([WINDOWED_FILTERS[0]])
      expect(result.view.slot.viewRowCount).toBe(WINDOWED_VIEW_ROW_COUNT)
      expect(rowsOf(TAB)).toEqual(RERUN_WINDOW_ROWS)
    })

    it('a multi-result re-execute passes the view spec to reexecute_single_result', async () => {
      setTab([
        SORTED_FILTERED,
        resultWith(
          {
            view: { slot: { queryId: 'q-other' }, spec: { filters: [], sort: null } },
          },
          SORTED_FILTERED
        ),
      ])
      ipc.override('reexecute_single_result', () =>
        windowedItem({
          queryId: 'q-new',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_TOTAL_ROWS,
          viewRowCount: WINDOWED_VIEW_ROW_COUNT,
          firstWindow: {
            offset: 0,
            rows: RERUN_WINDOW_ROWS,
            baseIndices: RERUN_WINDOW_BASE_INDICES,
          },
        })
      )

      await act(async () => {
        await useQueryStore.getState().changeRowLimit(CONN, TAB, ROW_LIMIT_25)
      })

      expect(ipc.payloads('reexecute_single_result')).toEqual([
        expect.objectContaining({
          resultIndex: 0,
          rowLimit: ROW_LIMIT_25,
          viewSpec: WINDOWED_EXPECTED_SPEC,
        }),
      ])
      expect(ipc.payloads('set_result_view')).toEqual([])
      expect(rowsOf(TAB, 0)).toEqual(RERUN_WINDOW_ROWS)
    })

    it('omits the view spec when the result has no sort or filter', async () => {
      setTab([resultWith({ view: { spec: { sort: null, filters: [] } } }, SORTED_FILTERED)])
      ipc.override('execute_query', () => windowedResponse({ columns: WINDOWED_COLUMNS }))

      await act(async () => {
        await useQueryStore.getState().changeRowLimit(CONN, TAB, ROW_LIMIT_10)
      })

      expect('viewSpec' in ipc.requirePayload<Record<string, unknown>>('execute_query')).toBe(false)
    })

    it('restoring an expired single result re-runs once with the view spec', async () => {
      setTab([resultWith({ view: { residency: { isExpired: true } } }, SORTED_FILTERED)])
      ipc.override('execute_query', () =>
        windowedResponse({
          queryId: 'q-restored',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_TOTAL_ROWS,
          viewRowCount: WINDOWED_VIEW_ROW_COUNT,
          firstWindow: {
            offset: 0,
            rows: RERUN_WINDOW_ROWS,
            baseIndices: RERUN_WINDOW_BASE_INDICES,
          },
        })
      )

      await act(async () => {
        await useQueryStore.getState().retryExpiredResult(TAB)
      })

      expect(ipc.payloads('execute_query')).toEqual([
        expect.objectContaining({ viewSpec: WINDOWED_EXPECTED_SPEC }),
      ])
      const result = useQueryStore.getState().tabs[TAB].results[0]
      expect(result.view.residency.isExpired).toBe(false)
      expect(result.view.spec.sort?.column).toBe('name')
      expect(rowsOf(TAB)).toEqual(RERUN_WINDOW_ROWS)
    })

    it('the re-run after a clone insert passes the view spec', async () => {
      const tableInfo: QueryTableEditInfo = makeEditTable({
        database: 'db',
        table: 't',
        columns: [
          makeTableColumnMeta({
            name: 'id',
            dataType: 'INT',
            isNullable: false,
            isPrimaryKey: true,
            isAutoIncrement: true,
          }),
          makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
        ],
        primaryKey: makePrimaryKey(['id']),
      })
      setTab([
        resultWith(
          {
            view: {
              slot: { connectionId: CONN },
              selection: { rowIndex: 0 },
              editTarget: {
                tableName: 'db.t',
                tables: { 'db.t': tableInfo },
                editableColumns: new Map([
                  [0, false],
                  [1, true],
                ]),
                bindings: new Map([
                  [0, 'id'],
                  [1, 'name'],
                ]),
                boundIndexByName: new Map([
                  ['id', 0],
                  ['name', 1],
                ]),
              },
            },
          },
          SORTED_FILTERED
        ),
      ])
      ipc.override('insert_table_row', () => [['id', CLONE_INSERTED_ROW_ID]])
      ipc.override('execute_query', () =>
        windowedResponse({
          queryId: 'q-after-insert',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_ROWS_AFTER_INSERT,
        })
      )

      act(() => {
        useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TAB))
      })
      await act(async () => {
        await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TAB))
      })

      expect(ipc.payloads('insert_table_row')).toEqual([
        expect.objectContaining({ database: 'db', table: 't', values: { name: 'Dana' } }),
      ])
      expect(ipc.payloads('execute_query')).toEqual([
        expect.objectContaining({ viewSpec: WINDOWED_EXPECTED_SPEC }),
      ])
      expect(useQueryStore.getState().tabs[TAB].results[0].view.slot.queryId).toBe('q-after-insert')
    })
  })

  describe('edits under a sort and filter', () => {
    it('saves the edited row by base index and patches the page cache in place', async () => {
      const tableInfo: QueryTableEditInfo = {
        database: 'db',
        table: 't',
        columns: [],
        primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
        foreignKeys: [],
      }
      setTab([
        resultWith(
          {
            view: {
              slot: { connectionId: CONN },
              editTarget: {
                tableName: 'db.t',
                tables: { 'db.t': tableInfo },
                editableColumns: new Map([[1, true]]),
                bindings: new Map([
                  [0, 'id'],
                  [1, 'name'],
                ]),
                boundIndexByName: new Map([
                  ['id', 0],
                  ['name', 1],
                ]),
              },
            },
          },
          SORTED_FILTERED
        ),
      ])
      seedResultWindow({
        route: 'query',
        connectionId: CONN,
        tabId: TAB,
        resultIndex: 0,
        queryId: 'q-old',
        viewVersion: WINDOWED_INITIAL_VIEW_VERSION,
        viewRowCount: WINDOWED_VIEW_ROW_COUNT,
        columns: WINDOWED_COLUMNS,
        window: {
          offset: 0,
          rows: SEEDED_SORTED_WINDOW_ROWS,
          baseIndices: SEEDED_SORTED_BASE_INDICES,
        },
      })
      ipc.override('update_table_row', () => undefined)
      ipc.override('update_result_cell', () => undefined)

      act(() => {
        useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TAB), 1)
        useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TAB), 1, 'Zed')
      })
      expect(useQueryStore.getState().tabs[TAB].results[0].view.edit.baseIndex).toBe(0)

      await act(async () => {
        expect(await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TAB))).toBe(true)
      })

      expect(ipc.payloads('update_table_row')).toEqual([
        expect.objectContaining({
          originalPrimaryKeyValues: { id: 1 },
        }),
      ])
      expect(ipc.payloads('update_result_cell')).toEqual([
        expect.objectContaining({
          tabId: TAB,
          rowIndex: 0,
          resultIndex: 0,
          updates: { 1: 'Zed' },
        }),
      ])
      expect(rowsOf(TAB)).toEqual(EXPECTED_PATCHED_WINDOW_ROWS)
      const result = useQueryStore.getState().tabs[TAB].results[0]
      expect(result.view.slot.viewVersion).toBe(WINDOWED_INITIAL_VIEW_VERSION)
      expect(result.view.edit.state).toBeNull()
    })
  })
})
