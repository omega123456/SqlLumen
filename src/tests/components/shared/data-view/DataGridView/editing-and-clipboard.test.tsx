import { act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { expectToast, ipc } from '../../../../ipc-mock'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { dataViewResult, seedDataView } from '../../../../helpers/data-view-test-utils'
import { ADA_ROW_SAVE } from './DataGridView.fixtures'
import {
  clickCell,
  dirtyEditState,
  editableColumnFixture,
  editFixture,
  failRowSaves,
  gridProps,
  nameColumn,
  readOnlyColumns,
  renderGrid,
  setupDataGridViewMocks,
  teardownDataGridViewMocks,
} from './test-helpers'

beforeEach(setupDataGridViewMocks)
afterEach(teardownDataGridViewMocks)

describe('DataGridView editing', () => {
  it('commits per-cell edits through the store and ignores unknown column keys', () => {
    renderGrid(editFixture)
    expect(gridProps().onRowsChange).toBeUndefined()

    act(() => {
      gridProps().onCellValueChange(0, 'info', 'x')
    })
    expect(dataViewResult().edit.state?.currentValues).toEqual({ name: 'Ada' })

    act(() => {
      gridProps().onCellValueChange(0, 'col_0', 'Grace')
    })
    expect(dataViewResult().edit.state?.currentValues).toEqual({ name: 'Grace' })
  })

  it('syncs only the changed cell of a multi-column row', () => {
    renderGrid({
      ...editFixture,
      columns: readOnlyColumns,
      rows: [[1, 'Ada']],
      editState: {
        rowKey: { id: 1 },
        originalValues: { name: 'Ada' },
        currentValues: { name: 'Ada' },
        modifiedColumns: new Set(),
        isNewRow: false,
      },
      editTableColumns: [
        makeTableColumnMeta({ name: 'id', dataType: 'int', isPrimaryKey: true, isNullable: false }),
        makeTableColumnMeta({ name: 'name', dataType: 'varchar' }),
      ],
      editableColumnMap: new Map([
        [0, false],
        [1, true],
      ]),
      editColumnBindings: new Map([
        [0, 'id'],
        [1, 'name'],
      ]),
    })

    act(() => {
      gridProps().onCellValueChange(0, 'col_1', 'Grace')
    })

    expect(dataViewResult().edit.state?.currentValues).toEqual({ name: 'Grace' })
    expect(dataViewResult().edit.state?.modifiedColumns).toEqual(new Set(['name']))
  })

  it('keeps edit mode off and columns read-only without an edit target', () => {
    renderGrid({ ...editFixture, editMode: null })
    expect(gridProps().isEditMode).toBe(false)
    expect(gridProps().columns[0].editable).toBe(false)
  })

  it('passes the edit state and wires editable columns through the Glide editor contract', () => {
    renderGrid(editFixture)
    const props = gridProps()
    expect(props.isEditMode).toBe(true)
    expect(props.editState?.currentValues).toEqual({ col_0: 'Ada' })
    expect(props.editState?.originalValues).toEqual({ col_0: 'Ada' })
    expect(props.editableColumnKeys.has('col_0')).toBe(true)
    const editableColumn = props.columns[0]
    expect(editableColumn.editable).toBe(true)
    expect(editableColumn.editorType).toBe('text')
    expect(editableColumn.tableColumnMeta).toEqual(nameColumn)
    expect(editableColumn).not.toHaveProperty('disablePadding')
    expect(editableColumn).not.toHaveProperty('disableStyling')
  })

  it.each([
    [
      makeTableColumnMeta({ name: 'status', dataType: 'enum', enumValues: ['a', 'b'] }),
      'a',
      'enum',
    ],
    [makeTableColumnMeta({ name: 'payload', dataType: 'JSON' }), '{"name":"Ada"}', 'json'],
    [
      makeTableColumnMeta({ name: 'created_at', dataType: 'datetime' }),
      '2026-01-15 10:30:00',
      'datetime',
    ],
  ])('marks editable %s columns for the matching editor type', (column, value, editorType) => {
    renderGrid(editableColumnFixture(column, value))
    expect(gridProps().columns[0].editorType).toBe(editorType)
  })

  it('starts editing and selects the row when an editable cell is clicked or reached by keyboard', async () => {
    renderGrid({ ...editFixture, editState: null, editingRowIndex: null })

    await expect(clickCell(0)).resolves.toEqual({
      proceed: true,
      targetRowIdx: 0,
      targetColIdx: 0,
      enableEditor: false,
    })
    expect(dataViewResult().edit).toMatchObject({ rowIndex: 0, baseIndex: 0 })
    expect(dataViewResult().selection.rowIndex).toBe(0)

    await expect(clickCell(1, 'keyboard')).resolves.toEqual({
      proceed: true,
      targetRowIdx: 1,
      targetColIdx: 0,
      enableEditor: false,
    })
    expect(dataViewResult().edit).toMatchObject({ rowIndex: 1, baseIndex: 1 })
    expect(dataViewResult().selection.rowIndex).toBe(1)
  })

  it('selects but does not edit non-editable cells', async () => {
    renderGrid({ ...editFixture, editableColumnMap: new Map([[0, false]]) })

    await expect(clickCell(0)).resolves.toEqual({
      proceed: true,
      targetRowIdx: 0,
      targetColIdx: 0,
      enableEditor: false,
    })
  })

  it('keeps focus on the edited row when saving it fails during a pointer or keyboard row switch', async () => {
    failRowSaves()
    renderGrid({ ...editFixture, editState: dirtyEditState })

    await expect(clickCell(1)).resolves.toEqual({
      proceed: false,
      targetRowIdx: 0,
      targetColIdx: 0,
      enableEditor: true,
      restoreFocus: true,
    })
    await expect(clickCell(1, 'keyboard')).resolves.toEqual({
      proceed: false,
      targetRowIdx: 0,
      targetColIdx: 0,
      enableEditor: false,
      restoreFocus: true,
    })
    expect(ipc.payloads('update_table_row')).toEqual([ADA_ROW_SAVE, ADA_ROW_SAVE])
  })

  it('blocks the row switch with the invalid date toast when an edited date is invalid', async () => {
    const createdAtColumn = makeTableColumnMeta({ name: 'created_at', dataType: 'date' })
    renderGrid({
      ...editableColumnFixture(createdAtColumn, '2025-01-01'),
      rows: [['2025-01-01'], ['2025-01-02']],
      editState: {
        rowKey: { created_at: '2025-01-01' },
        originalValues: { created_at: '2025-01-01' },
        currentValues: { created_at: 'not-a-date' },
        modifiedColumns: new Set(['created_at']),
        isNewRow: false,
      },
    })

    const result = await clickCell(1)

    expect(ipc.calls('update_table_row')).toEqual([])
    expect(result.proceed).toBe(false)
    expect(result.targetRowIdx).toBe(0)
    await expectToast('error', 'Invalid date value')
  })

  it('auto-saves on row change only when there are modified columns', async () => {
    renderGrid({ ...editFixture, editState: dirtyEditState })
    await act(async () => {
      await expect(gridProps().onRowChanging(0, 1)).resolves.toBe(true)
    })
    expect(ipc.payloads('update_table_row')).toEqual([ADA_ROW_SAVE])

    seedDataView(editFixture)
    await act(async () => {
      await expect(gridProps().onRowChanging(0, 1)).resolves.toBe(true)
    })
    expect(ipc.payloads('update_table_row')).toEqual([ADA_ROW_SAVE])
  })
})

describe('DataGridView clipboard edits', () => {
  async function clipboardEdit(rowIdx: number, action: 'cut' | 'paste', text: string) {
    const props = gridProps()
    await act(async () => {
      await props.onCellClipboardEdit({
        rowIdx: rowIdx,
        columnKey: 'col_0',
        rowData: props.rows[rowIdx],
        action: action,
        text: text,
      })
    })
  }

  it('ignores clipboard edits for non-editable columns', async () => {
    renderGrid({ ...editFixture, editableColumnMap: new Map([[0, false]]) })
    await clipboardEdit(0, 'paste', 'Ignored')
    expect(dataViewResult().edit.state?.currentValues).toEqual({ name: 'Ada' })
  })

  it('cuts editable cells by syncing null', async () => {
    renderGrid(editFixture)
    await clipboardEdit(0, 'cut', 'Ignored')
    expect(dataViewResult().edit.state?.currentValues).toEqual({ name: null })
  })

  it('starts editing the target row and pastes text into it', async () => {
    renderGrid(editFixture)
    await clipboardEdit(1, 'paste', 'Charlie')
    expect(dataViewResult().edit).toMatchObject({ rowIndex: 1, baseIndex: 1 })
    expect(dataViewResult().edit.state?.currentValues).toEqual({ name: 'Charlie' })
  })

  it('blocks clipboard edits when saving the current row fails', async () => {
    failRowSaves()
    renderGrid({ ...editFixture, editState: dirtyEditState })
    await clipboardEdit(1, 'paste', 'Blocked')
    expect(ipc.payloads('update_table_row')).toEqual([ADA_ROW_SAVE])
    expect(dataViewResult().edit.rowIndex).toBe(0)
  })
})
