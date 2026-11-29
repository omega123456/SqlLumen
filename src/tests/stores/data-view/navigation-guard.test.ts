import { getActiveResult } from '../../../stores/query-store'
import { describe, it, expect, vi } from 'vitest'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { flat } from '../../helpers/query-test-utils'
import { ipc, expectToast } from '../../ipc-mock'
import {
  beginEditingFirstRow,
  executeAndAnalyze,
  mockAnalyzeResult,
  mockTableColumns,
  registerQueryEditStoreSetup,
} from '../../helpers/query-store-fixtures'
import { TEST_TAB_ID } from '../../helpers/test-constants'

registerQueryEditStoreSetup()

describe('requestNavigationAction', () => {
  it('executes action immediately when no pending edits', async () => {
    await executeAndAnalyze()
    const action = vi.fn()
    useQueryStore.getState().requestNavigationAction(activeQuerySurfaceRef(TEST_TAB_ID), action)
    expect(action).toHaveBeenCalledOnce()
  })

  it('executes immediately and clears editState when editState has no modifications', async () => {
    await beginEditingFirstRow()

    const action = vi.fn()
    useQueryStore.getState().requestNavigationAction(activeQuerySurfaceRef(TEST_TAB_ID), action)
    expect(action).toHaveBeenCalledOnce()

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
  })

  it('defers action when there are pending edits', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Changed' })

    const action = vi.fn()
    useQueryStore.getState().requestNavigationAction(activeQuerySurfaceRef(TEST_TAB_ID), action)
    expect(action).not.toHaveBeenCalled()
    expect(
      getActiveResult(useQueryStore.getState().getTabState(TEST_TAB_ID)).view.prompts
        .pendingNavigation
    ).toBeTruthy()
  })
})

describe('confirmNavigation', () => {
  it('saves and executes pending action when shouldSave is true', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Saved' })

    const action = vi.fn()
    useQueryStore.getState().requestNavigationAction(activeQuerySurfaceRef(TEST_TAB_ID), action)
    expect(action).not.toHaveBeenCalled()

    await useQueryStore.getState().confirmNavigation(activeQuerySurfaceRef(TEST_TAB_ID), true)
    expect(action).toHaveBeenCalledOnce()
    expect(
      getActiveResult(useQueryStore.getState().getTabState(TEST_TAB_ID)).view.prompts
        .pendingNavigation
    ).toBeNull()
  })

  it('keeps the edit and the pending action when a date value is invalid', async () => {
    const datedColumns = mockTableColumns.map((column) =>
      column.name === 'name' ? { ...column, dataType: 'DATE' } : column
    )
    ipc.override('analyze_query_for_edit', () => [
      { ...mockAnalyzeResult[0], columns: datedColumns },
    ])
    await beginEditingFirstRow({ columnIndex: 1, value: 'not a date' })
    const action = vi.fn()
    useQueryStore.getState().requestNavigationAction(activeQuerySurfaceRef(TEST_TAB_ID), action)

    await useQueryStore.getState().confirmNavigation(activeQuerySurfaceRef(TEST_TAB_ID), true)

    expect(action).not.toHaveBeenCalled()
    expect(ipc.calls('update_table_row')).toHaveLength(0)
    expect(flat(TEST_TAB_ID).view.edit.state?.currentValues.name).toBe('not a date')
    await expectToast('error', 'Invalid date value')
  })

  it('discards and executes pending action when shouldSave is false', async () => {
    await beginEditingFirstRow()
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Discardable')

    const action = vi.fn()
    useQueryStore.getState().requestNavigationAction(activeQuerySurfaceRef(TEST_TAB_ID), action)

    await useQueryStore.getState().confirmNavigation(activeQuerySurfaceRef(TEST_TAB_ID), false)
    expect(action).toHaveBeenCalledOnce()
    expect(flat(TEST_TAB_ID).rows[0][1]).toBe('Alice')
  })
})

describe('cancelNavigation', () => {
  it('clears pendingNavigationAction', async () => {
    await beginEditingFirstRow({ columnIndex: 1, value: 'Changed' })

    const action = vi.fn()
    useQueryStore.getState().requestNavigationAction(activeQuerySurfaceRef(TEST_TAB_ID), action)
    useQueryStore.getState().cancelNavigation(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(
      getActiveResult(useQueryStore.getState().getTabState(TEST_TAB_ID)).view.prompts
        .pendingNavigation
    ).toBeNull()
    expect(action).not.toHaveBeenCalled()
  })
})
