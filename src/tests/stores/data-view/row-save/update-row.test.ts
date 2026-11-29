import { describe, it, expect, vi } from 'vitest'
import { ipc, expectToast, onPayload, overrideIpcCommands } from '../../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../../stores/query-store'
import { useToastStore } from '../../../../stores/toast-store'
import { makeEditTable, makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { flat } from '../../../helpers/query-test-utils'
import {
  aliceBobExecuteQueryResult,
  beginEditingFirstRow,
  executeAndAnalyze,
  flushPendingCallbacks,
  mockBlobEnvelope,
  mockJoinAnalyzeResult,
  mockPrimaryKey,
  mockTableColumns,
  patchResult,
  registerQueryEditStoreSetup,
} from '../../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  JOINED_ORDER_ID,
  JOINED_USER_ORDER_ROWS,
  ORDER_ID_COLUMN_INDEX,
  TWO_COLUMNS_SLICE_END,
  UPDATED_USER_ID,
} from './row-save.fixtures'

const USERS_TABLE_KEY = 'testdb.users'

function overrideBlobSaveIpc(
  updateTableRowSpy: (payload: unknown) => void,
  updateResultCellSpy: (payload: unknown) => void
): void {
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
}

registerQueryEditStoreSetup()

describe('saveCurrentRow updates', () => {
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
    overrideBlobSaveIpc(updateTableRowSpy, updateResultCellSpy)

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

  it('returns true when no editState exists', async () => {
    await executeAndAnalyze()
    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(result).toBe(true)
  })
})
