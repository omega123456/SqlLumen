import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DataFormView } from '../../../../components/shared/data-view/DataFormView'
import { applySavedRowValues } from '../../../../lib/result-window-cache'
import { useQueryStore } from '../../../../stores/query-store'
import type {
  ColumnMeta,
  ForeignKeyColumnInfo,
  TableDataColumnMeta,
  RowEditState,
} from '../../../../types/schema'
import {
  makeTabState,
  mergedTabStateOverrides,
  type MakeTabStateOverrides,
} from '../../../helpers/query-test-utils'
import { dataViewResult, seedDataView } from '../../../helpers/data-view-test-utils'
import { ipc } from '../../../ipc-mock'
import {
  loadTablePage,
  setupTestConnection,
  tablePageResponse,
  type TablePageFixture,
} from '../../../helpers/table-data-test-utils'
import { makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { stubClipboard } from '../../../helpers/dom-test-utils'
import { useTableDataViewSource } from '../../../../components/table-data/table-data-tab/table-data-view-source'
import { useTableDataStore } from '../../../../stores/table-data-store'
import {
  ALL_COLUMNS_EDITABLE,
  CLONE_DRAFT_ROW_INDEX,
  EMAIL_COLUMN_INDEX,
  FAR_ROW_INDEX,
  FAR_ROW_WINDOW,
  FAR_VIEW_ROW_COUNT,
  FORM_COLUMNS,
  FORM_ROWS,
  FORM_ROW_COUNT,
  FOURTH_ROW_INDEX,
  JOINED_COLUMN_BINDINGS,
  JOINED_ROWS,
  NAME_AND_EMAIL_EDITABLE,
  NUMERIC_NAME,
  NUMERIC_NAME_ROWS,
  OTHER_SAVED_BASE_INDEX,
  PAGED_PAGE_SIZE,
  PAGED_ROWS,
  SECOND_PAGE,
  TEMPORAL_COLUMN_BINDINGS,
  TEMPORAL_EDITABLE_COLUMNS,
  THIRD_ROW_INDEX,
  UNFETCHABLE_ROW_INDEX,
  USERS_COLUMN_BINDINGS,
} from './DataFormView.fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../../helpers/test-constants'

interface FormFixtureProps {
  columns: ColumnMeta[]
  rows: unknown[][]
  totalRows?: number
  selectedRowIndex: number | null
  tabId?: string
  draftRow?: unknown[] | null
  editMode?: string | null
  editableColumnMap?: Map<number, boolean>
  editState?: RowEditState | null
  editingRowIndex?: number | null
  editingBaseIndex?: number | null
  editTableColumns?: TableDataColumnMeta[]
  editForeignKeys?: ForeignKeyColumnInfo[]
  editColumnBindings?: Map<number, string>
}

/** Fixture element: renderForm reads its props, seeds the store and renders the shared form. */
function ResultFormView(props: FormFixtureProps) {
  void props
  return null
}

function editedCell(columnIndex: number): unknown {
  const view = dataViewResult()
  const columnName = view.editTarget.bindings.get(columnIndex) ?? ''
  return view.edit.state?.currentValues[columnName]
}

function renderForm(element: React.ReactElement<FormFixtureProps>) {
  const { rows, totalRows, ...fixture } = element.props
  const source = seedDataView({ ...fixture, rows: rows, viewRowCount: totalRows ?? rows.length })
  return render(<DataFormView source={source} />)
}

const mockClipboardWriteText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue()
stubClipboard({ writeText: mockClipboardWriteText })

const columns = FORM_COLUMNS
const rows = FORM_ROWS

const defaultProps: {
  columns: typeof columns
  rows: typeof rows
  selectedRowIndex: number | null
  totalRows: number
  tabId: string
} = {
  columns: columns,
  rows: rows,
  selectedRowIndex: 0,
  totalRows: FORM_ROW_COUNT,
  tabId: TEST_TAB_ID,
}

/** Helper to build a complete tab state for the query store. */
function buildTabState(overrides: MakeTabStateOverrides = {}) {
  return makeTabState(
    mergedTabStateOverrides(
      {
        status: 'success' as const,
        view: {
          mode: 'form' as const,
          slot: { columns: columns, totalRows: FORM_ROW_COUNT, queryId: 'q1' },
          selection: { rowIndex: 0 },
        },
        rows: rows,
        executionTimeMs: 10,
        affectedRows: 0,
      },
      overrides
    )
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockClipboardWriteText.mockResolvedValue()
  stubClipboard({ writeText: mockClipboardWriteText })
  useQueryStore.setState({
    tabs: {
      [TEST_TAB_ID]: buildTabState(),
    },
  })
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

// ---------------------------------------------------------------------------
// Edit Mode Tests
// ---------------------------------------------------------------------------

const editTableColumns: TableDataColumnMeta[] = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'INT',
    isNullable: false,
    isPrimaryKey: true,
    isAutoIncrement: true,
  }),
  makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
  makeTableColumnMeta({ name: 'email', dataType: 'VARCHAR' }),
]

// Only 'name' (col 1) and 'email' (col 2) are editable; 'id' (col 0) is not
const editableColumnMap = NAME_AND_EMAIL_EDITABLE

const baseEditState: RowEditState = {
  rowKey: { id: 1 },
  originalValues: { name: 'Alice', email: 'alice@example.com' },
  currentValues: { name: 'Alice', email: 'alice@example.com' },
  modifiedColumns: new Set<string>(),
  isNewRow: false,
}

interface EditProps {
  editMode: string | null
  editableColumnMap: Map<number, boolean>
  editColumnBindings: Map<number, string>
  editState: RowEditState | null
  editingRowIndex: number | null
  editTableColumns: TableDataColumnMeta[]
  [key: string]: unknown
}

function buildEditProps(overrides: Partial<EditProps> = {}): EditProps {
  return {
    editMode: 'users',
    editableColumnMap: editableColumnMap,
    editColumnBindings: USERS_COLUMN_BINDINGS,
    editState: baseEditState,
    editingRowIndex: 0,
    editTableColumns: editTableColumns,
    ...overrides,
  }
}

describe('DataFormView — Edit Mode', () => {
  it('renders lock icon on non-editable columns', () => {
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps()} />)
    expect(screen.getByTestId('lock-icon-id')).toBeInTheDocument()
    // Editable columns should not have lock icons
    expect(screen.queryByTestId('lock-icon-name')).not.toBeInTheDocument()
    expect(screen.queryByTestId('lock-icon-email')).not.toBeInTheDocument()
  })

  it('uses the blob viewer as the edit affordance for bound binary columns', async () => {
    const user = userEvent.setup()
    const blobColumns: ColumnMeta[] = [
      { name: 'id', dataType: 'INT' },
      { name: 'photo', dataType: 'BLOB' },
    ]
    const blobRows: unknown[][] = [[1, 'SGVsbG8=']]
    const blobEditColumns: TableDataColumnMeta[] = [
      makeTableColumnMeta({
        name: 'id',
        dataType: 'INT',
        isNullable: false,
        isPrimaryKey: true,
        isAutoIncrement: true,
      }),
      makeTableColumnMeta({ name: 'photo', dataType: 'BLOB', isBinary: true }),
    ]

    renderForm(
      <ResultFormView
        {...defaultProps}
        columns={blobColumns}
        rows={blobRows}
        totalRows={1}
        {...buildEditProps({
          editableColumnMap: new Map([
            [0, false],
            [1, false],
          ]),
          editColumnBindings: new Map([
            [0, 'id'],
            [1, 'photo'],
          ]),
          editTableColumns: blobEditColumns,
        })}
      />
    )

    expect(screen.queryByTestId('lock-icon-photo')).not.toBeInTheDocument()
    expect(screen.getByTestId('btn-blob-view-photo')).toBeInTheDocument()

    await user.click(screen.getByTestId('btn-blob-view-photo'))
    expect(await screen.findByTestId('blob-viewer-dialog')).toBeInTheDocument()
  })

  it('keeps the blob viewer reachable for read-only query-result blobs based on result column data type', async () => {
    const user = userEvent.setup()
    const blobColumns: ColumnMeta[] = [
      { name: 'id', dataType: 'INT' },
      { name: 'photo', dataType: 'BLOB' },
    ]
    const blobRows: unknown[][] = [[1, 'SGVsbG8=']]

    renderForm(
      <ResultFormView
        {...defaultProps}
        columns={blobColumns}
        rows={blobRows}
        totalRows={1}
        selectedRowIndex={0}
        editMode={null}
      />
    )

    expect(screen.getByTestId('btn-blob-view-photo')).toBeInTheDocument()

    await user.click(screen.getByTestId('btn-blob-view-photo'))
    expect(await screen.findByTestId('blob-viewer-dialog')).toBeInTheDocument()
  })

  it('renders non-editable columns as read-only divs and editable as inputs', () => {
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps()} />)
    // id (non-editable) should be a read-only div
    const idField = screen.getByTestId('form-input-id')
    expect(idField.tagName).toBe('DIV')
    // name (editable) should be an input
    const nameField = screen.getByTestId('form-input-name')
    expect(nameField.tagName).toBe('INPUT')
  })

  it('populates editable inputs with current values', () => {
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps()} />)
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    expect(nameInput.value).toBe('Alice')
    const emailInput = screen.getByTestId<HTMLInputElement>('form-input-email')
    expect(emailInput.value).toBe('alice@example.com')
  })

  it('calls onUpdateCell when input value changes', () => {
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps()} />)
    fireEvent.change(screen.getByTestId('form-input-name'), { target: { value: 'Bob' } })
    expect(editedCell(1)).toEqual('Bob')
  })

  it('renders FK lookup trigger for editable FK fields when row data is available', () => {
    renderForm(
      <ResultFormView
        {...defaultProps}
        {...buildEditProps({
          editForeignKeys: [
            {
              columnName: 'email',
              referencedDatabase: TEST_DATABASE,
              referencedTable: 'users',
              referencedColumn: 'id',
              constraintName: 'fk_users_email',
            },
          ],
        })}
      />
    )

    expect(screen.getByTestId('fk-lookup-trigger')).toBeInTheDocument()
  })

  it('uses bound source values for aliased editable fields', () => {
    const aliasColumns: ColumnMeta[] = [
      { name: 'user_id', dataType: 'INT' },
      { name: 'name', dataType: 'VARCHAR' },
      { name: 'email', dataType: 'VARCHAR' },
    ]
    const aliasRows = [[1, 'Alice', 'alice@example.com']]
    const aliasEditState: RowEditState = {
      rowKey: { id: 1 },
      originalValues: { id: 1, name: 'Alice', email: 'alice@example.com' },
      currentValues: { id: 5, name: 'Alice', email: 'alice@example.com' },
      modifiedColumns: new Set(['id']),
      isNewRow: false,
    }

    renderForm(
      <ResultFormView
        {...defaultProps}
        columns={aliasColumns}
        rows={aliasRows}
        {...buildEditProps({
          editableColumnMap: ALL_COLUMNS_EDITABLE,
          editColumnBindings: USERS_COLUMN_BINDINGS,
          editState: aliasEditState,
        })}
      />
    )

    const userIdInput = screen.getByTestId<HTMLInputElement>('form-input-user_id')
    expect(userIdInput.value).toBe('5')
  })

  it('does not render unbound duplicate columns as editable during aliased join editing', () => {
    const joinedColumns: ColumnMeta[] = [
      { name: 'id', dataType: 'INT' },
      { name: 'user_id', dataType: 'INT' },
      { name: 'name', dataType: 'VARCHAR' },
    ]
    const joinedRows = JOINED_ROWS
    const joinedEditState: RowEditState = {
      rowKey: { id: 1 },
      originalValues: { id: 1, name: 'Alice' },
      currentValues: { id: 5, name: 'Alice' },
      modifiedColumns: new Set(['id']),
      isNewRow: false,
    }

    renderForm(
      <ResultFormView
        {...defaultProps}
        columns={joinedColumns}
        rows={joinedRows}
        totalRows={1}
        {...buildEditProps({
          editableColumnMap: NAME_AND_EMAIL_EDITABLE,
          editColumnBindings: JOINED_COLUMN_BINDINGS,
          editState: joinedEditState,
        })}
      />
    )

    expect(screen.getByTestId('form-input-id').tagName).toBe('DIV')
    expect(screen.getByTestId<HTMLInputElement>('form-input-user_id').value).toBe('5')
  })

  it('starts editing the shown row when an editable input receives focus', () => {
    renderForm(
      <ResultFormView
        {...defaultProps}
        {...buildEditProps({ editState: null, editingRowIndex: null })}
      />
    )
    fireEvent.focus(screen.getByTestId('form-input-name'))
    expect(dataViewResult().edit).toMatchObject({ rowIndex: 0, baseIndex: 0 })
    expect(dataViewResult().edit.state?.currentValues.name).toBe('Alice')
  })

  it('fetches a row outside the loaded pages when navigating to it', async () => {
    ipc.overridePayload('fetch_result_window', (args) => ({
      offset: args?.offset,
      ...FAR_ROW_WINDOW,
    }))
    renderForm(
      <ResultFormView
        {...defaultProps}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={FAR_ROW_INDEX}
      />
    )
    expect(await screen.findByTestId('form-record-label')).toHaveTextContent(
      /^Record 3,?500 of 4,?000$/
    )
    await waitFor(() => expect(screen.getByTestId('form-input-name')).toHaveTextContent('Far'))
    expect(ipc.payloads('fetch_result_window')[0]).toMatchObject({
      offset: FAR_ROW_INDEX,
      limit: 1,
    })
  })

  it('shows a saved edit of a fetched row outside the loaded pages', async () => {
    ipc.overridePayload('fetch_result_window', (args) => ({
      offset: args?.offset,
      ...FAR_ROW_WINDOW,
    }))
    renderForm(
      <ResultFormView
        {...defaultProps}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={FAR_ROW_INDEX}
      />
    )
    await waitFor(() => expect(screen.getByTestId('form-input-name')).toHaveTextContent('Far'))

    // The store saved the row: base index 3499, column 1 changed.
    act(() => {
      applySavedRowValues({
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        queryId: 'q-grid',
        baseIndex: FAR_ROW_INDEX,
        updates: { 1: 'Farther' },
      })
    })
    await waitFor(() => expect(screen.getByTestId('form-input-name')).toHaveTextContent('Farther'))
    // A save of another row leaves the shown row alone.
    act(() => {
      applySavedRowValues({
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        queryId: 'q-grid',
        baseIndex: OTHER_SAVED_BASE_INDEX,
        updates: { 1: 'Other' },
      })
    })
    expect(screen.getByTestId('form-input-name')).toHaveTextContent('Farther')
    expect(ipc.payloads('fetch_result_window')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        queryId: 'q-grid',
        viewVersion: 1,
        offset: FAR_ROW_INDEX,
        limit: 1,
      },
    ])
  })

  it('routes results_expired while fetching the row to the expired block', async () => {
    ipc.override('fetch_result_window', () => {
      throw new Error('results_expired: gone')
    })
    renderForm(
      <ResultFormView
        {...defaultProps}
        rows={[]}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={UNFETCHABLE_ROW_INDEX}
      />
    )
    await waitFor(() =>
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].results[0].view.residency.isExpired).toBe(
        true
      )
    )
  })

  it('logs and keeps the form empty when the row cannot be fetched', async () => {
    ipc.override('fetch_result_window', () => {
      throw new Error('offline')
    })
    renderForm(
      <ResultFormView
        {...defaultProps}
        rows={[]}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={UNFETCHABLE_ROW_INDEX}
      />
    )
    await waitFor(() =>
      expect(ipc.payloads('log_frontend')).toEqual([
        { level: 'warn', message: '[data-form-view] could not load row 3001: offline' },
      ])
    )
  })

  it('shows the clone draft as a virtual row after the last view row', () => {
    renderForm(
      <ResultFormView
        {...defaultProps}
        draftRow={[null, 'Clone', 'clone@example.com']}
        selectedRowIndex={CLONE_DRAFT_ROW_INDEX}
      />
    )
    expect(screen.getByTestId('form-record-label')).toHaveTextContent(/^Record 6 of 6$/)
    expect(screen.getByTestId('form-input-name')).toHaveTextContent('Clone')
  })

  it('NULL toggle calls onUpdateCell with null when value is non-null', () => {
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps()} />)
    fireEvent.click(screen.getByTestId('btn-null-name'))
    expect(editedCell(1)).toEqual(null)
  })

  it('NULL toggle calls onUpdateCell with empty string when value is null', () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: null, email: 'alice@example.com' },
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    fireEvent.click(screen.getByTestId('btn-null-name'))
    // Toggling NULL off should set to empty string
    expect(editedCell(1)).toEqual('')
  })

  it('shows modified indicator when a column is modified', () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    expect(screen.getByTestId('modified-dot-name')).toBeInTheDocument()
    expect(screen.getByTestId('modified-note-name')).toBeInTheDocument()
    expect(screen.getByTestId('modified-note-name')).toHaveTextContent('Unsaved change detected')
    // Unmodified column should not have indicator
    expect(screen.queryByTestId('modified-dot-email')).not.toBeInTheDocument()
  })

  it('shows Save/Discard buttons when in edit mode', () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    expect(screen.getByTestId('btn-form-save')).toBeInTheDocument()
    expect(screen.getByTestId('btn-form-discard')).toBeInTheDocument()
  })

  it('saves the row when Save button is clicked', async () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    fireEvent.click(screen.getByTestId('btn-form-save'))
    await waitFor(() => expect(dataViewResult().edit.state).toBeNull())
    expect(ipc.payloads('update_table_row')).toEqual([
      expect.objectContaining({ updatedValues: { name: 'Modified' } }),
    ])
  })

  it('discards the row when Discard button is clicked', () => {
    // Need modifications so Discard button is enabled
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    fireEvent.click(screen.getByTestId('btn-form-discard'))
    expect(dataViewResult().edit.state).toBeNull()
  })

  it('auto-saves modifications and navigates in edit mode (not prompt)', async () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(
      <ResultFormView
        {...defaultProps}
        selectedRowIndex={THIRD_ROW_INDEX}
        {...buildEditProps({ editState })}
      />
    )
    fireEvent.click(screen.getByTestId('btn-form-next'))
    await waitFor(() => expect(dataViewResult().selection.rowIndex).toBe(FOURTH_ROW_INDEX))
    expect(ipc.payloads('update_table_row')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        database: 'db',
        table: 'users',
        primaryKeyColumns: ['id'],
        originalPrimaryKeyValues: { id: 1 },
        updatedValues: { name: 'Modified' },
      },
    ])
  })

  it('discards unmodified edit state and navigates directly in edit mode', () => {
    renderForm(
      <ResultFormView {...defaultProps} selectedRowIndex={THIRD_ROW_INDEX} {...buildEditProps()} />
    )
    fireEvent.click(screen.getByTestId('btn-form-next'))
    expect(dataViewResult().edit.state).toBeNull()
    expect(dataViewResult().selection.rowIndex).toBe(FOURTH_ROW_INDEX)
  })

  it('stays on record when auto-save fails during navigation', async () => {
    ipc.override('update_table_row', () => {
      throw new Error('save failed')
    })
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(
      <ResultFormView
        {...defaultProps}
        selectedRowIndex={THIRD_ROW_INDEX}
        {...buildEditProps({ editState })}
      />
    )
    fireEvent.click(screen.getByTestId('btn-form-next'))
    await waitFor(() => expect(dataViewResult().edit.saveError).toBe('save failed'))
    expect(dataViewResult().selection.rowIndex).toBe(THIRD_ROW_INDEX)
  })

  it('uses edit state values when actively editing the current row', () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'EditedName', email: 'edited@example.com' },
      modifiedColumns: new Set(['name', 'email']),
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    expect(nameInput.value).toBe('EditedName')
    const emailInput = screen.getByTestId<HTMLInputElement>('form-input-email')
    expect(emailInput.value).toBe('edited@example.com')
  })

  it('keeps the fallback row uncommitted to store selection while selectedRowIndex is null', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: buildTabState({
          view: { selection: { rowIndex: null } },
        }),
      },
    })

    renderForm(
      <ResultFormView
        {...defaultProps}
        selectedRowIndex={null}
        {...buildEditProps({ editState: null, editingRowIndex: null })}
      />
    )

    fireEvent.focus(screen.getByTestId('form-input-name'))

    const result = useQueryStore.getState().tabs[TEST_TAB_ID]?.results[0]
    expect(result?.view.selection.rowIndex).toBeNull()
    expect(screen.getByTestId('form-record-label')).toHaveTextContent(/^Record 1 of 5$/)
  })

  it('enum select onChange fires onUpdateCell with selected value', async () => {
    const user = userEvent.setup()
    const enumTableColumns: TableDataColumnMeta[] = [
      ...editTableColumns.slice(0, EMAIL_COLUMN_INDEX),
      makeTableColumnMeta({
        name: 'email',
        dataType: 'ENUM',
        enumValues: ['alice@example.com', 'bob@example.com', 'charlie@example.com'],
      }),
    ]
    renderForm(
      <ResultFormView
        {...defaultProps}
        {...buildEditProps({ editTableColumns: enumTableColumns })}
      />
    )
    await user.click(screen.getByTestId('form-input-email'))
    await user.click(screen.getByRole('option', { name: 'bob@example.com' }))
    expect(editedCell(EMAIL_COLUMN_INDEX)).toEqual('bob@example.com')
  })

  it('enum select onChange sends null when NULL sentinel is selected', async () => {
    const user = userEvent.setup()
    const enumTableColumns: TableDataColumnMeta[] = [
      ...editTableColumns.slice(0, EMAIL_COLUMN_INDEX),
      makeTableColumnMeta({
        name: 'email',
        dataType: 'ENUM',
        enumValues: ['alice@example.com', 'bob@example.com'],
      }),
    ]
    renderForm(
      <ResultFormView
        {...defaultProps}
        {...buildEditProps({ editTableColumns: enumTableColumns })}
      />
    )
    await user.click(screen.getByTestId('form-input-email'))
    await user.click(screen.getByRole('option', { name: 'NULL' }))
    expect(editedCell(EMAIL_COLUMN_INDEX)).toEqual(null)
  })

  it('NULL toggle on enum column restores enum fallback value', () => {
    const enumTableColumns: TableDataColumnMeta[] = [
      ...editTableColumns.slice(0, EMAIL_COLUMN_INDEX),
      makeTableColumnMeta({
        name: 'email',
        dataType: 'ENUM',
        enumValues: ['alice@example.com', 'bob@example.com'],
      }),
    ]
    // editState with email = null
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Alice', email: null },
    }
    renderForm(
      <ResultFormView
        {...defaultProps}
        {...buildEditProps({
          editTableColumns: enumTableColumns,
          editState: editState,
        })}
      />
    )
    // Toggle NULL off for email
    fireEvent.click(screen.getByTestId('btn-null-email'))
    // Should restore with first enum value
    expect(editedCell(EMAIL_COLUMN_INDEX)).toEqual('alice@example.com')
  })

  it('handles object values in editable input', () => {
    // Row has object value in name column
    const objRows: unknown[][] = [[1, { foo: 'bar' }, 'alice@example.com']]
    renderForm(
      <ResultFormView
        {...defaultProps}
        rows={objRows}
        totalRows={1}
        {...buildEditProps({
          editState: {
            ...baseEditState,
            originalValues: { name: { foo: 'bar' }, email: 'alice@example.com' },
            currentValues: { name: { foo: 'bar' }, email: 'alice@example.com' },
          },
        })}
      />
    )
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    expect(nameInput.value).toBe('{"foo":"bar"}')
  })

  it('handles numeric values in editable input', () => {
    // Row has number value in name column
    const numRows = NUMERIC_NAME_ROWS
    renderForm(
      <ResultFormView
        {...defaultProps}
        rows={numRows}
        totalRows={1}
        {...buildEditProps({
          editState: {
            ...baseEditState,
            originalValues: { name: NUMERIC_NAME, email: 'alice@example.com' },
            currentValues: { name: NUMERIC_NAME, email: 'alice@example.com' },
          },
        })}
      />
    )
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    expect(nameInput.value).toBe('42')
  })
})

// ---------------------------------------------------------------------------
// Temporal field rendering tests
// ---------------------------------------------------------------------------

const temporalColumns: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'created_at', dataType: 'DATETIME' },
  { name: 'birth_date', dataType: 'DATE' },
  { name: 'login_time', dataType: 'TIME' },
]

const temporalRows: unknown[][] = [[1, '2025-01-15 10:30:00', '1990-05-20', '14:30:00']]

const temporalTableColumns: TableDataColumnMeta[] = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'INT',
    isNullable: false,
    isPrimaryKey: true,
    isAutoIncrement: true,
  }),
  makeTableColumnMeta({ name: 'created_at', dataType: 'DATETIME' }),
  makeTableColumnMeta({ name: 'birth_date', dataType: 'DATE' }),
  makeTableColumnMeta({ name: 'login_time', dataType: 'TIME' }),
]

const temporalEditableMap = TEMPORAL_EDITABLE_COLUMNS

const temporalEditState: RowEditState = {
  rowKey: { id: 1 },
  originalValues: {
    created_at: '2025-01-15 10:30:00',
    birth_date: '1990-05-20',
    login_time: '14:30:00',
  },
  currentValues: {
    created_at: '2025-01-15 10:30:00',
    birth_date: '1990-05-20',
    login_time: '14:30:00',
  },
  modifiedColumns: new Set<string>(),
  isNewRow: false,
}

const temporalDefaultProps: {
  columns: typeof temporalColumns
  rows: typeof temporalRows
  selectedRowIndex: number | null
  totalRows: number
  tabId: string
} = {
  columns: temporalColumns,
  rows: temporalRows,
  selectedRowIndex: 0,
  totalRows: 1,
  tabId: TEST_TAB_ID,
}

function buildTemporalEditProps(overrides: Partial<EditProps> = {}): EditProps {
  return {
    editMode: 'testdb.events',
    editableColumnMap: temporalEditableMap,
    editColumnBindings: TEMPORAL_COLUMN_BINDINGS,
    editState: temporalEditState,
    editingRowIndex: 0,
    editTableColumns: temporalTableColumns,
    ...overrides,
  }
}

describe('DataFormView — Temporal Fields', () => {
  beforeEach(() => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: buildTabState({
          view: { slot: { columns: temporalColumns, totalRows: 1 } },
          rows: temporalRows,
        }),
      },
    })
  })

  it('copies NULL for null-value editable fields', async () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: null, email: 'alice@example.com' },
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    // Copy the name field which is null in edit state
    fireEvent.click(screen.getByTestId('btn-copy-name'))
    await waitFor(() => {
      expect(mockClipboardWriteText).toHaveBeenCalledWith('NULL')
    })
  })

  it('renders calendar button for DATETIME columns', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    expect(screen.getByTestId('calendar-btn-created_at')).toBeInTheDocument()
    expect(
      screen.getAllByLabelText('Open date picker').map((button) => button.dataset.testid)
    ).toEqual(['calendar-btn-created_at', 'calendar-btn-birth_date'])
  })

  it('renders clock button for TIME columns', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    expect(screen.getByTestId('calendar-btn-login_time')).toBeInTheDocument()
    expect(screen.getByLabelText('Open time picker')).toBeInTheDocument()
  })

  it('toggles NULL off with today date for temporal columns', () => {
    const nullEditState: RowEditState = {
      ...temporalEditState,
      currentValues: {
        created_at: null,
        birth_date: null,
        login_time: null,
      },
    }
    renderForm(
      <ResultFormView
        {...temporalDefaultProps}
        {...buildTemporalEditProps({
          editState: nullEditState,
        })}
      />
    )
    // Toggle NULL off for created_at (DATETIME column)
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    // Should be called with a date string (not empty string)
    expect(editedCell(1)).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/))
  })

  it('clicking calendar button opens date picker for non-null temporal field', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    // Click the calendar button for created_at (DATETIME) which is non-null
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    // The DateTimePicker should now be rendered (portal-based)
    // Verify picker controls appear (Apply / Cancel buttons from DateTimePicker)
    expect(screen.getByText('Apply')).toBeInTheDocument()
    expect(screen.getByText('Cancel')).toBeInTheDocument()
  })

  it('applying date picker value calls onUpdateCell and closes picker', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    // Open picker for created_at (DATETIME)
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByText('Apply')).toBeInTheDocument()
    // Click Apply to close the picker with the current value
    fireEvent.click(screen.getByText('Apply'))
    // onUpdateCell should have been called with the value
    expect(editedCell(1)).toEqual(expect.any(String))
    // Picker should be dismissed
    expect(screen.queryByText('Apply')).not.toBeInTheDocument()
  })

  it('toggling NULL on closes open picker for that field', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    // Open picker for created_at
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByText('Apply')).toBeInTheDocument()
    // Toggle NULL on for created_at
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    // Picker should be dismissed (toggling NULL closes open picker)
    expect(screen.queryByText('Apply')).not.toBeInTheDocument()
    // Should have set value to null
    expect(editedCell(1)).toEqual(null)
  })

  it('clicking temporal input opens picker on first focus (first-click-open)', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    const input = screen.getByTestId('form-input-created_at') // created_at DATETIME
    // Click the input — this fires focus + click; since input wasn't already focused,
    // the onClick handler should open the picker
    fireEvent.click(input)
    // DateTimePicker should now be visible
    expect(screen.getByText('Apply')).toBeInTheDocument()
  })

  it('blurring temporal input resets focus tracking', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    const input = screen.getByTestId('form-input-created_at') // created_at DATETIME
    // Focus and then blur to exercise the onBlur handler
    fireEvent.focus(input)
    fireEvent.blur(input)
    // No crash; the ref is reset — verify component is still rendered
    expect(screen.getByTestId('form-input-created_at')).toBeInTheDocument()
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
