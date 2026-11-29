import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import DateTimeCellEditor from '../../../../components/shared/DateTimeCellEditor'
import {
  makeColumnMeta,
  makeMockProps,
  editedCellValues,
  setUpDateTimeCellEditorTest,
  cleanUpDateTimeCellEditorTest,
} from './test-helpers'

beforeEach(() => {
  setUpDateTimeCellEditorTest()
})
afterEach(() => {
  cleanUpDateTimeCellEditorTest()
})

describe('DateTimeCellEditor', () => {
  it('renders text input with calendar button', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    expect(screen.getByTestId('datetime-cell-editor')).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(screen.getByTestId('grid-calendar-btn')).toBeInTheDocument()
  })

  it('shows the calendar adornment next to the input', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    expect(screen.getByRole('textbox')).toBeInTheDocument()
    expect(screen.getByTestId('grid-calendar-btn')).toBeInTheDocument()
  })

  it('displays Clock icon for TIME columns', () => {
    const props = makeMockProps({
      row: { id: 1, login_time: '14:30:00' },
      column: { key: 'login_time' },
      columnMeta: makeColumnMeta('login_time', 'TIME', { isNullable: true }),
    })
    render(<DateTimeCellEditor {...props} />)

    expect(screen.getByTestId('grid-calendar-btn')).toBeInTheDocument()
  })

  it('displays the initial value in the input', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('2023-11-24')
  })

  it('prefers initialInputValue when typing activation opens the editor', () => {
    const props = makeMockProps({ initialInputValue: '2', selectAllOnFocus: false })
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('2')
  })

  it('clicking calendar button shows picker (renders mock DateTimePicker)', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    // Picker should NOT be visible yet
    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()

    // Click the calendar button
    fireEvent.click(screen.getByTestId('grid-calendar-btn'))

    // Picker should now be visible
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()
  })

  it('picker onApply updates value and closes picker; calls updateCellValue', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    // Open picker
    fireEvent.click(screen.getByTestId('grid-calendar-btn'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('btn-today'))
    fireEvent.change(screen.getByTestId('time-input'), { target: { value: '16:45:00' } })
    fireEvent.click(screen.getByTestId('btn-picker-apply'))

    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()

    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('2025-06-15 16:45:00')
    expect(props.onRowChange).toHaveBeenCalledWith(
      expect.objectContaining({ created_at: '2025-06-15 16:45:00' })
    )
    expect(editedCellValues.created_at).toBe('2025-06-15 16:45:00')
  })

  it('picker onApply commits the active grid editor so the grid persists the selected date', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    fireEvent.click(screen.getByTestId('grid-calendar-btn'))
    fireEvent.click(screen.getByTestId('btn-today'))
    fireEvent.click(screen.getByTestId('btn-picker-apply'))

    expect(props.onClose).toHaveBeenCalledWith(true, false)
  })

  it('picker onCancel closes picker without updating value', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    // Open picker
    fireEvent.click(screen.getByTestId('grid-calendar-btn'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('btn-picker-cancel'))

    // Picker should be closed
    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()

    // Value should remain unchanged
    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('2023-11-24')
  })

  it('toggling NULL on while picker is open closes the picker', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    // Open picker
    fireEvent.click(screen.getByTestId('grid-calendar-btn'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()

    // Toggle NULL on — picker should close
    const nullToggle = screen.getByText('NULL')
    fireEvent.click(nullToggle)

    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()

    // onRowChange should have been called with null
    expect(props.onRowChange).toHaveBeenCalledWith(expect.objectContaining({ created_at: null }))
  })

  it('NULL toggle behavior: toggling null on sets value to null', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    // Should have NULL toggle since isNullable=true
    const nullToggle = screen.getByText('NULL')
    expect(nullToggle).toBeInTheDocument()

    // Toggle NULL on
    fireEvent.click(nullToggle)

    // Input should be empty
    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('')
  })

  it('NULL toggle off prefills temporal values from the current clock', () => {
    const props = makeMockProps({ row: { id: 1, created_at: null } })
    render(<DateTimeCellEditor {...props} />)

    // Should start as null (empty input)
    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('')

    // Toggle NULL off
    const nullToggle = screen.getByText('NULL')
    fireEvent.click(nullToggle)

    expect(input.value).toBe('2025-06-15 11:00:00')
  })

  it('does NOT show NULL toggle when isNullable is false', () => {
    const props = makeMockProps({
      isNullable: false,
      columnMeta: makeColumnMeta('created_at', 'DATETIME', { isNullable: false }),
    })
    render(<DateTimeCellEditor {...props} />)

    expect(screen.queryByText('NULL')).not.toBeInTheDocument()
  })

  it('opens the picker on a blank new-row date cell and applying a date fills the cell', () => {
    const props = makeMockProps({
      row: { id: 1, created_at: null },
      isNullable: false,
      columnMeta: makeColumnMeta('created_at', 'DATE'),
    })
    render(<DateTimeCellEditor {...props} />)

    const calendarButton = screen.getByTestId('grid-calendar-btn')
    expect(calendarButton).not.toBeDisabled()
    fireEvent.click(calendarButton)
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('btn-today'))
    fireEvent.click(screen.getByTestId('btn-picker-apply'))

    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('2025-06-15')
    expect(props.onRowChange).toHaveBeenCalledWith(
      expect.objectContaining({ created_at: '2025-06-15' })
    )
    expect(props.onClose).toHaveBeenCalledWith(true, false)
  })
})
