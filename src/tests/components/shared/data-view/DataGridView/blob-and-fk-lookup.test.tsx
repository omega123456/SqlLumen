import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as FkLookupDialogModule from '../../../../../components/shared/FkLookupDialog'
import { ipc } from '../../../../ipc-mock'
import { makeForeignKeyColumn, makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { dataViewResult, type DataViewFixture } from '../../../../helpers/data-view-test-utils'
import {
  APPLIED_ROLE_ID,
  BLOB_ROWS,
  LOOKUP_DIRTY_ROW_SAVE,
  LOOKUP_ROWS,
} from './DataGridView.fixtures'
import {
  capturedBlobDialogProps,
  failRowSaves,
  gridProps,
  renderGrid,
  setupDataGridViewMocks,
  teardownDataGridViewMocks,
} from './test-helpers'

beforeEach(setupDataGridViewMocks)
afterEach(teardownDataGridViewMocks)

describe('DataGridView BLOB cells', () => {
  const blobFixture: DataViewFixture = {
    columns: [
      { name: 'id', dataType: 'INT' },
      { name: 'photo', dataType: 'BLOB' },
    ],
    rows: BLOB_ROWS,
  }

  it('marks binary columns and opens read-only cells in view mode, seeding NULL cells as null', () => {
    renderGrid(blobFixture)
    const props = gridProps()
    expect(props.columns.map((column) => column.isBinary)).toEqual([false, true])

    act(() => {
      props.onCellDoubleClick?.({ col_0: 1, col_1: 'SGVsbG8=', __rowIdx: 0 }, 'col_0')
    })
    expect(screen.queryByTestId('blob-viewer-dialog')).not.toBeInTheDocument()

    act(() => {
      props.onCellDoubleClick?.({ col_0: 1, col_1: 'SGVsbG8=', __rowIdx: 0 }, 'col_1')
    })
    expect(screen.getByTestId('blob-viewer-dialog')).toBeInTheDocument()
    expect(capturedBlobDialogProps()).toMatchObject({
      mode: 'view',
      columnLabel: 'photo',
      initialBase64: 'SGVsbG8=',
    })
    expect(capturedBlobDialogProps()?.onApply).toBeUndefined()
    expect(capturedBlobDialogProps()?.loader).toBeUndefined()

    act(() => {
      props.onCellDoubleClick?.({ col_0: 2, col_1: null, __rowIdx: 1 }, 'col_1')
    })
    expect(capturedBlobDialogProps()).toMatchObject({ mode: 'view', initialBase64: null })
  })

  it('opens editable bound BLOB columns in edit mode and stages the applied bytes', () => {
    renderGrid({
      ...blobFixture,
      editMode: 'users',
      editableColumnMap: new Map([
        [0, false],
        [1, false],
      ]),
      editTableColumns: [
        makeTableColumnMeta({ name: 'id', dataType: 'INT', isPrimaryKey: true, isNullable: false }),
        makeTableColumnMeta({ name: 'photo', dataType: 'BLOB', isBinary: true }),
      ],
      editColumnBindings: new Map([
        [0, 'id'],
        [1, 'photo'],
      ]),
    })
    const props = gridProps()
    act(() => {
      props.onCellDoubleClick?.(props.rows[0], 'col_1')
    })
    expect(capturedBlobDialogProps()).toMatchObject({
      mode: 'edit',
      columnLabel: 'photo',
      initialBase64: 'SGVsbG8=',
    })

    const applied = { __sqllumen_blob__: true, kind: 'bytes', base64: 'VXBkYXRlZA==' }
    act(() => {
      ;(capturedBlobDialogProps()?.onApply as (value: unknown) => void)(applied)
    })

    expect(dataViewResult().edit).toMatchObject({ rowIndex: 0, baseIndex: 0 })
    expect(dataViewResult().edit.state?.currentValues.photo).toEqual(applied)
  })
})

describe('DataGridView foreign-key lookup', () => {
  const roleForeignKey = makeForeignKeyColumn({
    columnName: 'role_id',
    referencedDatabase: 'appdb',
    referencedTable: 'roles',
    referencedColumn: 'id',
    constraintName: 'fk_users_role',
  })

  const lookupFixture: DataViewFixture = {
    columns: [
      { name: 'id', dataType: 'INT' },
      { name: 'role', dataType: 'INT' },
    ],
    rows: LOOKUP_ROWS,
    editMode: 'appdb.users',
    editDatabase: 'appdb',
    editTable: 'users',
    editableColumnMap: new Map([
      [0, false],
      [1, true],
    ]),
    editTableColumns: [
      makeTableColumnMeta({ name: 'id', dataType: 'int', isPrimaryKey: true, isNullable: false }),
      makeTableColumnMeta({ name: 'role_id', dataType: 'int' }),
    ],
    editForeignKeys: [roleForeignKey],
    editColumnBindings: new Map([
      [0, 'id'],
      [1, 'role_id'],
    ]),
  }

  async function openLookup(
    columnKey = 'col_1',
    source: 'grid-pointer' | 'keyboard' = 'grid-pointer'
  ) {
    await act(async () => {
      await gridProps().onFkCellAction({
        rowIdx: 0,
        columnKey: columnKey,
        rowData: { __rowIdx: 0, __baseIdx: 0, col_0: 1, col_1: 5 },
        source: source,
      })
    })
  }

  beforeEach(() => {
    vi.spyOn(FkLookupDialogModule, 'FkLookupDialog').mockImplementation((dialogProps) => {
      return (
        <div data-testid="fk-lookup-dialog-mock">
          <div data-testid="fk-lookup-database">{String(dialogProps.database)}</div>
          <div data-testid="fk-lookup-source-table">{String(dialogProps.sourceTable)}</div>
          <div data-testid="fk-lookup-source-column">{String(dialogProps.sourceColumn)}</div>
          <button
            data-testid="fk-lookup-apply-same"
            onClick={() => dialogProps.onApply(dialogProps.currentValue)}
          >
            Apply Same
          </button>
          <button
            data-testid="fk-lookup-apply-new"
            onClick={() => dialogProps.onApply(APPLIED_ROLE_ID)}
          >
            Apply New
          </button>
        </div>
      )
    })
  })

  it('opens the lookup from the in-cell action and applies a new value', async () => {
    const user = userEvent.setup()
    renderGrid(lookupFixture)

    await openLookup()

    expect(screen.getByTestId('fk-lookup-database')).toHaveTextContent('appdb')
    expect(screen.getByTestId('fk-lookup-source-table')).toHaveTextContent('users')
    expect(screen.getByTestId('fk-lookup-source-column')).toHaveTextContent('role_id')
    expect(dataViewResult().selection.rowIndex).toBe(0)

    await user.click(screen.getByTestId('fk-lookup-apply-new'))

    expect(dataViewResult().edit).toMatchObject({ rowIndex: 0, baseIndex: 0 })
    expect(dataViewResult().edit.state?.currentValues.role_id).toBe(APPLIED_ROLE_ID)
    await waitFor(() => {
      expect(screen.queryByTestId('fk-lookup-dialog-mock')).not.toBeInTheDocument()
    })
  })

  it('opens from the keyboard shortcut path and ignores columns without a foreign key', async () => {
    renderGrid(lookupFixture)

    await openLookup('col_0')
    expect(screen.queryByTestId('fk-lookup-dialog-mock')).not.toBeInTheDocument()

    await openLookup('col_1', 'keyboard')
    expect(screen.getByTestId('fk-lookup-dialog-mock')).toBeInTheDocument()
  })

  it('keeps the dirty row and skips the lookup when saving it fails', async () => {
    failRowSaves()
    renderGrid({
      ...lookupFixture,
      editingRowIndex: 1,
      editState: {
        rowKey: { id: 2 },
        originalValues: { id: 2, role_id: 6 },
        currentValues: { id: 2, role_id: 8 },
        modifiedColumns: new Set(['role_id']),
        isNewRow: false,
      },
    })

    await openLookup()

    expect(ipc.payloads('update_table_row')).toEqual([LOOKUP_DIRTY_ROW_SAVE])
    expect(dataViewResult().edit.rowIndex).toBe(1)
    expect(screen.queryByTestId('fk-lookup-dialog-mock')).not.toBeInTheDocument()
  })

  it('reselects the row and writes nothing when the same value is applied', async () => {
    const user = userEvent.setup()
    renderGrid(lookupFixture)

    await openLookup()
    await user.click(screen.getByTestId('fk-lookup-apply-same'))

    expect(dataViewResult().edit.state).toBeNull()
    await waitFor(() => {
      expect(screen.queryByTestId('fk-lookup-dialog-mock')).not.toBeInTheDocument()
    })
  })
})
