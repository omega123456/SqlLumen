import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ipc, expectToast } from '../../ipc-mock'
import { loadTablePage, tablePageResponse } from '../../helpers/table-data-test-utils'
import { makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { rowsOf } from '../../helpers/query-test-utils'
import { useToastStore } from '../../../stores/toast-store'
import { envelopeForBytes } from '../../../lib/blob-utils'
import { useTableDataStore } from '../../../stores/table-data-store'
import { setSelectedRow } from '../../../stores/data-view/view-actions'
import { insertDraftRow, updateCellValue } from '../../../stores/data-view/edit-actions'
import { saveCurrentRow } from '../../../stores/data-view/row-save'
import { deleteRows } from '../../../stores/data-view/row-deletion'
import {
  AFTER_APPEND_ROW_COUNT,
  AFTER_DELETE_VIEW_VERSION,
  APPEND_CHARLIE_RESPONSE,
  APPENDED_ROW_INDEX,
  BINARY_PRIMARY_KEY_BYTES,
  CHARLIE_ROW,
  INSERTED_CHARLIE_ID,
  PAGE,
  PAGE_ONE_QUERY_ID,
  PAGE_TWO_QUERY_ID,
  PRIMARY_KEY,
  ROWS_WITH_CHARLIE,
} from './table-data-store.fixtures'
import { TAB_ID, REF, tab, pageRequestNumbers, setUpTableDataStoreTest } from './test-helpers'

beforeEach(() => {
  setUpTableDataStoreTest()
})

describe('useTableDataStore — rows inserted on the table route', () => {
  async function saveInsertedRow() {
    ipc.override('insert_table_row', () => [
      ['id', INSERTED_CHARLIE_ID],
      ['name', 'Charlie'],
    ])
    insertDraftRow(REF)
    updateCellValue(REF, 1, 'Charlie')
    return saveCurrentRow(REF)
  }

  it('appends the inserted row to the slot and selects it instead of re-running the page', async () => {
    await loadTablePage(TAB_ID, PAGE)
    ipc.override('append_result_row', () => APPEND_CHARLIE_RESPONSE)

    await expect(saveInsertedRow()).resolves.toBe(true)

    expect(ipc.payloads('append_result_row')).toEqual([
      expect.objectContaining({
        tabId: TAB_ID,
        resultIndex: 0,
        queryId: PAGE_ONE_QUERY_ID,
        baseViewVersion: 1,
        row: CHARLIE_ROW,
      }),
    ])
    expect(pageRequestNumbers()).toEqual([1])
    expect(rowsOf(TAB_ID, 0)).toEqual(ROWS_WITH_CHARLIE)
    expect(tab().view.selection.rowIndex).toBe(APPENDED_ROW_INDEX)
    expect(tab().view.slot.viewRowCount).toBe(AFTER_APPEND_ROW_COUNT)
  })

  it('reloads the current page when the slot refuses the appended row', async () => {
    await loadTablePage(TAB_ID, PAGE)
    ipc.override('append_result_row', () => {
      throw new Error('view_superseded: current=2')
    })

    await saveInsertedRow()

    await vi.waitFor(() => expect(pageRequestNumbers()).toEqual([1, 1]))
  })

  it('warns that the saved row is not shown when the page is at the row ceiling', async () => {
    await loadTablePage(TAB_ID, PAGE)
    ipc.override('append_result_row', () => {
      throw new Error('row_ceiling_reached: ceiling=2')
    })

    await expect(saveInsertedRow()).resolves.toBe(true)

    await expectToast('warning', "The page is at the row limit, so the new row isn't shown.")
    expect(pageRequestNumbers()).toEqual([1])
    expect(useToastStore.getState().toasts.map((toast) => toast.variant)).not.toContain('success')
  })
})

describe('useTableDataStore — rows deleted on the table route', () => {
  it('tells the user to reload the table when the slot cannot drop the deleted row', async () => {
    await loadTablePage(TAB_ID, PAGE)
    setSelectedRow(REF, 0)
    ipc.override('delete_table_row', () => undefined)
    ipc.override('remove_result_rows', () => {
      throw new Error('cache write failed')
    })

    await expect(deleteRows(REF)).resolves.toBe(1)

    await expectToast(
      'error',
      "1 row deleted, but the result couldn't be updated. Reload the table to refresh."
    )
  })

  it('deletes a row with a binary primary key by its bytes, not its hex text', async () => {
    const binaryKeyColumns = [
      makeTableColumnMeta({
        name: 'id',
        dataType: 'VARBINARY',
        isPrimaryKey: true,
        isBinary: true,
      }),
      makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR', isNullable: true }),
    ]
    await loadTablePage(TAB_ID, {
      columns: binaryKeyColumns,
      rows: [['0x0102', 'Alice']],
      primaryKey: { ...PRIMARY_KEY, hasAutoIncrement: false },
    })
    setSelectedRow(REF, 0)
    ipc.override('delete_table_row', () => undefined)
    ipc.override('remove_result_rows', () => ({
      viewVersion: AFTER_DELETE_VIEW_VERSION,
      viewRowCount: 0,
      totalRows: 0,
    }))

    await expect(deleteRows(REF)).resolves.toBe(1)

    expect(ipc.payloads('delete_table_row')).toEqual([
      expect.objectContaining({
        primaryKeyValues: { id: envelopeForBytes(BINARY_PRIMARY_KEY_BYTES) },
      }),
    ])
  })

  it('never tombstones a page that was refetched while its rows were being deleted', async () => {
    await loadTablePage(TAB_ID, PAGE)
    setSelectedRow(REF, 0)
    let finishDelete: () => void = () => {}
    ipc.override('delete_table_row', () => new Promise<void>((resolve) => (finishDelete = resolve)))
    ipc.override('remove_result_rows', () => {
      throw new Error('stale_query')
    })

    const deletion = deleteRows(REF)
    await vi.waitFor(() =>
      expect(ipc.payloads('delete_table_row')).toEqual([
        expect.objectContaining({ primaryKeyValues: { id: 1 } }),
      ])
    )
    ipc.override('fetch_table_page', () =>
      tablePageResponse({ ...PAGE, queryId: PAGE_TWO_QUERY_ID })
    )
    await useTableDataStore.getState().refreshData(TAB_ID)
    finishDelete()
    await deletion

    expect(ipc.payloads('remove_result_rows')).toEqual([
      expect.objectContaining({ queryId: PAGE_ONE_QUERY_ID }),
    ])
    expect(tab().view.slot.viewVersion).toBe(1)
    await expectToast(
      'error',
      "1 row deleted, but the result couldn't be updated. Reload the table to refresh."
    )
  })
})
