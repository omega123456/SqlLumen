import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import type { RowEditState } from '../../../../types/shared-data-view'
import { mockColumns, renderForm, setUpBaseFormViewTest } from './test-helpers'

beforeEach(() => {
  setUpBaseFormViewTest()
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
