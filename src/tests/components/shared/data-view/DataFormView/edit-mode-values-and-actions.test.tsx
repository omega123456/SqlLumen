import { describe, it, expect, beforeEach } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TableDataColumnMeta, RowEditState } from '../../../../../types/schema'
import { dataViewResult } from '../../../../helpers/data-view-test-utils'
import { ipc } from '../../../../ipc-mock'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { stubClipboard } from '../../../../helpers/dom-test-utils'
import {
  CLONE_DRAFT_ROW_INDEX,
  EMAIL_COLUMN_INDEX,
  NUMERIC_NAME,
  NUMERIC_NAME_ROWS,
} from './DataFormView.fixtures'
import {
  editedCell,
  renderForm,
  mockClipboardWriteText,
  defaultProps,
  setUpDataFormViewTest,
  editTableColumns,
  baseEditState,
  buildEditProps,
} from './test-helpers'
import { ResultFormView } from './test-constants'

stubClipboard({ writeText: mockClipboardWriteText })
beforeEach(() => {
  setUpDataFormViewTest()
})

describe('DataFormView — Edit Mode', () => {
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
