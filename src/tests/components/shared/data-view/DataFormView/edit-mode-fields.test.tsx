import { describe, it, expect, beforeEach } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ColumnMeta, TableDataColumnMeta, RowEditState } from '../../../../../types/schema'
import { dataViewResult } from '../../../../helpers/data-view-test-utils'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { stubClipboard } from '../../../../helpers/dom-test-utils'
import {
  ALL_COLUMNS_EDITABLE,
  JOINED_COLUMN_BINDINGS,
  JOINED_ROWS,
  NAME_AND_EMAIL_EDITABLE,
  USERS_COLUMN_BINDINGS,
} from './DataFormView.fixtures'
import { TEST_DATABASE } from '../../../../helpers/test-constants'
import {
  editedCell,
  renderForm,
  mockClipboardWriteText,
  defaultProps,
  setUpDataFormViewTest,
  buildEditProps,
} from './test-helpers'
import { ResultFormView } from './test-constants'

stubClipboard({ writeText: mockClipboardWriteText })
beforeEach(() => {
  setUpDataFormViewTest()
})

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
})
