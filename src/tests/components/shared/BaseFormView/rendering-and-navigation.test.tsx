import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { GridColumnDescriptor } from '../../../../types/shared-data-view'
import { BaseFormView } from '../../../../components/shared/BaseFormView'
import { makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { mockColumns, mockRow, renderForm, setUpBaseFormViewTest } from './test-helpers'

beforeEach(() => {
  setUpBaseFormViewTest()
})

describe('BaseFormView — basic rendering', () => {
  it('renders form view with testId', () => {
    renderForm()
    expect(screen.getByTestId('base-form-view')).toBeInTheDocument()
  })

  it('shows correct "Record N of M" text', () => {
    renderForm({ currentAbsoluteIndex: 0, totalRows: 1 })
    expect(screen.getByTestId('form-record-label')).toHaveTextContent(/^Record 1 of 1$/)
  })

  it('formats record position with toLocaleString for large numbers', () => {
    renderForm({ currentAbsoluteIndex: 999, totalRows: 10000 })
    // toLocaleString() produces locale-dependent separators; just check the text exists
    const title = screen.getByTestId('form-record-label')
    expect(title.textContent).toContain('1,000')
    expect(title.textContent).toContain('10,000')
  })

  it('shows current record without total in unknown-total mode', () => {
    renderForm({ recordCountMode: 'unknown', totalRows: undefined, isLastRecord: undefined })
    expect(screen.getByTestId('form-record-label')).toHaveTextContent(/^Record 1$/)
    expect(screen.getByTestId('form-record-label')).not.toHaveTextContent(/Record 1 of/)
  })

  it('shows all column fields with correct test IDs', () => {
    renderForm()
    expect(screen.getByTestId('form-field-id')).toBeInTheDocument()
    expect(screen.getByTestId('form-field-name')).toBeInTheDocument()
    expect(screen.getByTestId('form-field-avatar')).toBeInTheDocument()
  })

  it('shows empty state when no rows', () => {
    renderForm({ currentRow: null, totalRows: 0 })
    expect(screen.getByText('No rows to display')).toBeInTheDocument()
  })

  it('shows empty state when totalRows is 0', () => {
    renderForm({ currentRow: null, totalRows: 0 })
    const container = screen.getByTestId('base-form-view')
    expect(container).toBeInTheDocument()
    expect(screen.queryByTestId('form-record-label')).not.toBeInTheDocument()
  })

  it('PK field label shows "(Primary Key)"', () => {
    renderForm()
    const idField = screen.getByTestId('form-field-id')
    expect(idField).toHaveTextContent('(Primary Key)')
  })

  it('labels unique-key fields "(Unique Key)" and generated fields "(Generated)"', () => {
    const cols: GridColumnDescriptor[] = [
      {
        key: 'email',
        displayName: 'email',
        dataType: 'VARCHAR',
        editable: true,
        isBinary: false,
        isNullable: true,
        isPrimaryKey: false,
        isUniqueKey: true,
      },
      {
        key: 'total',
        displayName: 'total',
        dataType: 'DECIMAL',
        editable: false,
        isBinary: false,
        isNullable: true,
        isPrimaryKey: false,
        isUniqueKey: false,
        tableColumnMeta: makeTableColumnMeta({ name: 'total', isGenerated: true }),
      },
    ]
    renderForm({ columns: cols, currentRow: ['test@example.com', '42.00'] })
    expect(screen.getByTestId('form-field-email')).toHaveTextContent('(Unique Key)')
    expect(screen.getByTestId('form-field-total')).toHaveTextContent('(Generated)')
    expect(screen.getByTestId('form-input-total')).toHaveTextContent('42.00')
  })

  it('explains an unset generated field on a new row instead of showing NULL', () => {
    const generatedColumn: GridColumnDescriptor = {
      key: 'total',
      displayName: 'total',
      dataType: 'DECIMAL',
      editable: false,
      isBinary: false,
      isNullable: true,
      isPrimaryKey: false,
      isUniqueKey: false,
      tableColumnMeta: makeTableColumnMeta({ name: 'total', isGenerated: true }),
    }
    renderForm({
      columns: [generatedColumn],
      currentRow: [null],
      editState: {
        rowKey: 'new',
        currentValues: {},
        originalValues: {},
        isNewRow: true,
      },
    })
    expect(screen.getByTestId('form-input-total')).toHaveTextContent('Generated on save')
  })

  it('displays column names with original casing', () => {
    renderForm()
    const idField = screen.getByTestId('form-field-id')
    expect(idField.textContent).toContain('id')
  })
})

describe('BaseFormView — navigation buttons', () => {
  it('Previous button disabled on first record', () => {
    renderForm({ isFirstRecord: true })
    expect(screen.getByTestId('btn-form-previous')).toBeDisabled()
  })

  it('Next button disabled on last record', () => {
    renderForm({ isLastRecord: true })
    expect(screen.getByTestId('btn-form-next')).toBeDisabled()
  })

  it('Next button stays enabled in unknown-total mode when not loading', () => {
    renderForm({ recordCountMode: 'unknown', isLastRecord: true })
    expect(screen.getByTestId('btn-form-next')).not.toBeDisabled()
  })

  it('Next button is disabled in unknown-total mode while loading', () => {
    renderForm({ recordCountMode: 'unknown', isLastRecord: true, isLoading: true })
    expect(screen.getByTestId('btn-form-next')).toBeDisabled()
  })

  it('Both nav buttons enabled in the middle of records', () => {
    renderForm({ isFirstRecord: false, isLastRecord: false })
    expect(screen.getByTestId('btn-form-previous')).not.toBeDisabled()
    expect(screen.getByTestId('btn-form-next')).not.toBeDisabled()
  })

  it('Previous button calls onNavigatePrev', () => {
    const onNavigatePrev = vi.fn()
    renderForm({ isFirstRecord: false, onNavigatePrev: onNavigatePrev })
    fireEvent.click(screen.getByTestId('btn-form-previous'))
    expect(onNavigatePrev).toHaveBeenCalledExactlyOnceWith(expect.any(Object))
  })

  it('Next button calls onNavigateNext', () => {
    const onNavigateNext = vi.fn()
    renderForm({ isLastRecord: false, onNavigateNext: onNavigateNext })
    fireEvent.click(screen.getByTestId('btn-form-next'))
    expect(onNavigateNext).toHaveBeenCalledExactlyOnceWith(expect.any(Object))
  })
})

describe('BaseFormView — custom testId', () => {
  it('uses custom testId when provided', () => {
    renderForm({ testId: 'my-custom-form' })
    expect(screen.getByTestId('my-custom-form')).toBeInTheDocument()
  })

  it('defaults to "base-form-view" testId', () => {
    render(
      <BaseFormView
        columns={mockColumns}
        currentRow={mockRow}
        totalRows={1}
        currentAbsoluteIndex={0}
        isFirstRecord={true}
        isLastRecord={true}
        editState={null}
      />
    )
    expect(screen.getByTestId('base-form-view')).toBeInTheDocument()
  })
})

describe('BaseFormView — optional insert/delete capabilities', () => {
  it('accepts optional insert/delete capability props without affecting rendering', () => {
    const onInsertRow = vi.fn()
    const onDeleteRow = vi.fn()
    renderForm({
      onInsertRow: onInsertRow,
      onDeleteRow: onDeleteRow,
      canInsert: true,
      canDelete: true,
    })
    // The form renders fine with these props — they're part of the shared contract
    expect(screen.getByTestId('base-form-view')).toBeInTheDocument()
    // The form itself doesn't call these — they're for toolbar/parent consumption
    expect(onInsertRow).not.toHaveBeenCalled()
    expect(onDeleteRow).not.toHaveBeenCalled()
  })

  it('preserves exact column name casing in form labels', () => {
    const mixedCaseColumns: GridColumnDescriptor[] = [
      {
        key: 'firstName',
        displayName: 'firstName',
        dataType: 'VARCHAR',
        editable: true,
        isBinary: false,
        isNullable: false,
        isPrimaryKey: false,
        isUniqueKey: false,
      },
      {
        key: 'LastName',
        displayName: 'LastName',
        dataType: 'VARCHAR',
        editable: true,
        isBinary: false,
        isNullable: true,
        isPrimaryKey: false,
        isUniqueKey: false,
      },
    ]
    renderForm({
      columns: mixedCaseColumns,
      currentRow: ['John', 'Doe'],
    })

    // Labels should preserve exact casing, not be uppercased
    expect(screen.getByText('firstName')).toBeInTheDocument()
    expect(screen.getByText('LastName')).toBeInTheDocument()
    expect(screen.queryByText('FIRSTNAME')).not.toBeInTheDocument()
    expect(screen.queryByText('LASTNAME')).not.toBeInTheDocument()
  })
})
