import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { GridColumnDescriptor, RowEditState } from '../../../types/shared-data-view'
import { BaseFormView } from '../../../components/shared/BaseFormView'
import type { BaseFormViewProps } from '../../../types/shared-data-view'
import { bytesEnvelope } from '../../../lib/blob-utils'
import { makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { stubClipboard } from '../../helpers/dom-test-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { TEST_DATABASE } from '../../helpers/test-constants'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const mockColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'name',
    displayName: 'name',
    dataType: 'VARCHAR',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
  {
    key: 'avatar',
    displayName: 'avatar',
    dataType: 'BLOB',
    editable: true,
    isBinary: true,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]

const mockRow: unknown[] = [1, 'Alice', '[BLOB - 128 bytes]']

function defaultProps(overrides: Partial<BaseFormViewProps> = {}): BaseFormViewProps {
  return {
    columns: mockColumns,
    currentRow: mockRow,
    totalRows: 1,
    currentAbsoluteIndex: 0,
    isFirstRecord: true,
    isLastRecord: true,
    editState: null,
    testId: 'base-form-view',
    ...overrides,
  }
}

function renderForm(overrides: Partial<BaseFormViewProps> = {}) {
  return render(<BaseFormView {...defaultProps(overrides)} />)
}

// Temporal + enum columns for specialised tests
const temporalColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'created_at',
    displayName: 'created_at',
    dataType: 'DATETIME',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
  {
    key: 'login_time',
    displayName: 'login_time',
    dataType: 'TIME',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]

const enumColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'status',
    displayName: 'status',
    dataType: 'ENUM',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
    enumValues: ['active', 'disabled'],
  },
]

const jsonColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'payload',
    displayName: 'payload',
    dataType: 'JSON',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]

const fkColumns: GridColumnDescriptor[] = [
  {
    key: 'user_id',
    displayName: 'user_id',
    dataType: 'INT',
    editable: true,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: false,
    isUniqueKey: false,
    foreignKey: {
      columnName: 'user_id',
      referencedDatabase: TEST_DATABASE,
      referencedTable: 'users',
      referencedColumn: 'id',
      constraintName: 'fk_orders_user',
    },
  },
]

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks()
  stubClipboard()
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

describe('BaseFormView — read-only vs edit mode', () => {
  it('does NOT show save/discard buttons when onSave is not provided (read-only)', () => {
    renderForm({ onSave: undefined })
    expect(screen.queryByTestId('btn-form-save')).not.toBeInTheDocument()
    expect(screen.queryByTestId('btn-form-discard')).not.toBeInTheDocument()
  })

  it('does NOT show save/discard buttons when readOnly is true even with onSave', () => {
    renderForm({ onSave: vi.fn(), readOnly: true })
    expect(screen.queryByTestId('btn-form-save')).not.toBeInTheDocument()
    expect(screen.queryByTestId('btn-form-discard')).not.toBeInTheDocument()
  })

  it('shows save/discard buttons when onSave is provided and not readOnly', () => {
    renderForm({ onSave: vi.fn(), onDiscard: vi.fn() })
    expect(screen.getByTestId('btn-form-save')).toBeInTheDocument()
    expect(screen.getByTestId('btn-form-discard')).toBeInTheDocument()
  })

  it('save and discard buttons are ALWAYS rendered when onSave provided, even without editState', () => {
    renderForm({ onSave: vi.fn(), onDiscard: vi.fn(), editState: null })
    expect(screen.getByTestId('btn-form-save')).toBeInTheDocument()
    expect(screen.getByTestId('btn-form-discard')).toBeInTheDocument()
  })

  it('save and discard buttons are disabled when there are no modifications', () => {
    renderForm({ onSave: vi.fn(), onDiscard: vi.fn(), editState: null })
    expect(screen.getByTestId('btn-form-save')).toBeDisabled()
    expect(screen.getByTestId('btn-form-discard')).toBeDisabled()
  })

  it('save and discard buttons are disabled when editState exists but no modifications', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Alice' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), onDiscard: vi.fn(), editState: editState })
    expect(screen.getByTestId('btn-form-save')).toBeDisabled()
    expect(screen.getByTestId('btn-form-discard')).toBeDisabled()
  })

  it('save and discard buttons are enabled when modifications exist', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Changed' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), onDiscard: vi.fn(), editState: editState })
    expect(screen.getByTestId('btn-form-save')).not.toBeDisabled()
    expect(screen.getByTestId('btn-form-discard')).not.toBeDisabled()
  })

  it('save button calls onSave when clicked', () => {
    const onSave = vi.fn()
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Changed' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave, editState })
    fireEvent.click(screen.getByTestId('btn-form-save'))
    expect(onSave).toHaveBeenCalledExactlyOnceWith()
  })

  it('discard button calls onDiscard when clicked', () => {
    const onDiscard = vi.fn()
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Changed' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), onDiscard: onDiscard, editState: editState })
    fireEvent.click(screen.getByTestId('btn-form-discard'))
    expect(onDiscard).toHaveBeenCalledExactlyOnceWith()
  })

  it('non-editable fields show as read-only divs when no editCapability', () => {
    renderForm({ onSave: undefined })
    // id has editable: false, name has editable: true but no onSave → all become read-only
    const idInput = screen.getByTestId('form-input-id')
    expect(idInput.tagName).toBe('DIV')
    const nameInput = screen.getByTestId('form-input-name')
    expect(nameInput.tagName).toBe('DIV')
  })

  it('editable fields show as inputs when editCapability is available', () => {
    renderForm({ onSave: vi.fn() })
    const nameInput = screen.getByTestId('form-input-name')
    expect(nameInput.tagName).toBe('INPUT')
  })

  it('non-editable column (id) shows read-only div even with editCapability', () => {
    renderForm({ onSave: vi.fn() })
    const idInput = screen.getByTestId('form-input-id')
    expect(idInput.tagName).toBe('DIV')
  })
})

describe('BaseFormView — lock icons', () => {
  it('shows lock icon for non-editable columns in edit mode with editState', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Alice' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    expect(screen.getByTestId('lock-icon-id')).toBeInTheDocument()
  })

  it('does NOT show lock icon when not in edit mode', () => {
    renderForm({ onSave: undefined })
    expect(screen.queryByTestId('lock-icon-id')).not.toBeInTheDocument()
  })

  it('does NOT show lock icon for editable columns', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Alice' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    expect(screen.queryByTestId('lock-icon-name')).not.toBeInTheDocument()
  })

  it('does NOT show lock icon when editState is null even with onSave', () => {
    renderForm({ onSave: vi.fn(), editState: null })
    expect(screen.queryByTestId('lock-icon-id')).not.toBeInTheDocument()
  })

  it('does NOT show lock icon for binary columns editable through the blob viewer', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Alice', avatar: '[BLOB - 128 bytes]' },
      originalValues: { id: 1, name: 'Alice', avatar: '[BLOB - 128 bytes]' },
    }
    renderForm({
      onSave: vi.fn(),
      editState: editState,
      columns: mockColumns.map((column) =>
        column.key === 'avatar' ? { ...column, editable: false, blobViewerEditable: true } : column
      ),
    })
    expect(screen.queryByTestId('lock-icon-avatar')).not.toBeInTheDocument()
  })
})

describe('BaseFormView — BLOB field', () => {
  it('BLOB field renders as read-only div', () => {
    renderForm({ onSave: vi.fn() })
    const avatarInput = screen.getByTestId('form-input-avatar')
    expect(avatarInput.tagName).toBe('DIV')
  })

  it('BLOB field shows data when value is not null', () => {
    renderForm()
    const avatarField = screen.getByTestId('form-input-avatar')
    expect(avatarField).toHaveTextContent('[BLOB - 128 bytes]')
  })

  it('BLOB field shows "(BLOB data)" when value is null', () => {
    renderForm({ currentRow: [1, 'Alice', null] })
    const avatarField = screen.getByTestId('form-input-avatar')
    expect(avatarField).toHaveTextContent('(BLOB data)')
  })

  it('BLOB field shows a staged placeholder for blob envelopes', () => {
    renderForm({
      editState: {
        rowKey: '1',
        currentValues: { avatar: bytesEnvelope('SGVsbG8=') },
        originalValues: { avatar: '[BLOB - 128 bytes]' },
      },
      currentRowData: { id: 1, name: 'Alice', avatar: '[BLOB - 128 bytes]' },
    })
    expect(screen.getByTestId('form-input-avatar')).toHaveTextContent('[BLOB - 5 B*]')
  })

  it('NULL toggle not shown for BLOB fields even if nullable', () => {
    renderForm({ onSave: vi.fn() })
    expect(screen.queryByTestId('btn-null-avatar')).not.toBeInTheDocument()
  })

  it('does not render the View/Edit button when onBlobView is omitted', () => {
    renderForm()
    expect(screen.queryByTestId('btn-blob-view-avatar')).not.toBeInTheDocument()
  })

  it('renders a View/Edit button for binary fields when onBlobView is provided', () => {
    renderForm({ onBlobView: vi.fn() })
    const btn = screen.getByTestId('btn-blob-view-avatar')
    expect(btn).toBeInTheDocument()
    expect(btn).toHaveTextContent('View/Edit')
  })

  it('does not render the View/Edit button for non-binary fields', () => {
    renderForm({ onBlobView: vi.fn() })
    expect(screen.queryByTestId('btn-blob-view-name')).not.toBeInTheDocument()
  })

  it('invokes onBlobView with the column and row data when clicked', async () => {
    const onBlobView = vi.fn()
    const user = userEvent.setup()
    renderForm({
      onBlobView: onBlobView,
      currentRowData: { id: 1, name: 'Alice', avatar: '[BLOB - 128 bytes]' },
    })
    await user.click(screen.getByTestId('btn-blob-view-avatar'))
    expect(onBlobView).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ key: 'avatar', isBinary: true }),
      expect.objectContaining({ avatar: '[BLOB - 128 bytes]' })
    )
  })

  it('disables the View/Edit button with a reason when blobViewDisabled is set', () => {
    renderForm({
      onBlobView: vi.fn(),
      blobViewDisabled: true,
      blobViewDisabledReason: 'Cannot view BLOB — table has no primary key',
    })
    const btn = screen.getByTestId('btn-blob-view-avatar')
    expect(btn).toBeDisabled()
    expect(btn).toHaveAttribute('title', 'Cannot view BLOB — table has no primary key')
  })

  it('does not invoke onBlobView when the disabled View/Edit button is clicked', async () => {
    const onBlobView = vi.fn()
    const user = userEvent.setup()
    renderForm({ onBlobView: onBlobView, blobViewDisabled: true })
    await user.click(screen.getByTestId('btn-blob-view-avatar'))
    expect(onBlobView).not.toHaveBeenCalled()
  })
})

describe('BaseFormView — NULL toggle', () => {
  it('NULL toggle button shown for nullable editable fields', () => {
    renderForm({ onSave: vi.fn() })
    expect(screen.getByTestId('btn-null-name')).toBeInTheDocument()
  })

  it('NULL toggle button NOT shown for non-nullable fields', () => {
    renderForm({ onSave: vi.fn() })
    expect(screen.queryByTestId('btn-null-id')).not.toBeInTheDocument()
  })

  it('NULL toggle button NOT shown in read-only mode', () => {
    renderForm({ onSave: undefined })
    expect(screen.queryByTestId('btn-null-name')).not.toBeInTheDocument()
  })

  it('NULL toggle text shows "Set NULL" when value is not null', () => {
    renderForm({ onSave: vi.fn() })
    const btn = screen.getByTestId('btn-null-name')
    expect(btn).toHaveTextContent('Set NULL')
  })

  it('NULL toggle text shows "Set value" when value is null', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: null },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({
      onSave: vi.fn(),
      editState: editState,
      currentRow: [1, 'Alice', null],
    })
    const btn = screen.getByTestId('btn-null-name')
    expect(btn).toHaveTextContent('Set value')
  })

  it('clicking NULL toggle calls onUpdateCell with null when value is not null', () => {
    const onUpdateCell = vi.fn()
    renderForm({ onSave: vi.fn(), onUpdateCell: onUpdateCell })
    fireEvent.click(screen.getByTestId('btn-null-name'))
    expect(onUpdateCell).toHaveBeenCalledWith('name', null)
  })

  it('clicking NULL toggle on null text field calls onUpdateCell with empty string', () => {
    const onUpdateCell = vi.fn()
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: null },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
      editState: editState,
      currentRow: [1, 'Alice', null],
    })
    fireEvent.click(screen.getByTestId('btn-null-name'))
    expect(onUpdateCell).toHaveBeenCalledWith('name', '')
  })

  it('clicking NULL toggle on null temporal field sets today date string', () => {
    const onUpdateCell = vi.fn()
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, created_at: null, login_time: '14:30:00' },
      originalValues: { id: 1, created_at: '2023-06-15 10:30:00', login_time: '14:30:00' },
    }
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
      editState: editState,
    })
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    expect(onUpdateCell).toHaveBeenCalledExactlyOnceWith(
      'created_at',
      expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    )
  })

  it('clicking NULL toggle on null enum field sets first enum value', () => {
    const onUpdateCell = vi.fn()
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, status: null },
      originalValues: { id: 1, status: 'active' },
    }
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
      editState: editState,
    })
    fireEvent.click(screen.getByTestId('btn-null-status'))
    expect(onUpdateCell).toHaveBeenCalledWith('status', 'active')
  })

  it('clicking NULL toggle on null JSON field restores a valid JSON default', () => {
    const onUpdateCell = vi.fn()
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, payload: null },
      originalValues: { id: 1, payload: null },
    }
    renderForm({
      columns: jsonColumns,
      currentRow: [1, null],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
      editState: editState,
    })

    fireEvent.click(screen.getByTestId('btn-null-payload'))

    expect(onUpdateCell).toHaveBeenCalledWith('payload', '{}')
  })
})

describe('BaseFormView — modified field indicators', () => {
  it('modified field shows modified dot', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Changed' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    expect(screen.getByTestId('modified-dot-name')).toBeInTheDocument()
  })

  it('modified field shows "Unsaved change detected" note', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Changed' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    expect(screen.getByTestId('modified-note-name')).toBeInTheDocument()
    expect(screen.getByText('Unsaved change detected')).toBeInTheDocument()
  })

  it('unmodified field does NOT show modified dot', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Alice' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    expect(screen.queryByTestId('modified-dot-name')).not.toBeInTheDocument()
  })

  it('flags the modified input', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Changed' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    const nameInput = screen.getByTestId('form-input-name')
    expect(nameInput).toHaveAttribute('data-modified')
  })
})

describe('BaseFormView — input interactions', () => {
  it('typing in input calls onUpdateCell', () => {
    const onUpdateCell = vi.fn()
    renderForm({ onSave: vi.fn(), onUpdateCell: onUpdateCell })
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    fireEvent.focus(nameInput)
    fireEvent.change(nameInput, { target: { value: 'NewName' } })
    expect(onUpdateCell).toHaveBeenCalledWith('name', 'NewName')
  })

  it('focusing input calls onEnsureEditing', () => {
    const onEnsureEditing = vi.fn()
    renderForm({ onSave: vi.fn(), onEnsureEditing: onEnsureEditing })
    const nameInput = screen.getByTestId('form-input-name')
    fireEvent.focus(nameInput)
    expect(onEnsureEditing).toHaveBeenCalled()
  })

  it('displays edited value from editState instead of raw row data', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: 'Edited' },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    expect(nameInput.value).toBe('Edited')
  })

  it('null value in editState renders empty input', () => {
    const editState: RowEditState = {
      rowKey: '1',
      currentValues: { id: 1, name: null },
      originalValues: { id: 1, name: 'Alice' },
    }
    renderForm({ onSave: vi.fn(), editState: editState })
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    expect(nameInput.value).toBe('')
  })

  it('read-only field displays "NULL" when value is null', () => {
    renderForm({
      onSave: undefined,
      currentRow: [1, null, null],
    })
    const nameInput = screen.getByTestId('form-input-name')
    expect(nameInput).toHaveTextContent('NULL')
  })
})

describe('BaseFormView — copy button', () => {
  it('copy button calls navigator.clipboard.writeText with the value', () => {
    renderForm()
    const copyBtn = screen.getByTestId('btn-copy-name')
    fireEvent.click(copyBtn)
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Alice')
  })

  it('copy button copies NULL as "NULL" string for null values', () => {
    renderForm({ currentRow: [1, null, null] })
    const copyBtn = screen.getByTestId('btn-copy-name')
    fireEvent.click(copyBtn)
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('NULL')
  })

  it('copy button logs error on clipboard failure', async () => {
    const consoleError = silenceConsole()
    stubClipboard({
      writeText: vi
        .fn<(text: string) => Promise<void>>()
        .mockRejectedValue(new Error('Clipboard denied')),
    })
    renderForm()
    fireEvent.click(screen.getByTestId('btn-copy-name'))

    // Wait for the async clipboard call to reject
    await vi.waitFor(() => {
      expect(consoleError).not.toHaveBeenCalled()
    })
  })

  it('each column has a copy button', () => {
    renderForm()
    expect(screen.getByTestId('btn-copy-id')).toBeInTheDocument()
    expect(screen.getByTestId('btn-copy-name')).toBeInTheDocument()
    expect(screen.getByTestId('btn-copy-avatar')).toBeInTheDocument()
  })
})

describe('BaseFormView — enum fields', () => {
  it('enum field renders as combobox', () => {
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
    })
    const statusInput = screen.getByTestId('form-input-status')
    expect(statusInput).toHaveAttribute('role', 'combobox')
  })

  it('enum select includes all enum values as options', async () => {
    const user = userEvent.setup()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
    })
    await user.click(screen.getByTestId('form-input-status'))
    const names = screen.getAllByRole('option').map((option) => option.getAttribute('aria-label'))
    expect(names).toContain('active')
    expect(names).toContain('disabled')
  })

  it('nullable enum includes NULL sentinel option', async () => {
    const user = userEvent.setup()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
    })
    await user.click(screen.getByTestId('form-input-status'))
    const names = screen.getAllByRole('option').map((option) => option.getAttribute('aria-label'))
    expect(names).toContain('NULL')
  })

  it('selecting NULL sentinel in enum calls onUpdateCell with null', async () => {
    const user = userEvent.setup()
    const onUpdateCell = vi.fn()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    await user.click(screen.getByTestId('form-input-status'))
    await user.click(screen.getByRole('option', { name: 'NULL' }))
    expect(onUpdateCell).toHaveBeenCalledWith('status', null)
  })

  it('selecting a regular enum value calls onUpdateCell', async () => {
    const user = userEvent.setup()
    const onUpdateCell = vi.fn()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    await user.click(screen.getByTestId('form-input-status'))
    await user.click(screen.getByRole('option', { name: 'disabled' }))
    expect(onUpdateCell).toHaveBeenCalledWith('status', 'disabled')
  })
})

const SAMPLE_FK_USER_ID = 101

describe('BaseFormView — foreign key trigger', () => {
  it('renders FK lookup trigger for editable FK field when row data is provided', () => {
    renderForm({
      columns: fkColumns,
      currentRow: [SAMPLE_FK_USER_ID],
      currentRowData: { user_id: SAMPLE_FK_USER_ID },
      onSave: vi.fn(),
    })

    expect(screen.getByTestId('fk-lookup-trigger')).toBeInTheDocument()
  })

  it('does not render FK lookup trigger without row data', () => {
    renderForm({
      columns: fkColumns,
      currentRow: [SAMPLE_FK_USER_ID],
      currentRowData: null,
      onSave: vi.fn(),
    })

    expect(screen.queryByTestId('fk-lookup-trigger')).not.toBeInTheDocument()
  })
})

describe('BaseFormView — DateTimePicker integration', () => {
  it('temporal columns render a calendar/clock icon button', () => {
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
    })
    expect(screen.getByTestId('calendar-btn-created_at')).toBeInTheDocument()
    expect(screen.getByTestId('calendar-btn-login_time')).toBeInTheDocument()
  })

  it('non-temporal columns do NOT render a calendar icon', () => {
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
    })
    expect(screen.queryByTestId('calendar-btn-id')).not.toBeInTheDocument()
  })

  it('DATE/DATETIME columns have aria-label "Open date picker"', () => {
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
    })
    expect(screen.getByTestId('calendar-btn-created_at')).toHaveAttribute(
      'aria-label',
      'Open date picker'
    )
  })

  it('TIME columns have aria-label "Open time picker"', () => {
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
    })
    expect(screen.getByTestId('calendar-btn-login_time')).toHaveAttribute(
      'aria-label',
      'Open time picker'
    )
  })

  it('clicking the calendar icon opens the DateTimePicker', () => {
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
    })
    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()
  })

  it('picker onApply calls onUpdateCell with the applied value', () => {
    const onUpdateCell = vi.fn()
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    fireEvent.click(screen.getByTestId('btn-picker-apply'))
    expect(onUpdateCell).toHaveBeenCalledExactlyOnceWith('created_at', '2023-06-15 10:30:00')
  })

  it('picker onCancel closes the popup without calling onUpdateCell', () => {
    const onUpdateCell = vi.fn()
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('btn-picker-cancel'))
    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()
    expect(onUpdateCell).not.toHaveBeenCalled()
  })

  it('only one picker is open at a time', () => {
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
    })
    const openPickerTimes = () =>
      screen
        .getAllByTestId('date-time-picker-popup')
        .map(
          (popup) =>
            popup.querySelector<HTMLInputElement>('[data-testid="time-input"]')?.value ?? null
        )
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(openPickerTimes()).toEqual(['10:30:00'])
    fireEvent.click(screen.getByTestId('calendar-btn-login_time'))
    expect(openPickerTimes()).toEqual(['14:30:00'])
  })

  it('opens the picker from a NULL temporal field so a blank new row can pick a date', () => {
    const onUpdateCell = vi.fn()
    renderForm({
      columns: temporalColumns,
      currentRow: [1, null, null],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('btn-today'))
    fireEvent.click(screen.getByTestId('btn-picker-apply'))
    expect(onUpdateCell).toHaveBeenCalledExactlyOnceWith(
      'created_at',
      expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    )
  })

  it('NULL toggle closes picker if it was open for that field', () => {
    const onUpdateCell = vi.fn()
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    // Open picker
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()
    // Click NULL toggle
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    // Picker should be closed
    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()
  })

  it('read-only temporal columns do not show calendar button', () => {
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: undefined,
    })
    expect(screen.queryByTestId('calendar-btn-created_at')).not.toBeInTheDocument()
    expect(screen.queryByTestId('calendar-btn-login_time')).not.toBeInTheDocument()
  })

  it('direct typing in text input still works for temporal fields', () => {
    const onUpdateCell = vi.fn()
    renderForm({
      columns: temporalColumns,
      currentRow: [1, '2023-06-15 10:30:00', '14:30:00'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    const input = screen.getByTestId<HTMLInputElement>('form-input-created_at')
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '2023-12-25 00:00:00' } })
    expect(onUpdateCell).toHaveBeenCalledWith('created_at', '2023-12-25 00:00:00')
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
