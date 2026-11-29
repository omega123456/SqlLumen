import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { renderForm, temporalColumns, setUpBaseFormViewTest } from './test-helpers'

beforeEach(() => {
  setUpBaseFormViewTest()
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
