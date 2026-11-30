import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import DateTimeCellEditor from '../../../../components/shared/DateTimeCellEditor'
import {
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
  it('Escape key calls onClose(false, false) when picker is NOT open', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getAllByRole('textbox')[0]
    fireEvent.keyDown(input, { key: 'Escape' })

    expect(props.onClose).toHaveBeenCalledWith(false, false)
  })

  it('first Escape when picker is open closes only the picker (not the cell edit)', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    fireEvent.click(screen.getByTestId('grid-calendar-btn'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()

    const input = screen.getAllByRole('textbox')[0]
    fireEvent.keyDown(input, { key: 'Escape' })

    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()

    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('second Escape (after picker closed) cancels the cell edit', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    fireEvent.click(screen.getByTestId('grid-calendar-btn'))
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()

    const input = screen.getAllByRole('textbox')[0]

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('date-time-picker-popup')).not.toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledWith(false, false)
  })

  it('direct typing in text input works', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.change(input, { target: { value: '2024-01-01 12:00:00' } })

    expect(input.value).toBe('2024-01-01 12:00:00')

    expect(props.onRowChange).toHaveBeenCalledWith(
      expect.objectContaining({ created_at: '2024-01-01 12:00:00' })
    )
  })

  it('input shows empty string when row value is null', () => {
    const props = makeMockProps({ row: { id: 1, created_at: null } })
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('')
  })

  it('auto-focuses input on mount', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole('textbox')
    expect(input).toHaveFocus()
  })

  it('typing in input when null clears null state', () => {
    const props = makeMockProps({ row: { id: 1, created_at: null } })
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole<HTMLInputElement>('textbox')
    expect(input.value).toBe('')

    fireEvent.change(input, { target: { value: '2024-01-01' } })

    expect(input.value).toBe('2024-01-01')
  })

  it('Escape key restores original value', () => {
    const props = makeMockProps({ row: { id: 1, created_at: '2023-11-24' } })
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: '2099-12-31' } })

    fireEvent.keyDown(input, { key: 'Escape' })

    expect(props.onClose).toHaveBeenCalledWith(false, false)
  })

  it('Tab key commits the current value', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole('textbox')
    fireEvent.keyDown(input, { key: 'Tab' })

    expect(props.onRowChange).toHaveBeenCalledWith(
      expect.objectContaining({ created_at: '2023-11-24' }),
      true
    )
  })

  it('Enter key commits the current value', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    const input = screen.getByRole('textbox')
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(props.onRowChange).toHaveBeenCalledWith(
      expect.objectContaining({ created_at: '2023-11-24' }),
      true
    )
  })

  it('double-update guard: onRowChange receives already-applied picker value', () => {
    const props = makeMockProps()
    render(<DateTimeCellEditor {...props} />)

    fireEvent.click(screen.getByTestId('grid-calendar-btn'))
    fireEvent.click(screen.getByTestId('btn-today'))
    fireEvent.click(screen.getByTestId('btn-picker-apply'))

    expect(screen.getAllByRole('textbox')[0]).toHaveValue('2025-06-15 11:00:00')

    expect(editedCellValues.created_at).toBe('2025-06-15 11:00:00')
  })
})
