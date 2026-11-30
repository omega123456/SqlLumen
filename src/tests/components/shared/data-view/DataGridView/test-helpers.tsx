import React from 'react'
import { act, render } from '@testing-library/react'
import { vi } from 'vitest'
import { DataGridView } from '../../../../../components/shared/data-view/DataGridView'
import * as CanvasBaseGridViewModule from '../../../../../components/shared/glide/CanvasBaseGridView'
import * as blobViewerDialogModule from '../../../../../components/dialogs/BlobViewerDialog'
import type { GridRowSource } from '../../../../../components/shared/glide/grid-row-source'
import { useQueryStore } from '../../../../../stores/query-store'
import { useToastStore } from '../../../../../stores/toast-store'
import type { ColumnMeta, RowEditState, TableDataColumnMeta } from '../../../../../types/schema'
import { ipc } from '../../../../ipc-mock'
import { requireDefined } from '../../../../helpers/assertion-utils'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import { replaceModuleExport } from '../../../../helpers/dom-test-utils'
import { seedDataView, type DataViewFixture } from '../../../../helpers/data-view-test-utils'
import { READ_ONLY_ROWS } from './DataGridView.fixtures'

export type Row = Record<string, unknown>

export type ClickGuardResult = {
  proceed: boolean
  targetRowIdx: number
  targetColIdx: number
  enableEditor: boolean
  restoreFocus?: boolean
}

export interface CapturedGridProps {
  rows: Row[]
  rowSource: GridRowSource<Row>
  columns: Array<{
    key: string
    displayName: string
    editable: boolean
    isBinary: boolean
    editorType?: string
    tableColumnMeta?: TableDataColumnMeta
  }>
  rowMarkers: string
  isEditMode: boolean
  initialCheckedRanges: Array<readonly [number, number]>
  resetSelectionKey: number
  editState: { currentValues: Row; originalValues: Row; isNewRow?: boolean } | null
  editableColumnKeys: Set<string>
  isModifiedCell: (row: Row, columnKey: string) => boolean
  onSortChange: (column: string | null, direction: 'ASC' | 'DESC' | null) => void
  onRowMarkerRangesChange: (ranges: Array<readonly [number, number]>) => void
  onCellClickGuard: (click: {
    rowIdx: number
    columnKey: string
    rowData: Row
    source?: 'grid-pointer' | 'keyboard'
  }) => Promise<ClickGuardResult>
  onCellClipboardEdit: (clipboardEdit: {
    rowIdx: number
    columnKey: string
    rowData: Row
    action: 'copy' | 'cut' | 'paste'
    text?: string | null
  }) => Promise<void>
  onCellSelectionChange?: (selection: { rowIdx: number; columnKey: string; rowData: Row }) => void
  onCellDoubleClick?: (rowData: Row, columnKey: string) => void
  onFkCellAction: (fkAction: {
    rowIdx: number
    columnKey: string
    rowData: Row
    source?: 'grid-pointer' | 'keyboard'
  }) => Promise<void>
  onSelectedCellChange: (position: { rowIdx: number; idx: number }) => void
  onRowsChange?: unknown
  onRowChanging: (from: number, to: number) => Promise<boolean>
  onCellValueChange: (rowIdx: number, columnKey: string, value: unknown) => void
  autoSizeConfig: {
    computeWidth: (column: { key: string; displayName: string }, rows: Row[]) => number
  }
  rowKeyGetter: (row: Row) => string
  getRowClass: (row: Row) => string | undefined
  selectedCellPosition: { rowIdx: number; idx: number } | null
  scrollToRowIndex: number | null
  testId: string
}

type CanvasGridProps = React.ComponentPropsWithoutRef<
  typeof CanvasBaseGridViewModule.CanvasBaseGridView
>
type CanvasGridRef = React.ComponentRef<typeof CanvasBaseGridViewModule.CanvasBaseGridView>
export type BlobDialogProps = React.ComponentProps<typeof blobViewerDialogModule.BlobViewerDialog>

let mockCanvasBaseGridView: ReturnType<
  typeof vi.fn<(props: CanvasGridProps & { ref?: React.Ref<CanvasGridRef> }) => React.JSX.Element>
>
let latestBlobDialogProps: BlobDialogProps | null = null

export function capturedBlobDialogProps(): BlobDialogProps | null {
  return latestBlobDialogProps
}

function rowsFromSource(source: GridRowSource<Row> | undefined): Row[] {
  if (!source) return []
  return Array.from({ length: source.rowCount }, (_, index) =>
    requireDefined(source.getRow(index), `row ${index}`)
  )
}

export function gridProps(): CapturedGridProps {
  const captured = lastGridProps<CapturedGridProps>(mockCanvasBaseGridView)
  return { ...captured, rows: rowsFromSource(captured.rowSource) }
}

export function lastSetResultViewPayload(): unknown {
  return ipc.lastPayload('set_result_view')
}

export function renderGrid(fixture: DataViewFixture) {
  const source = seedDataView(fixture)
  render(<DataGridView source={source} />)
  return source
}

export const readOnlyColumns: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'name', dataType: 'VARCHAR' },
]

export const readOnlyFixture: DataViewFixture = {
  columns: readOnlyColumns,
  rows: READ_ONLY_ROWS,
}

export const nameColumn: TableDataColumnMeta = makeTableColumnMeta({
  name: 'name',
  dataType: 'varchar',
  isPrimaryKey: true,
  isNullable: false,
})

export const cleanEditState: RowEditState = {
  rowKey: { name: 'Ada' },
  originalValues: { name: 'Ada' },
  currentValues: { name: 'Ada' },
  modifiedColumns: new Set(),
  isNewRow: false,
}

export const dirtyEditState: RowEditState = {
  ...cleanEditState,
  modifiedColumns: new Set(['name']),
}

export const editFixture: DataViewFixture = {
  columns: [{ name: 'name', dataType: 'VARCHAR' }],
  rows: [['Ada'], ['Bob']],
  selectedRowIndex: 0,
  editMode: 'people',
  editableColumnMap: new Map([[0, true]]),
  editState: cleanEditState,
  editingRowIndex: 0,
  editTableColumns: [nameColumn],
  editColumnBindings: new Map([[0, 'name']]),
}

export function editableColumnFixture(column: TableDataColumnMeta, value: string): DataViewFixture {
  return {
    ...editFixture,
    columns: [{ name: column.name, dataType: column.dataType.toUpperCase() }],
    rows: [[value]],
    editState: {
      rowKey: { [column.name]: value },
      originalValues: { [column.name]: value },
      currentValues: { [column.name]: value },
      modifiedColumns: new Set(),
      isNewRow: false,
    },
    editTableColumns: [column],
    editColumnBindings: new Map([[0, column.name]]),
  }
}

export async function clickCell(rowIdx: number, source?: 'keyboard'): Promise<ClickGuardResult> {
  const props = gridProps()
  let result: ClickGuardResult | undefined
  await act(async () => {
    result = await props.onCellClickGuard({
      rowIdx: rowIdx,
      columnKey: 'col_0',
      rowData: props.rows[rowIdx],
      source: source,
    })
  })
  return requireDefined(result, 'onCellClickGuard result')
}

export function failRowSaves() {
  ipc.override('update_table_row', () => {
    throw new Error('save failed')
  })
}

export function setupDataGridViewMocks() {
  useQueryStore.setState({ tabs: {} })
  useToastStore.setState({ toasts: [] })
  mockCanvasBaseGridView = vi.fn((props: CanvasGridProps & { ref?: React.Ref<CanvasGridRef> }) => (
    <div data-testid="mock-grid" data-row-count={props.rowSource?.rowCount ?? 0} />
  ))
  replaceModuleExport(
    CanvasBaseGridViewModule,
    'CanvasBaseGridView',
    React.forwardRef<CanvasGridRef, CanvasGridProps>((props, ref) =>
      mockCanvasBaseGridView({ ...props, ref })
    )
  )
  latestBlobDialogProps = null
  replaceModuleExport(blobViewerDialogModule, 'BlobViewerDialog', (props: BlobDialogProps) => {
    latestBlobDialogProps = props
    return props.isOpen ? <div data-testid="blob-viewer-dialog" /> : null
  })
}

export function teardownDataGridViewMocks() {
  vi.useRealTimers()
  vi.restoreAllMocks()
}
