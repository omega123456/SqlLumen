import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { RowEditState } from '../../../../types/shared-data-view'
import { bytesEnvelope } from '../../../../lib/blob-utils'
import {
  renderForm,
  temporalColumns,
  enumColumns,
  jsonColumns,
  setUpBaseFormViewTest,
} from './test-helpers'

beforeEach(() => {
  setUpBaseFormViewTest()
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
    const blobViewButton = screen.getByTestId('btn-blob-view-avatar')
    expect(blobViewButton).toBeInTheDocument()
    expect(blobViewButton).toHaveTextContent('View/Edit')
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
    const blobViewButton = screen.getByTestId('btn-blob-view-avatar')
    expect(blobViewButton).toBeDisabled()
    expect(blobViewButton).toHaveAttribute('title', 'Cannot view BLOB — table has no primary key')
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
    const nullToggleButton = screen.getByTestId('btn-null-name')
    expect(nullToggleButton).toHaveTextContent('Set NULL')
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
    const nullToggleButton = screen.getByTestId('btn-null-name')
    expect(nullToggleButton).toHaveTextContent('Set value')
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
