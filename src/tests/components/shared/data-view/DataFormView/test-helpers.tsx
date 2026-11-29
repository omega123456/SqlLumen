import { vi } from 'vitest'
import { render } from '@testing-library/react'
import { DataFormView } from '../../../../../components/shared/data-view/DataFormView'
import { useQueryStore } from '../../../../../stores/query-store'
import type {
  ColumnMeta,
  ForeignKeyColumnInfo,
  TableDataColumnMeta,
  RowEditState,
} from '../../../../../types/schema'
import {
  makeTabState,
  mergedTabStateOverrides,
  type MakeTabStateOverrides,
} from '../../../../helpers/query-test-utils'
import { dataViewResult, seedDataView } from '../../../../helpers/data-view-test-utils'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { stubClipboard } from '../../../../helpers/dom-test-utils'
import {
  FORM_COLUMNS,
  FORM_ROWS,
  FORM_ROW_COUNT,
  NAME_AND_EMAIL_EDITABLE,
  TEMPORAL_COLUMN_BINDINGS,
  TEMPORAL_EDITABLE_COLUMNS,
  USERS_COLUMN_BINDINGS,
} from './DataFormView.fixtures'
import { TEST_TAB_ID } from '../../../../helpers/test-constants'

export interface FormFixtureProps {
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

export function editedCell(columnIndex: number): unknown {
  const view = dataViewResult()
  const columnName = view.editTarget.bindings.get(columnIndex) ?? ''
  return view.edit.state?.currentValues[columnName]
}

export function renderForm(element: React.ReactElement<FormFixtureProps>) {
  const { rows, totalRows, ...fixture } = element.props
  const source = seedDataView({ ...fixture, rows: rows, viewRowCount: totalRows ?? rows.length })
  return render(<DataFormView source={source} />)
}

export const mockClipboardWriteText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue()
export const columns = FORM_COLUMNS
export const rows = FORM_ROWS

export const defaultProps: {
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
export function buildTabState(overrides: MakeTabStateOverrides = {}) {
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

export function setUpDataFormViewTest(): void {
  vi.clearAllMocks()
  mockClipboardWriteText.mockResolvedValue()
  stubClipboard({ writeText: mockClipboardWriteText })
  useQueryStore.setState({
    tabs: {
      [TEST_TAB_ID]: buildTabState(),
    },
  })
}

// ---------------------------------------------------------------------------
// Edit Mode Tests
// ---------------------------------------------------------------------------

export const editTableColumns: TableDataColumnMeta[] = [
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
export const editableColumnMap = NAME_AND_EMAIL_EDITABLE

export const baseEditState: RowEditState = {
  rowKey: { id: 1 },
  originalValues: { name: 'Alice', email: 'alice@example.com' },
  currentValues: { name: 'Alice', email: 'alice@example.com' },
  modifiedColumns: new Set<string>(),
  isNewRow: false,
}

export interface EditProps {
  editMode: string | null
  editableColumnMap: Map<number, boolean>
  editColumnBindings: Map<number, string>
  editState: RowEditState | null
  editingRowIndex: number | null
  editTableColumns: TableDataColumnMeta[]
  [key: string]: unknown
}

export function buildEditProps(overrides: Partial<EditProps> = {}): EditProps {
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

// ---------------------------------------------------------------------------
// Temporal field rendering tests
// ---------------------------------------------------------------------------

export const temporalColumns: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'created_at', dataType: 'DATETIME' },
  { name: 'birth_date', dataType: 'DATE' },
  { name: 'login_time', dataType: 'TIME' },
]

export const temporalRows: unknown[][] = [[1, '2025-01-15 10:30:00', '1990-05-20', '14:30:00']]

export const temporalTableColumns: TableDataColumnMeta[] = [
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

export const temporalEditableMap = TEMPORAL_EDITABLE_COLUMNS

export const temporalEditState: RowEditState = {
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

export const temporalDefaultProps: {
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

export function buildTemporalEditProps(overrides: Partial<EditProps> = {}): EditProps {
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
