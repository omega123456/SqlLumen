import { describe, it, expect } from 'vitest'
import { ipc, expectToast } from '../../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../../stores/query-store'
import { useToastStore } from '../../../../stores/toast-store'
import { flat, withRows } from '../../../helpers/query-test-utils'
import { registerQueryStoreSetup } from '../../../helpers/query-store-fixtures'
import { DEFAULT_ROW_CEILING } from '../../../helpers/shared-ipc-fixtures'
import {
  ALL_THREE_ROWS_RANGE,
  DELETION_ROWS,
  INITIAL_ROW_COUNT,
  SECOND_DELETE_CALL_NUMBER,
} from './row-deletion.fixtures'
import { EDIT_METADATA, setupEditableResult, stubRemovedResponse } from './test-helpers'

const DELETE_READONLY_TAB_ID = 'tab-del-ro'
const DELETE_NO_PK_TAB_ID = 'tab-del-nopk'
const DELETE_NO_CONN_TAB_ID = 'tab-del-noconn'
const DELETE_NO_KEY_COL_TAB_ID = 'tab-del-nokey'
const DELETE_OLD_VIEW_TAB_ID = 'tab-del-old'
const DELETE_CAP_TAB_ID = 'tab-del-cap'
const DELETE_LOAD_FAIL_TAB_ID = 'tab-del-load'
const DELETE_EXPIRED_TAB_ID = 'tab-del-exp'
const DELETE_PARTIAL_ERR_TAB_ID = 'tab-del-err'
const DELETE_FIRST_ERR_TAB_ID = 'tab-del-first-err'

registerQueryStoreSetup()

describe('deleteResultRows guards and errors', () => {
  it('refuses to delete and warns when the result is not in edit mode', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_READONLY_TAB_ID, {
      view: { editTarget: { tableName: null } },
    })

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_READONLY_TAB_ID))

    expect(count).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    await expectToast('error', 'Enable edit mode')
  })

  it('refuses when the table has no key, or there is no edit connection', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_NO_PK_TAB_ID, {
      view: { editTarget: { tables: { users: { ...EDIT_METADATA.users, primaryKey: null } } } },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_NO_PK_TAB_ID))
    ).toBe(0)
    await expectToast('error', 'no primary or unique key')

    setupEditableResult(DELETE_NO_CONN_TAB_ID, {
      view: { slot: { connectionId: '' } },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_NO_CONN_TAB_ID))
    ).toBe(0)
    await expectToast('error', 'No active connection')
    expect(ipc.payloads('delete_table_row')).toEqual([])
  })

  it('refuses to delete when the key columns are absent from the result set', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_NO_KEY_COL_TAB_ID, {
      view: { editTarget: { boundIndexByName: new Map([['name', 1]]) } },
    })

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_NO_KEY_COL_TAB_ID))

    expect(count).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    await expectToast('error', 'key columns')
  })

  it('deletes nothing for checked ranges of an older view, or above the 10,000-row cap', async () => {
    ipc.override('delete_table_row', () => undefined)
    setupEditableResult(DELETE_OLD_VIEW_TAB_ID, {
      view: { checked: { viewVersion: 0 } },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_OLD_VIEW_TAB_ID))
    ).toBe(0)
    expect(flat(DELETE_OLD_VIEW_TAB_ID).view.checked.ranges).toEqual([])

    setupEditableResult(DELETE_CAP_TAB_ID, {
      view: {
        slot: { viewRowCount: DEFAULT_ROW_CEILING },
        checked: { ranges: [[0, DEFAULT_ROW_CEILING]] },
      },
    })
    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_CAP_TAB_ID))
    ).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    expect(ipc.payloads('fetch_result_window')).toEqual([])
  })

  it('shows Delete failed and deletes nothing when the checked rows cannot be loaded', async () => {
    ipc.override('delete_table_row', () => undefined)
    ipc.override('fetch_result_window', () => {
      throw new Error('offline')
    })
    setupEditableResult(DELETE_LOAD_FAIL_TAB_ID, {
      ...withRows([]),
      view: {
        slot: { viewRowCount: INITIAL_ROW_COUNT },
        checked: { ranges: ALL_THREE_ROWS_RANGE },
      },
    })

    expect(
      await useQueryStore
        .getState()
        .deleteResultRows(activeQuerySurfaceRef(DELETE_LOAD_FAIL_TAB_ID))
    ).toBe(0)
    expect(ipc.payloads('delete_table_row')).toEqual([])
    await expectToast('error', 'offline')
  })

  it('routes results_expired while loading checked rows to the expired block', async () => {
    ipc.override('fetch_result_window', () => {
      throw new Error('results_expired: gone')
    })
    setupEditableResult(DELETE_EXPIRED_TAB_ID, {
      ...withRows([]),
      view: {
        slot: { viewRowCount: INITIAL_ROW_COUNT },
        checked: { ranges: ALL_THREE_ROWS_RANGE },
      },
    })

    expect(
      await useQueryStore.getState().deleteResultRows(activeQuerySurfaceRef(DELETE_EXPIRED_TAB_ID))
    ).toBe(0)
    expect(flat(DELETE_EXPIRED_TAB_ID).view.residency.isExpired).toBe(true)
  })

  it('stops on the first failed delete and tombstones only the deleted subset', async () => {
    let callCount = 0
    ipc.override('delete_table_row', () => {
      callCount += 1
      if (callCount === SECOND_DELETE_CALL_NUMBER) throw new Error('FK constraint')
      return undefined
    })
    stubRemovedResponse()
    useToastStore.setState({ toasts: [] })
    setupEditableResult(DELETE_PARTIAL_ERR_TAB_ID)

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_PARTIAL_ERR_TAB_ID))

    expect(count).toBe(1)
    expect(ipc.payloads('remove_result_rows')).toEqual([
      expect.objectContaining({ baseIndices: [0] }),
    ])
    const result = flat(DELETE_PARTIAL_ERR_TAB_ID)
    expect(result.view.edit.saveError).toBe('FK constraint')
    await expectToast('error', 'FK constraint')
    expect(
      useToastStore
        .getState()
        .toasts.some((toast) => toast.variant === 'success' && toast.title === 'Rows deleted')
    ).toBe(false)
  })

  it('records the error and tombstones nothing when the first delete fails', async () => {
    ipc.override('delete_table_row', () => {
      throw new Error('access denied')
    })
    setupEditableResult(DELETE_FIRST_ERR_TAB_ID)

    const count = await useQueryStore
      .getState()
      .deleteResultRows(activeQuerySurfaceRef(DELETE_FIRST_ERR_TAB_ID))

    expect(count).toBe(0)
    expect(ipc.payloads('remove_result_rows')).toEqual([])
    const result = flat(DELETE_FIRST_ERR_TAB_ID)
    expect(result.rows).toEqual(DELETION_ROWS)
    expect(result.view.edit.saveError).toBe('access denied')
    await expectToast('error', 'access denied')
  })
})
