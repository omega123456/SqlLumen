import { describe, it, expect, vi } from 'vitest'
import { ipc, expectToast, onPayload, overrideIpcCommands } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import { makeEditTable, makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { silenceConsole } from '../../helpers/console-test-utils'
import { flat } from '../../helpers/query-test-utils'
import { bytesEnvelope } from '../../../lib/blob-utils'
import {
  ALICE_BOB_ROWS,
  aliceBobExecuteQueryResult,
  beginEditingFirstRow,
  executeAndAnalyze,
  flushPendingCallbacks,
  mockBlobEnvelope,
  mockJoinAnalyzeResult,
  mockNaturalAnalyzeResult,
  mockPrimaryKey,
  mockTableColumns,
  patchResult,
  registerQueryEditStoreSetup,
} from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  ALICE_BOB_WITH_CLONE_ROWS,
  BLOB_CLONE_ROW_ID,
  CLONED_ROW_ID,
  EXPECTED_EXECUTE_REEXECUTION_COUNT,
  JOINED_ORDER_ID,
  JOINED_USER_ORDER_ROWS,
  LATEST_ONLY_ROWS,
  ORDER_ID_COLUMN_INDEX,
  SECOND_EXECUTE_CALL,
  TWO_COLUMNS_SLICE_END,
  UPDATED_USER_ID,
  cloneRefreshExecuteResult,
  lateRefreshExecuteResult,
  newerQueryExecuteResult,
} from './row-save.fixtures'

const USERS_TABLE_KEY = 'testdb.users'
const PROJECTS_TABLE_KEY = 'testdb.projects'

registerQueryEditStoreSetup()

describe('saveCurrentRow', () => {
  it('calls updateTableRow and clears editState on success, returns true', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Updated' })

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.view.edit.saveError).toBeNull()
    expect(tab.rows[0][1]).toBe('Updated')
  })

  it('shows a success toast when row is saved successfully', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Saved Value' })

    await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    await expectToast('success', 'Row saved')
  })

  it('sets saveError and shows toast on IPC failure, returns false', async () => {
    ipc.override('update_table_row', () => {
      throw new Error('Duplicate entry')
    })

    await beginEditingFirstRow({ columnIndex: 1, value: 'Updated' })

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(false)
    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.saveError).toContain('Duplicate entry')
    expect(tab.view.edit.state).not.toBeNull()

    await expectToast('error', 'Save failed')
  })

  it('clears editState without IPC when nothing is modified, returns true', async () => {
    await beginEditingFirstRow()

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    expect(flat(TEST_TAB_ID).view.edit.state).toBeNull()
  })

  it('shows error when table metadata has no primary key, returns false', async () => {
    await executeAndAnalyze()

    const tab = flat(TEST_TAB_ID)
    patchResult(TEST_TAB_ID, {
      view: {
        editTarget: {
          tableName: USERS_TABLE_KEY,
          tables: {
            [USERS_TABLE_KEY]: {
              ...tab.view.editTarget.tables[USERS_TABLE_KEY],
              primaryKey: null,
            },
          },
        },
        slot: { connectionId: TEST_CONNECTION_ID },
        edit: {
          rowIndex: 0,
          state: {
            rowKey: { id: 1 },
            originalValues: { id: 1, name: 'Alice' },
            currentValues: { id: 1, name: 'Changed' },
            modifiedColumns: new Set(['name']),
            isNewRow: false,
          },
        },
      },
    })

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(false)
    expect(flat(TEST_TAB_ID).view.edit.saveError).toBe('No primary key info available')
    await expectToast('error', 'Save failed')
  })

  it('saves aliased joined columns using bound source names and result indexes', async () => {
    const updateTableRowSpy = vi.fn()
    const updateResultCellSpy = vi.fn()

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
          rows: JOINED_USER_ORDER_ROWS,
        }),
      analyze_query_for_edit: () => mockJoinAnalyzeResult,
      update_table_row: onPayload((payload) => {
        updateTableRowSpy(payload)
        return null
      }),
      update_result_cell: onPayload((payload) => {
        updateResultCellSpy(payload)
        return null
      }),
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
    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 0, UPDATED_USER_ID)

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    expect(updateTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        originalPrimaryKeyValues: { id: 1 },
        updatedValues: { id: UPDATED_USER_ID },
      })
    )
    expect(updateResultCellSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        rowIndex: 0,
        updates: { 0: UPDATED_USER_ID },
      })
    )

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows[0][0]).toBe(UPDATED_USER_ID)
    expect(tab.rows[0][ORDER_ID_COLUMN_INDEX]).toBe(JOINED_ORDER_ID)
  })

  it('starts edit state lazily for bound blob columns and normalizes displayed row values after save', async () => {
    const updateTableRowSpy = vi.fn()
    const updateResultCellSpy = vi.fn()

    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-blob-save',
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'photo', dataType: 'BLOB' },
          ],
          rows: [[1, 'SGVsbG8=']],
        }),
      analyze_query_for_edit: () => [
        makeEditTable({
          database: TEST_DATABASE,
          table: 'users',
          columns: [
            mockTableColumns[0],
            makeTableColumnMeta({ name: 'photo', dataType: 'BLOB', isBinary: true }),
          ],
          primaryKey: mockPrimaryKey,
        }),
      ],
      update_table_row: onPayload((payload) => {
        updateTableRowSpy(payload)
        return null
      }),
      update_result_cell: onPayload((payload) => {
        updateResultCellSpy(payload)
        return null
      }),
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), 'testdb.users')
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)

    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, mockBlobEnvelope)

    const staged = flat(TEST_TAB_ID)
    expect(staged.view.edit.rowIndex).toBe(0)
    expect(staged.view.edit.state?.originalValues.photo).toBe('SGVsbG8=')
    expect(staged.view.edit.state?.currentValues.photo).toEqual(mockBlobEnvelope)
    expect(staged.rows[0][1]).toBe('SGVsbG8=')

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    expect(updateTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        originalPrimaryKeyValues: { id: 1 },
        updatedValues: { photo: mockBlobEnvelope },
      })
    )
    expect(updateResultCellSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        rowIndex: 0,
        queryId: 'q-blob-save',
        updates: { 1: 'U1FMLUx1bWVu' },
      })
    )

    const saved = flat(TEST_TAB_ID)
    expect(saved.view.edit.state).toBeNull()
    expect(saved.view.edit.rowIndex).toBeNull()
    expect(saved.rows[0][1]).toBe('U1FMLUx1bWVu')
  })

  it('does not paint a saved row into a result a re-run replaced while the save ran', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-race',
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
          ],
          rows: [[1, 'Alice']],
        }),
      analyze_query_for_edit: () => [
        makeEditTable({
          database: TEST_DATABASE,
          table: 'users',
          columns: mockTableColumns.slice(0, TWO_COLUMNS_SLICE_END),
          primaryKey: mockPrimaryKey,
        }),
      ],
      update_result_cell: () => {
        throw new Error('Results were refreshed during edit')
      },
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Alicia')

    await expect(
      useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))
    ).resolves.toBe(true)

    expect(flat(TEST_TAB_ID).rows[0][1]).toBe('Alice')
    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'info',
      message: expect.stringContaining('saved row not synced into a replaced result'),
    })
    const toasts = useToastStore.getState().toasts
    expect(toasts.some((toast) => toast.title === 'Cache sync warning')).toBe(false)
    await expectToast('success', 'Row saved')
  })

  it('inserts a cloned draft through the typed IPC boundary and re-executes the active result', async () => {
    const insertTableRowSpy = vi.fn()
    let executeQueryCount = 0

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount === 1) {
          return aliceBobExecuteQueryResult({ queryId: 'q-before' })
        }
        return cloneRefreshExecuteResult()
      },
      insert_table_row: onPayload((payload) => {
        insertTableRowSpy(payload)
        return [['id', CLONED_ROW_ID]]
      }),
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    expect(insertTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        database: TEST_DATABASE,
        table: 'users',
        values: {
          name: 'Alice',
          email: 'alice@test.com',
        },
      })
    )
    expect(executeQueryCount).toBe(EXPECTED_EXECUTE_REEXECUTION_COUNT)

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(ALICE_BOB_WITH_CLONE_ROWS)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.view.selection.rowIndex).toBeNull()
    expect(tab.view.edit.isStale).toBe(false)
    expect(tab.view.slot.queryId).toBe('q-after')
  })

  it('keeps generated primary keys out of the insert payload but includes user-entered natural keys', async () => {
    const insertTableRowSpy = vi.fn()
    let executeQueryCount = 0
    const projectColumns = [
      { name: 'code', dataType: 'VARCHAR' },
      { name: 'name', dataType: 'VARCHAR' },
    ]

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount === 1) {
          return aliceBobExecuteQueryResult({
            queryId: 'q-natural-before',
            columns: projectColumns,
            rows: [['p-001', 'Alpha']],
          })
        }
        return aliceBobExecuteQueryResult({
          queryId: 'q-natural-after',
          columns: projectColumns,
          rows: [
            ['p-001', 'Alpha'],
            ['p-002', 'Alpha'],
          ],
        })
      },
      analyze_query_for_edit: () => mockNaturalAnalyzeResult,
      insert_table_row: onPayload((payload) => {
        insertTableRowSpy(payload)
        return [['code', 'p-002']]
      }),
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM projects')
    await flushPendingCallbacks()
    await useQueryStore
      .getState()
      .setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), PROJECTS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))
    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 0, 'p-002')

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    expect(insertTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        values: {
          code: 'p-002',
          name: 'Alpha',
        },
      })
    )
    expect(executeQueryCount).toBe(EXPECTED_EXECUTE_REEXECUTION_COUNT)
  })

  it('clones BLOB values as byte envelopes so the insert writes the bytes, not their base64 text', async () => {
    const insertTableRowSpy = vi.fn()

    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-blob-before',
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
            { name: 'avatar_blob', dataType: 'BLOB' },
          ],
          rows: [[1, 'Alice', 'q80=']],
        }),
      analyze_query_for_edit: () => [
        makeEditTable({
          database: TEST_DATABASE,
          table: 'users',
          columns: [
            { ...mockTableColumns[0] },
            { ...mockTableColumns[1] },
            makeTableColumnMeta({ name: 'avatar_blob', dataType: 'BLOB', isBinary: true }),
          ],
          primaryKey: mockPrimaryKey,
        }),
      ],
      insert_table_row: onPayload((payload) => {
        insertTableRowSpy(payload)
        return [['id', BLOB_CLONE_ROW_ID]]
      }),
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const cloned = flat(TEST_TAB_ID)
    expect(cloned.view.edit.draftRow).toEqual([null, 'Alice', bytesEnvelope('q80=')])

    await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(insertTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        values: {
          name: 'Alice',
          avatar_blob: bytesEnvelope('q80='),
        },
      })
    )
  })

  it('marks the previous result stale and clears the clone draft when refresh fails after a successful insert', async () => {
    let executeQueryCount = 0

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount > 1) {
          throw new Error('Refresh failed')
        }
        return aliceBobExecuteQueryResult({ queryId: 'q-before-stale' })
      },
      insert_table_row: () => [['id', CLONED_ROW_ID]],
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(ALICE_BOB_ROWS)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.view.selection.rowIndex).toBeNull()
    expect(tab.view.edit.isStale).toBe(true)
    expect(tab.view.slot.queryId).toBe('q-before-stale')
    expect(tab.view.edit.saveError).toBeNull()
    await expectToast('error', 'could not be refreshed')
  })

  it('discards stale single-result insert refresh responses when queryId changes during await', async () => {
    const warnSpy = silenceConsole('warn')
    let resolveRefresh: (value: unknown) => void = () => {
      throw new Error('Expected delayed refresh resolver to be captured')
    }
    let executeQueryCount = 0

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount === 1) {
          return aliceBobExecuteQueryResult({ queryId: 'q-initial' })
        }
        if (executeQueryCount === SECOND_EXECUTE_CALL) {
          return new Promise((resolve) => {
            resolveRefresh = resolve
          })
        }
        return newerQueryExecuteResult()
      },
      insert_table_row: () => [['id', CLONED_ROW_ID]],
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const savePromise = useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))
    await flushPendingCallbacks()
    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM users WHERE id = 9')

    resolveRefresh(lateRefreshExecuteResult())
    await savePromise

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.slot.queryId).toBe('q-newer')
    expect(tab.rows).toEqual(LATEST_ONLY_ROWS)
    expect(warnSpy).not.toHaveBeenCalled()
  })
})

describe('saveCurrentRow return value edge cases', () => {
  it('returns true when no editState exists', async () => {
    await executeAndAnalyze()
    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(result).toBe(true)
  })
})
