import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ipc, expectToast } from '../../../../ipc-mock'
import type { FilterCondition } from '../../../../../types/schema'
import { DataViewBody } from '../../../../../components/shared/data-view/DataViewBody'
import { panelClassNameFor } from '../../../../../components/shared/data-view/body/data-view-body-model'
import {
  useQueryStore,
  querySurfaceRef,
  activeQuerySurfaceRef,
} from '../../../../../stores/query-store'
import {
  makeEditTable,
  makePrimaryKey,
  makeTableColumnMeta,
} from '../../../../helpers/column-meta-fixtures'
import * as FilterDialogModule from '../../../../../components/dialogs/FilterDialog'
import { useToastStore } from '../../../../../stores/toast-store'
import { tableSurfaceRef, useTableDataStore } from '../../../../../stores/table-data-store'
import { setViewMode } from '../../../../../stores/data-view/view-actions'
import { useTableDataViewSource } from '../../../../../components/table-data/table-data-tab/table-data-view-source'
import { loadTablePage, setupTestConnection } from '../../../../helpers/table-data-test-utils'
import { BODY_TAB_ID, NO_SLOTS, SECOND_ROW_ID } from './DataViewBody.fixtures'
import { mockDataViewSurfaceSpies, renderBody, setupBodyTab, viewOfBodyTab } from './test-helpers'

const TWO_ROW_RANGE_END = 2
const SAMPLE_GRID_ROW_COUNT = 3

describe('DataViewBody', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useQueryStore.setState({ tabs: {} })
    useToastStore.setState({ toasts: [] })
    mockDataViewSurfaceSpies()
  })

  it('switching view mode changes the rendered view', async () => {
    const user = userEvent.setup()
    setupBodyTab()
    renderBody()
    act(() => useQueryStore.getState().setViewMode(activeQuerySurfaceRef(BODY_TAB_ID), 'form'))
    expect(await screen.findByTestId('form-view')).toHaveTextContent('Form surface: tab-1')
    act(() => useQueryStore.getState().setViewMode(activeQuerySurfaceRef(BODY_TAB_ID), 'text'))
    await user.click(document.body)
    expect(await screen.findByTestId('text-view')).toHaveTextContent('Text surface: tab-1')
  })

  it('keeps the grid instance and checked rows across a grid to form to grid switch', async () => {
    setupBodyTab()
    renderBody()
    const gridBeforeSwitch = screen.getByTestId('grid-view')
    act(() =>
      useQueryStore
        .getState()
        .setCheckedRanges(activeQuerySurfaceRef(BODY_TAB_ID), [[0, TWO_ROW_RANGE_END]])
    )

    act(() => useQueryStore.getState().setViewMode(activeQuerySurfaceRef(BODY_TAB_ID), 'form'))
    expect(await screen.findByTestId('form-view')).toBeVisible()
    expect(gridBeforeSwitch).not.toBeVisible()

    act(() => useQueryStore.getState().setViewMode(activeQuerySurfaceRef(BODY_TAB_ID), 'grid'))
    expect(screen.getByTestId('grid-view')).toBe(gridBeforeSwitch)
    expect(gridBeforeSwitch).toBeVisible()
    expect(screen.queryByTestId('form-view')).not.toBeInTheDocument()
    expect(viewOfBodyTab().checked.ranges).toEqual([[0, TWO_ROW_RANGE_END]])
  })

  it('paint- and layout-contains a mounted grid view so it does not invalidate Monaco siblings', () => {
    const gridPanelUtilities = panelClassNameFor('grid', SAMPLE_GRID_ROW_COUNT).split(' ')

    expect(gridPanelUtilities).toEqual(
      expect.arrayContaining(['contain-layout', 'contain-paint', 'contain-style', 'isolate'])
    )
  })

  it('applies and cancels filter dialog interactions', async () => {
    const user = userEvent.setup()
    vi.spyOn(FilterDialogModule, 'FilterDialog').mockImplementation((props) => {
      if (!props.isOpen) return <></>
      const applyConditions: FilterCondition[] = [
        { column: 'name', operator: '==', value: 'Alice' },
      ]
      return (
        <div data-testid="filter-dialog-mock">
          <button data-testid="filter-dialog-apply" onClick={() => props.onApply(applyConditions)}>
            Apply
          </button>
          <button data-testid="filter-dialog-cancel" onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      )
    })
    setupBodyTab()
    renderBody()

    await user.click(screen.getByTestId('btn-filter'))
    expect(screen.getByTestId('filter-dialog-mock')).toBeInTheDocument()

    await user.click(screen.getByTestId('filter-dialog-apply'))

    await waitFor(() => {
      expect(ipc.payloads('set_result_view')[0]).toMatchObject({
        viewSpec: { filters: [{ column: 'name', operator: '==', value: 'Alice' }] },
      })
    })

    await user.click(screen.getByTestId('btn-filter'))
    await user.click(screen.getByTestId('filter-dialog-cancel'))

    await waitFor(() => {
      expect(screen.queryByTestId('filter-dialog-mock')).not.toBeInTheDocument()
    })
  })

  it('wires the unsaved changes dialog to save, discard and cancel', async () => {
    const user = userEvent.setup()
    const navigate = vi.fn()
    setupBodyTab({
      view: {
        slot: {
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'created_at', dataType: 'DATE' },
          ],
        },
        editTarget: {
          tableName: 'users',
          tables: {
            users: makeEditTable({
              database: 'app',
              table: 'users',
              columns: [makeTableColumnMeta({ name: 'created_at', dataType: 'date' })],
              primaryKey: makePrimaryKey(['id'], { hasAutoIncrement: false }),
            }),
          },
        },
        edit: {
          rowIndex: 0,
          baseIndex: 0,
          state: {
            rowKey: { id: 1 },
            originalValues: { id: 1, created_at: '2025-01-01' },
            currentValues: { id: 1, created_at: 'not-a-date' },
            modifiedColumns: new Set(['created_at']),
            isNewRow: false,
          },
          saveError: 'cannot save yet',
        },
        prompts: { pendingNavigation: navigate },
      },
      rows: [[1, '2025-01-01']],
    })
    renderBody()

    expect(screen.getByTestId('unsaved-changes-dialog')).toBeInTheDocument()
    expect(screen.getByTestId('unsaved-changes-error')).toHaveTextContent('cannot save yet')

    await user.click(screen.getByTestId('btn-save-changes'))
    await expectToast('error', 'Invalid date value')
    expect(navigate).not.toHaveBeenCalled()

    await user.click(screen.getByTestId('btn-cancel-changes'))
    expect(viewOfBodyTab().prompts.pendingNavigation).toBeNull()
    expect(screen.queryByTestId('unsaved-changes-dialog')).not.toBeInTheDocument()

    act(() => {
      useQueryStore.getState().requestNavigationAction(querySurfaceRef(BODY_TAB_ID, 0), navigate)
    })
    await user.click(screen.getByTestId('btn-discard-changes'))
    expect(navigate).toHaveBeenCalledExactlyOnceWith()
    expect(viewOfBodyTab().edit.state).toBeNull()
  })
})

describe('DataViewBody on the table route', () => {
  const TABLE_TAB_ID = 'table-tab-1'

  function TableBody() {
    const source = useTableDataViewSource({ tabId: TABLE_TAB_ID, isActive: true, isView: false })
    return (
      <DataViewBody
        source={source}
        slots={NO_SLOTS}
        readiness={{ hasData: true, canInsertRows: true }}
        panelAttributes={{}}
      />
    )
  }

  beforeEach(() => {
    vi.restoreAllMocks()
    useTableDataStore.setState({ tabs: {} })
    setupTestConnection()
    ipc.override('get_table_foreign_keys', () => [])
  })

  it('keeps the grid mounted and hidden while the form view is shown, and unmounts the form', async () => {
    await act(async () => {
      await loadTablePage(TABLE_TAB_ID, {
        columns: [
          makeTableColumnMeta({ name: 'id', dataType: 'bigint', isPrimaryKey: true }),
          makeTableColumnMeta({ name: 'name', dataType: 'varchar' }),
        ],
        rows: [
          [1, 'Alice'],
          [SECOND_ROW_ID, 'Bob'],
        ],
        primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
      })
    })
    render(<TableBody />)
    const gridBeforeSwitch = await screen.findByTestId('table-data-grid')

    await act(async () => {
      setViewMode(tableSurfaceRef(TABLE_TAB_ID), 'form')
    })

    await waitFor(() => {
      expect(screen.getByTestId('table-data-form-view')).toBeVisible()
    })
    expect(gridBeforeSwitch).not.toBeVisible()

    await act(async () => {
      setViewMode(tableSurfaceRef(TABLE_TAB_ID), 'grid')
    })

    expect(screen.getByTestId('table-data-grid')).toBe(gridBeforeSwitch)
    expect(gridBeforeSwitch).toBeVisible()
    expect(screen.queryByTestId('table-data-form-view')).not.toBeInTheDocument()
  })
})
