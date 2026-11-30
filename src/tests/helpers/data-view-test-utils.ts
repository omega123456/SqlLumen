import { act } from '@testing-library/react'
import { querySurfaceRef, useQueryStore } from '../../stores/query-store'
import { buildBoundColumnIndexMap } from '../../lib/query-edit-utils'
import type { ViewRange } from '../../lib/result-window-cache'
import type {
  ColumnMeta,
  ForeignKeyColumnInfo,
  QueryTableEditInfo,
  ResultViewSort,
  RowEditState,
  SelectedCellInfo,
  TableDataColumnMeta,
} from '../../types/schema'
import type { ViewMode } from '../../types/shared-data-view'
import type { DataViewSource } from '../../components/shared/data-view/data-view-source'
import { queryDataViewSource } from '../../components/query-editor/result-panel/query-data-view-source'
import { makeEditTable, makePrimaryKey } from './column-meta-fixtures'
import { resultWith } from './query-store-fixtures'
import { makeTabState, seedResultRows } from './query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from './test-constants'

export {
  TEST_CONNECTION_ID as DATA_VIEW_CONNECTION_ID,
  TEST_TAB_ID as DATA_VIEW_TAB_ID,
} from './test-constants'
export const DATA_VIEW_QUERY_ID = 'q-grid'

export interface DataViewFixture {
  columns: ColumnMeta[]
  rows: unknown[][]
  viewRowCount?: number
  mode?: ViewMode
  draftRow?: unknown[] | null
  editMode?: string | null
  editableColumnMap?: Map<number, boolean>
  editState?: RowEditState | null
  editingRowIndex?: number | null
  editingBaseIndex?: number | null
  editTableColumns?: TableDataColumnMeta[]
  editForeignKeys?: ForeignKeyColumnInfo[]
  editColumnBindings?: Map<number, string>
  selectedRowIndex?: number | null
  selectedCell?: SelectedCellInfo | null
  sort?: ResultViewSort | null
  checkedRanges?: ViewRange[]
  editDatabase?: string
  editTable?: string
  truncated?: boolean
  isActive?: boolean
}

function editTableOf(fixture: DataViewFixture, editMode: string): QueryTableEditInfo {
  const tableColumns = fixture.editTableColumns ?? []
  const keyColumns = tableColumns
    .filter((column) => column.isPrimaryKey)
    .map((column) => column.name)
  return makeEditTable({
    database: fixture.editDatabase ?? 'db',
    table: fixture.editTable ?? editMode,
    columns: tableColumns,
    primaryKey: makePrimaryKey(keyColumns, { hasAutoIncrement: false }),
  })
}

function editTablesOf(fixture: DataViewFixture): Record<string, QueryTableEditInfo> {
  const editMode = fixture.editMode ?? null
  if (editMode === null) return {}
  return { [editMode]: editTableOf(fixture, editMode) }
}

function defaultEditingBaseIndex(fixture: DataViewFixture): number | null {
  if (fixture.editingBaseIndex !== undefined) return fixture.editingBaseIndex
  const editingRowIndex = fixture.editingRowIndex ?? null
  if (editingRowIndex === null) return null
  const isWithinRows = editingRowIndex < fixture.rows.length
  return isWithinRows ? editingRowIndex : null
}

function fixtureEdit(fixture: DataViewFixture) {
  return {
    state: fixture.editState ?? null,
    rowIndex: fixture.editingRowIndex ?? null,
    baseIndex: defaultEditingBaseIndex(fixture),
    draftRow: fixture.draftRow ?? null,
  }
}

function fixtureEditTarget(fixture: DataViewFixture) {
  const bindings = fixture.editColumnBindings ?? new Map<number, string>()
  return {
    tableName: fixture.editMode ?? null,
    tables: editTablesOf(fixture),
    foreignKeys: fixture.editForeignKeys ?? [],
    editableColumns: fixture.editableColumnMap ?? new Map(),
    bindings: bindings,
    boundIndexByName: buildBoundColumnIndexMap(bindings),
  }
}

function fixtureResult(fixture: DataViewFixture) {
  const viewRowCount = fixture.viewRowCount ?? fixture.rows.length
  return resultWith({
    resultStatus: 'success',
    truncated: fixture.truncated ?? false,
    view: {
      mode: fixture.mode ?? 'grid',
      slot: {
        columns: fixture.columns,
        queryId: DATA_VIEW_QUERY_ID,
        viewVersion: 1,
        viewRowCount: viewRowCount,
        totalRows: viewRowCount,
        connectionId: TEST_CONNECTION_ID,
      },
      selection: {
        rowIndex: fixture.selectedRowIndex ?? null,
        cell: fixture.selectedCell ?? null,
      },
      checked: { ranges: fixture.checkedRanges ?? [], viewVersion: 1 },
      spec: { sort: fixture.sort ?? null },
      edit: fixtureEdit(fixture),
      editTarget: fixtureEditTarget(fixture),
    },
  })
}

export function seedDataView(fixture: DataViewFixture): DataViewSource {
  const result = fixtureResult(fixture)
  const tab = makeTabState({
    tabStatus: 'success',
    connectionId: TEST_CONNECTION_ID,
  })
  act(() => {
    useQueryStore.setState((state) => ({
      tabs: { ...state.tabs, [TEST_TAB_ID]: { ...tab, results: [result] } },
    }))
  })
  seedResultRows({
    tabId: TEST_TAB_ID,
    resultIndex: 0,
    result: result,
    rows: fixture.rows,
    connectionId: TEST_CONNECTION_ID,
  })
  return queryDataViewSource({
    ref: querySurfaceRef(TEST_TAB_ID, 0),
    isActive: fixture.isActive ?? true,
    isTruncated: fixture.truncated ?? false,
    canEdit: fixture.editMode != null,
  })
}

export function dataViewResult() {
  return useQueryStore.getState().tabs[TEST_TAB_ID].results[0].view
}
