import { describe, it, expect } from 'vitest'
import { ipc, expectToast, overrideIpcCommands } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { makeEditTable, makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { flat } from '../../helpers/query-test-utils'
import {
  ALICE_BOB_ROWS,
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
} from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'

const USERS_TABLE_KEY = 'testdb.users'
const EMAIL_COLUMN_INDEX = 2
const ORDER_ID_COLUMN_INDEX = 3
const JOINED_ORDER_ID = 101
const UPDATED_USER_ID = 5
const DRAFT_ROW_INDEX = 2
const INSERTED_ROW_ID = 3

registerQueryEditStoreSetup()

function requireEditState(tabId = TEST_TAB_ID) {
  return requireDefined(flat(tabId).view.edit.state, `edit state for ${tabId}`)
}

describe('startEditingRow', () => {
  it('creates edit state for the specified row', async () => {
    await beginEditingFirstRow()

    const tab = flat(TEST_TAB_ID)
    const editState = requireEditState()
    expect(editState.rowKey).toEqual({ id: 1 })
    expect(editState.originalValues.name).toBe('Alice')
    expect(editState.modifiedColumns.size).toBe(0)
    expect(tab.view.edit.rowIndex).toBe(0)
  })

  it('does nothing when edit mode is not enabled', async () => {
    await executeAndAnalyze()
    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state).toBeNull()
  })
})

describe('updateCellValue', () => {
  it('updates currentValues and modifiedColumns', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Charlie' })

    const editState = requireEditState()
    expect(editState.currentValues.name).toBe('Charlie')
    expect(editState.modifiedColumns.has('name')).toBe(true)
  })

  it('removes from modifiedColumns when value reverts to original', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Charlie' })
    expect(requireEditState().modifiedColumns.has('name')).toBe(true)

    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Alice')
    expect(requireEditState().modifiedColumns.has('name')).toBe(false)
  })
})

describe('syncCellValue', () => {
  it('updates editState and leaves the cached row untouched (the grid overlays edits)', async () => {
    await beginEditingFirstRow()
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Dave')

    const tab = flat(TEST_TAB_ID)
    const editState = requireEditState()
    expect(editState.currentValues.name).toBe('Dave')
    expect(editState.modifiedColumns.has('name')).toBe(true)
    expect(tab.rows[0][1]).toBe('Alice')
    expect(tab.view.edit.baseIndex).toBe(0)
  })

  it('removes from modifiedColumns when value reverts to original', async () => {
    await beginEditingFirstRow()

    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Changed')
    expect(requireEditState().modifiedColumns.has('name')).toBe(true)

    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Alice')
    expect(requireEditState().modifiedColumns.has('name')).toBe(false)
  })
})

describe('discardCurrentRow', () => {
  it('restores original values in local row data', async () => {
    await beginEditingFirstRow()
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Modified')

    expect(flat(TEST_TAB_ID).view.edit.state?.currentValues.name).toBe('Modified')
    expect(flat(TEST_TAB_ID).rows[0][1]).toBe('Alice')

    useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.rows[0][1]).toBe('Alice')
  })

  it('restores the correct aliased joined column on discard', async () => {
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
          rows: [[1, 'Alice', 'alice@test.com', JOINED_ORDER_ID, '99.95']],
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
    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 0, UPDATED_USER_ID)

    expect(flat(TEST_TAB_ID).view.edit.state?.modifiedColumns.size).toBe(1)
    expect(flat(TEST_TAB_ID).rows[0][0]).toBe(1)

    useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows[0][0]).toBe(1)
    expect(tab.rows[0][ORDER_ID_COLUMN_INDEX]).toBe(JOINED_ORDER_ID)
  })

  it('restores original blob display values on discard after a lazy blob edit', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-blob-discard',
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
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)

    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, mockBlobEnvelope)
    expect(flat(TEST_TAB_ID).view.edit.state?.currentValues.photo).toEqual(mockBlobEnvelope)

    useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.rows[0][1]).toBe('SGVsbG8=')
  })

  it('removes a cloned draft without changing the source row', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Clone Only')

    expect(flat(TEST_TAB_ID).rows).toEqual(ALICE_BOB_ROWS)
    expect(flat(TEST_TAB_ID).view.edit.draftRow?.[1]).toBe('Clone Only')

    useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(ALICE_BOB_ROWS)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.view.selection.rowIndex).toBeNull()
  })

  it('clears editState when editingRowIndex is null', async () => {
    await executeAndAnalyze()

    patchResult(TEST_TAB_ID, {
      view: {
        edit: {
          state: {
            rowKey: { id: 1 },
            originalValues: { id: 1, name: 'Alice' },
            currentValues: { id: 1, name: 'Changed' },
            modifiedColumns: new Set(['name']),
            isNewRow: false,
          },
          rowIndex: null,
        },
      },
    })

    useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
  })
})

describe('insertDraftRow', () => {
  it('opens an empty insert draft right after the last view row', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    useQueryStore.getState().insertDraftRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(ALICE_BOB_ROWS)
    expect(tab.view.edit.draftRow).toEqual([null, null, null])
    expect(tab.view.selection.rowIndex).toBe(DRAFT_ROW_INDEX)
    expect(tab.view.edit.rowIndex).toBe(DRAFT_ROW_INDEX)
    expect(tab.view.edit.baseIndex).toBeNull()
    expect(tab.view.edit.state?.isNewRow).toBe(true)
    expect(tab.view.edit.state?.modifiedColumns.size).toBe(0)
  })

  it('inserts the values typed into the draft when saved', async () => {
    ipc.override('insert_table_row', () => [['id', INSERTED_ROW_ID]])
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().insertDraftRow(activeQuerySurfaceRef(TEST_TAB_ID))
    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Carol')
    useQueryStore
      .getState()
      .updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), EMAIL_COLUMN_INDEX, 'carol@test.com')

    await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(ipc.payloadOf('insert_table_row')).toMatchObject({
      database: TEST_DATABASE,
      table: 'users',
      values: { name: 'Carol', email: 'carol@test.com' },
    })
  })

  it('refuses with a toast while another row has unsaved changes', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Alicia' })

    useQueryStore.getState().insertDraftRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(flat(TEST_TAB_ID).view.edit.draftRow).toBeNull()
    await expectToast('error', 'Unsaved changes')
  })

  it('does nothing when edit mode is not enabled', async () => {
    await executeAndAnalyze()

    useQueryStore.getState().insertDraftRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(flat(TEST_TAB_ID).view.edit.draftRow).toBeNull()
    expect(flat(TEST_TAB_ID).view.edit.state).toBeNull()
  })
})
