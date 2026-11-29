import { describe, it, expect } from 'vitest'
import { ipc, expectToast, overrideIpcCommands } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import type { QueryTableEditInfo } from '../../../types/schema'
import { makeEditTable } from '../../helpers/column-meta-fixtures'
import { flat, ID_INT_COLUMNS } from '../../helpers/query-test-utils'
import {
  aliceBobExecuteQueryResult,
  beginEditingFirstRow,
  executeAndAnalyze,
  flushPendingCallbacks,
  mockAnalyzeResult,
  mockTableColumns,
  registerQueryEditStoreSetup,
} from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'
import { AMBIGUOUS_PK_ROWS, USERS_TABLE_KEY } from './edit.fixtures'

registerQueryEditStoreSetup()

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
