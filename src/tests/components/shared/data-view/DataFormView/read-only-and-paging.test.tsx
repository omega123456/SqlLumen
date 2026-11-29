import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataFormView } from '../../../../../components/shared/data-view/DataFormView'
import { dataViewResult } from '../../../../helpers/data-view-test-utils'
import { ipc } from '../../../../ipc-mock'
import {
  loadTablePage,
  setupTestConnection,
  tablePageResponse,
  type TablePageFixture,
} from '../../../../helpers/table-data-test-utils'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { stubClipboard } from '../../../../helpers/dom-test-utils'
import { useTableDataViewSource } from '../../../../../components/table-data/table-data-tab/table-data-view-source'
import { useTableDataStore } from '../../../../../stores/table-data-store'
import {
  FORM_ROW_COUNT,
  PAGED_PAGE_SIZE,
  PAGED_ROWS,
  SECOND_PAGE,
  THIRD_ROW_INDEX,
} from './DataFormView.fixtures'
import {
  renderForm,
  mockClipboardWriteText,
  defaultProps,
  setUpDataFormViewTest,
} from './test-helpers'
import { ResultFormView } from './test-constants'

stubClipboard({ writeText: mockClipboardWriteText })
beforeEach(() => {
  setUpDataFormViewTest()
})

describe('DataFormView', () => {
  it('shows the record label and values of the selected row, with NULL as text and the first row as fallback', () => {
    const selectedRow = renderForm(
      <ResultFormView {...defaultProps} selectedRowIndex={THIRD_ROW_INDEX} />
    )
    expect(screen.getByTestId('result-form-view')).toBeInTheDocument()
    expect(screen.getByTestId('form-record-label')).toHaveTextContent(/^Record 3 of 5$/)
    expect(screen.getByTestId('form-input-id')).toHaveTextContent('3')
    expect(screen.getByTestId('form-input-name')).toHaveTextContent('Charlie')
    expect(screen.getByTestId('form-input-email')).toHaveTextContent('charlie@example.com')
    selectedRow.unmount()

    const nullEmailRow = renderForm(<ResultFormView {...defaultProps} selectedRowIndex={1} />)
    expect(screen.getByTestId('form-input-email')).toHaveTextContent('NULL')
    nullEmailRow.unmount()

    renderForm(<ResultFormView {...defaultProps} selectedRowIndex={null} />)
    expect(screen.getByTestId('form-record-label')).toHaveTextContent(/^Record 1 of 5$/)
    expect(screen.getByTestId('form-input-id')).toHaveTextContent('1')
    expect(screen.getByTestId('form-input-name')).toHaveTextContent('Alice')
  })

  it('navigates with labelled buttons and disables Next on the last record', () => {
    const middleRecord = renderForm(
      <ResultFormView {...defaultProps} selectedRowIndex={THIRD_ROW_INDEX} />
    )
    expect(screen.getByLabelText('Previous record')).not.toBeDisabled()
    expect(screen.getByLabelText('Next record')).not.toBeDisabled()

    fireEvent.click(screen.getByTestId('btn-form-previous'))
    expect(dataViewResult().selection.rowIndex).toBe(1)
    fireEvent.click(screen.getByTestId('btn-form-next'))
    expect(dataViewResult().selection.rowIndex).toBe(THIRD_ROW_INDEX)
    middleRecord.unmount()

    renderForm(<ResultFormView {...defaultProps} selectedRowIndex={FORM_ROW_COUNT - 1} />)
    expect(screen.getByTestId('btn-form-next')).toBeDisabled()
  })

  it('renders with empty rows showing empty state', () => {
    renderForm(<ResultFormView {...defaultProps} rows={[]} totalRows={0} />)
    expect(screen.getByTestId('result-form-view')).toBeInTheDocument()
    expect(screen.getByText('No rows to display')).toBeInTheDocument()
  })
})

describe('DataFormView paging on the table route', () => {
  const PAGED_TAB_ID = 'table-tab-1'
  const FULL_PAGE: TablePageFixture = {
    columns: [
      makeTableColumnMeta({ name: 'id', dataType: 'INT', isPrimaryKey: true }),
      makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
    ],
    rows: PAGED_ROWS,
    primaryKey: { keyColumns: ['id'], hasAutoIncrement: false, isUniqueKeyFallback: false },
    pageSize: PAGED_PAGE_SIZE,
  }

  function PagedTableForm() {
    const source = useTableDataViewSource({ tabId: PAGED_TAB_ID, isActive: true, isView: false })
    return <DataFormView source={source} />
  }

  function pagedView() {
    return useTableDataStore.getState().tabs[PAGED_TAB_ID]
  }

  beforeEach(async () => {
    useTableDataStore.setState({ tabs: {} })
    setupTestConnection()
    ipc.override('get_table_foreign_keys', () => [])
    await act(async () => {
      await loadTablePage(PAGED_TAB_ID, FULL_PAGE)
    })
    ipc.overridePayload('fetch_table_page', (request) =>
      tablePageResponse({ ...FULL_PAGE, currentPage: Number(request.page) })
    )
  })

  it('crosses page edges, selecting the first row of the next page and the last row of the previous one', async () => {
    const user = userEvent.setup()
    await act(async () => {
      await useTableDataStore.getState().fetchPage(PAGED_TAB_ID, { page: 1, select: 'last' })
    })
    render(<PagedTableForm />)

    await user.click(await screen.findByTestId('btn-form-next'))

    await waitFor(() => expect(pagedView().page.currentPage).toBe(SECOND_PAGE))
    expect(pagedView().view.selection.rowIndex).toBe(0)

    await user.click(screen.getByTestId('btn-form-previous'))

    await waitFor(() => expect(pagedView().page.currentPage).toBe(1))
    expect(pagedView().view.selection.rowIndex).toBe(1)
  })
})
