import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataToolbar } from '../../../../../components/shared/data-view/DataToolbar'
import {
  loadTablePage,
  setupTestConnection,
  tablePageResponse,
  type TablePageFixture,
} from '../../../../helpers/table-data-test-utils'
import { PAGED_TABLE_ROWS } from './DataToolbar.fixtures'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { useTableDataViewSource } from '../../../../../components/table-data/table-data-tab/table-data-view-source'
import { tableSurfaceRef, useTableDataStore } from '../../../../../stores/table-data-store'
import { insertDraftRow, updateCellValue } from '../../../../../stores/data-view/edit-actions'
import { setSelectedRow } from '../../../../../stores/data-view/view-actions'
import { updateView } from '../../../../../stores/data-view/route-registry'
import { ipc } from '../../../../ipc-mock'
import { setUpDataToolbarTest } from './test-helpers'
import { CLOSED_FILTER } from './test-constants'

beforeEach(() => {
  setUpDataToolbarTest()
})

describe('DataToolbar paging on the table route', () => {
  const PAGED_TAB_ID = 'table-tab-1'
  const PAGED_REF = tableSurfaceRef(PAGED_TAB_ID)
  const FULL_PAGE_SIZE = 2
  const SECOND_PAGE = 2
  const LARGE_PAGE_SIZE = 500
  const FULL_PAGE: TablePageFixture = {
    columns: [
      makeTableColumnMeta({ name: 'id', dataType: 'INT', isPrimaryKey: true }),
      makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
    ],
    rows: PAGED_TABLE_ROWS,
    primaryKey: { keyColumns: ['id'], hasAutoIncrement: false, isUniqueKeyFallback: false },
    pageSize: FULL_PAGE_SIZE,
  }

  function PagedTableToolbar() {
    const source = useTableDataViewSource({ tabId: PAGED_TAB_ID, isActive: true, isView: false })
    return (
      <DataToolbar
        source={source}
        editTarget={null}
        filter={CLOSED_FILTER}
        readiness={{ hasData: true, canInsertRows: true }}
      />
    )
  }

  function lastRequestedPage() {
    const requests = ipc.payloads<{ page: number; pageSize: number }>('fetch_table_page')
    return requests[requests.length - 1]
  }

  beforeEach(async () => {
    useTableDataStore.setState({ tabs: {} })
    setupTestConnection()
    ipc.override('get_table_foreign_keys', () => [])
    await act(async () => {
      await loadTablePage(PAGED_TAB_ID, FULL_PAGE)
    })
    ipc.overridePayload('fetch_table_page', (request) =>
      tablePageResponse({
        ...FULL_PAGE,
        currentPage: Number(request.page),
        pageSize: Number(request.pageSize),
      })
    )
  })

  it('keeps row-dependent toolbar actions disabled while restore is in flight', () => {
    act(() => {
      useTableDataStore.setState((state) => ({
        tabs: {
          [PAGED_TAB_ID]: {
            ...state.tabs[PAGED_TAB_ID],
            page: { ...state.tabs[PAGED_TAB_ID].page, isLoading: true },
          },
        },
      }))
      setSelectedRow(PAGED_REF, 0)
      updateView(PAGED_REF, {
        residency: { rows: { status: 'restoring', isActive: true, inactiveSince: null } },
      })
    })
    render(<PagedTableToolbar />)

    expect(screen.getByTestId('btn-add-row')).toBeDisabled()
    expect(screen.getByTestId('btn-clone-row')).toBeDisabled()
    expect(screen.getByTestId('btn-delete-row')).toBeDisabled()
    expect(screen.getByTestId('btn-refresh')).toBeDisabled()
    expect(screen.queryByTestId('btn-cancel-load')).not.toBeInTheDocument()
  })

  it('pages forward and back, changes the page size, and holds paging behind unsaved edits', async () => {
    const user = userEvent.setup()
    render(<PagedTableToolbar />)
    expect(screen.getByTestId('pagination-prev')).toBeDisabled()

    await user.click(screen.getByTestId('pagination-next'))
    await waitFor(() => expect(lastRequestedPage()).toMatchObject({ page: SECOND_PAGE }))
    await waitFor(() => expect(screen.getByTestId('pagination-prev')).not.toBeDisabled())

    await user.click(screen.getByTestId('pagination-prev'))
    await waitFor(() => expect(lastRequestedPage()).toMatchObject({ page: 1 }))

    await user.click(screen.getByTestId('page-size-select'))
    await user.click(screen.getByRole('option', { name: '500' }))
    await waitFor(() =>
      expect(lastRequestedPage()).toMatchObject({ page: 1, pageSize: LARGE_PAGE_SIZE })
    )

    const requestsBeforeEdit = [...ipc.payloads('fetch_table_page')]
    act(() => {
      insertDraftRow(PAGED_REF)
      updateCellValue(PAGED_REF, 1, 'Draft')
    })
    await user.click(screen.getByTestId('pagination-next'))

    expect(ipc.payloads('fetch_table_page')).toEqual(requestsBeforeEdit)
    expect(
      useTableDataStore.getState().tabs[PAGED_TAB_ID]?.view.prompts.pendingNavigation
    ).not.toBeNull()
  })
})
