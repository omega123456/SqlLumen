import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

import { DateTimePicker } from '../../../components/shared/DateTimePicker'
import type { TemporalColumnType } from '../../../lib/date-utils'
import { dispatchWorkspaceTabDeactivated } from '../../../lib/workspace-tab-activity-events'
import { domRect } from '../../helpers/dom-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const AUTO_FOCUS_SETTLE_MS = 60
const SAMPLE_DATETIME = '2023-11-24 14:30:00'
const SAMPLE_DATE = '2023-11-24'
const SAMPLE_TIME = '09:30:00'
const WORKSPACE_TAB_ONE = 'workspace-tab-1'
const WORKSPACE_TAB_TWO = 'workspace-tab-2'

function createAnchorEl() {
  const div = document.createElement('div')
  div.getBoundingClientRect = () => domRect({ left: 100, top: 100, width: 200, height: 50 })
  document.body.appendChild(div)
  return div
}

let anchorEl: HTMLElement

function renderPicker(
  overrides: Partial<{
    value: string | null
    columnType: TemporalColumnType
    onApply: (v: string) => void
    onCancel: () => void
    workspaceTabId: string
  }> = {}
) {
  const props = {
    value: '2023-11-24 14:30:00',
    columnType: 'DATETIME' as TemporalColumnType,
    anchorEl: anchorEl,
    onApply: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  }
  return { ...render(<DateTimePicker {...props} />), props }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  anchorEl = createAnchorEl()
  vi.clearAllMocks()
})

describe('DateTimePicker', () => {
  // ---- Mode rendering ----

  it('renders popup portal with data-testid', () => {
    renderPicker()
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()
  })

  it('renders calendar section in DATE mode', () => {
    renderPicker({ value: '2023-11-24', columnType: 'DATE' })
    expect(screen.getByTestId('calendar-section')).toBeInTheDocument()
    expect(screen.queryByTestId('time-section')).not.toBeInTheDocument()
  })

  it('renders calendar + time in DATETIME mode', () => {
    renderPicker({ value: '2023-11-24 14:30:00', columnType: 'DATETIME' })
    expect(screen.getByTestId('calendar-section')).toBeInTheDocument()
    expect(screen.getByTestId('time-section')).toBeInTheDocument()
  })

  it('renders calendar + time in TIMESTAMP mode', () => {
    renderPicker({ value: '2023-11-24 14:30:00', columnType: 'TIMESTAMP' })
    expect(screen.getByTestId('calendar-section')).toBeInTheDocument()
    expect(screen.getByTestId('time-section')).toBeInTheDocument()
  })

  it('renders time input only in TIME mode', () => {
    renderPicker({ value: '09:30:00', columnType: 'TIME' })
    expect(screen.queryByTestId('calendar-section')).not.toBeInTheDocument()
    expect(screen.getByTestId('time-section')).toBeInTheDocument()
  })

  // ---- Apply button ----

  it('Apply button calls onApply with formatted MySQL string', () => {
    const onApply = vi.fn()
    renderPicker({ onApply: onApply, columnType: 'DATETIME', value: SAMPLE_DATETIME })

    const applyBtn = screen.getByTestId('btn-picker-apply')
    fireEvent.click(applyBtn)

    expect(onApply).toHaveBeenCalledExactlyOnceWith(SAMPLE_DATETIME)
  })

  it('Apply button for DATE mode returns date-only format', () => {
    const onApply = vi.fn()
    renderPicker({ onApply: onApply, columnType: 'DATE', value: SAMPLE_DATE })

    fireEvent.click(screen.getByTestId('btn-picker-apply'))

    expect(onApply).toHaveBeenCalledExactlyOnceWith(SAMPLE_DATE)
  })

  it('Apply button for TIME mode returns time-only format', () => {
    const onApply = vi.fn()
    renderPicker({ onApply: onApply, columnType: 'TIME', value: SAMPLE_TIME })

    fireEvent.click(screen.getByTestId('btn-picker-apply'))

    expect(onApply).toHaveBeenCalledExactlyOnceWith(SAMPLE_TIME)
  })

  it('selecting a calendar day applies the date immediately', () => {
    const onApply = vi.fn()
    renderPicker({ onApply: onApply, columnType: 'DATETIME', value: SAMPLE_DATETIME })

    fireEvent.click(screen.getByLabelText(/choose wednesday, november 15th, 2023/i))

    expect(onApply).toHaveBeenCalledWith('2023-11-15 14:30:00')
  })

  // ---- Cancel button ----

  it('Cancel button calls onCancel', () => {
    const onCancel = vi.fn()
    renderPicker({ onCancel })

    fireEvent.click(screen.getByTestId('btn-picker-cancel'))
    expect(onCancel).toHaveBeenCalledExactlyOnceWith(expect.any(Object))
  })

  it('Cancel does not call onApply', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()
    renderPicker({ onApply, onCancel })

    fireEvent.click(screen.getByTestId('btn-picker-cancel'))
    expect(onCancel).toHaveBeenCalledExactlyOnceWith(expect.any(Object))
    expect(onApply).not.toHaveBeenCalled()
  })

  // ---- Escape key ----

  it('Escape key calls onCancel', () => {
    const onCancel = vi.fn()
    renderPicker({ onCancel })

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledExactlyOnceWith()
  })

  // ---- Enter key ----

  it('Enter key does NOT call onApply directly (day selection is handled by react-datepicker)', () => {
    const onApply = vi.fn()
    renderPicker({ onApply })

    fireEvent.keyDown(document, { key: 'Enter' })
    expect(onApply).not.toHaveBeenCalled()
  })

  // ---- Today button ----

  it('Today button is rendered in calendar modes', () => {
    renderPicker({ columnType: 'DATE', value: '2023-11-24' })
    expect(screen.getByTestId('btn-today')).toBeInTheDocument()
  })

  it('Today button pre-selects today without calling onApply', () => {
    const onApply = vi.fn()
    renderPicker({ onApply: onApply, columnType: 'DATE', value: '2023-11-24' })

    fireEvent.click(screen.getByTestId('btn-today'))
    expect(onApply).not.toHaveBeenCalled()
  })

  // ---- Click outside ----

  it('click outside calls onCancel', () => {
    const onCancel = vi.fn()
    renderPicker({ onCancel })

    fireEvent.mouseDown(document.body)
    expect(onCancel).toHaveBeenCalledExactlyOnceWith()
  })

  it('calls onCancel when its owning workspace tab deactivates', () => {
    const onCancel = vi.fn()
    renderPicker({ onCancel: onCancel, workspaceTabId: WORKSPACE_TAB_ONE })

    act(() => {
      dispatchWorkspaceTabDeactivated(WORKSPACE_TAB_ONE, TEST_CONNECTION_ID)
    })

    expect(onCancel).toHaveBeenCalledExactlyOnceWith()
  })

  it('ignores workspace tab deactivation events for other tabs', () => {
    const onCancel = vi.fn()
    renderPicker({ onCancel: onCancel, workspaceTabId: WORKSPACE_TAB_ONE })

    act(() => {
      dispatchWorkspaceTabDeactivated(WORKSPACE_TAB_TWO, TEST_CONNECTION_ID)
    })

    expect(onCancel).not.toHaveBeenCalled()
  })

  // ---- Time input ----

  it('time input shows initial time value', () => {
    renderPicker({ columnType: 'DATETIME', value: '2023-11-24 14:30:00' })

    const timeInput = screen.getByTestId<HTMLInputElement>('time-input')
    expect(timeInput.value).toBe('14:30:00')
  })

  it('time input allows editing', () => {
    renderPicker({ columnType: 'DATETIME', value: '2023-11-24 14:30:00' })

    const timeInput = screen.getByTestId<HTMLInputElement>('time-input')
    fireEvent.change(timeInput, { target: { value: '16:45:30' } })
    expect(timeInput.value).toBe('16:45:30')
  })

  // ---- Null value handling ----

  it('renders with null value without crashing', () => {
    renderPicker({ value: null, columnType: 'DATETIME' })
    expect(screen.getByTestId('date-time-picker-popup')).toBeInTheDocument()
  })

  // ---- Calendar header ----

  it('calendar header shows month navigation arrows', () => {
    renderPicker({ columnType: 'DATE', value: '2023-11-24' })
    expect(screen.getByTestId('btn-prev-month')).toBeInTheDocument()
    expect(screen.getByTestId('btn-next-month')).toBeInTheDocument()
  })

  // ---- Value prop sync (controlled behavior) ----

  it('syncs localDate and timeInput when value prop changes externally', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(
      <DateTimePicker
        value="2023-11-24 14:30:00"
        columnType="DATETIME"
        anchorEl={anchorEl}
        onApply={onApply}
        onCancel={onCancel}
      />
    )

    // Time input should show initial time
    const timeInput = screen.getByTestId<HTMLInputElement>('time-input')
    expect(timeInput.value).toBe('14:30:00')

    // Re-render with a different value (simulating parent change)
    rerender(
      <DateTimePicker
        value="2024-06-15 09:00:00"
        columnType="DATETIME"
        anchorEl={anchorEl}
        onApply={onApply}
        onCancel={onCancel}
      />
    )

    // Time input should reflect the new value
    expect(timeInput.value).toBe('09:00:00')

    // Apply should emit the new value, not the stale initial value
    fireEvent.click(screen.getByTestId('btn-picker-apply'))
    expect(onApply).toHaveBeenCalledWith('2024-06-15 09:00:00')
  })

  it('syncs localDate for DATE mode when value prop changes', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(
      <DateTimePicker
        value="2023-11-24"
        columnType="DATE"
        anchorEl={anchorEl}
        onApply={onApply}
        onCancel={onCancel}
      />
    )

    // Re-render with a different date
    rerender(
      <DateTimePicker
        value="2024-01-15"
        columnType="DATE"
        anchorEl={anchorEl}
        onApply={onApply}
        onCancel={onCancel}
      />
    )

    // Apply should emit the new date
    fireEvent.click(screen.getByTestId('btn-picker-apply'))
    expect(onApply).toHaveBeenCalledWith('2024-01-15')
  })

  it('does not reset user selection when value prop stays the same', () => {
    const onApply = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(
      <DateTimePicker
        value="2023-11-24 14:30:00"
        columnType="DATETIME"
        anchorEl={anchorEl}
        onApply={onApply}
        onCancel={onCancel}
      />
    )

    // Change the time input manually
    const timeInput = screen.getByTestId<HTMLInputElement>('time-input')
    fireEvent.change(timeInput, { target: { value: '16:45:30' } })
    expect(timeInput.value).toBe('16:45:30')

    // Re-render with the SAME value (parent re-rendered but didn't change value)
    rerender(
      <DateTimePicker
        value="2023-11-24 14:30:00"
        columnType="DATETIME"
        anchorEl={anchorEl}
        onApply={onApply}
        onCancel={onCancel}
      />
    )

    // User's in-progress edit should NOT be wiped
    expect(timeInput.value).toBe('16:45:30')
  })

  it('Apply then calls onApply only once for TIME mode', () => {
    const onApply = vi.fn()
    renderPicker({ onApply: onApply, columnType: 'TIME', value: '12:00:00' })

    fireEvent.click(screen.getByTestId('btn-picker-apply'))
    expect(onApply).toHaveBeenCalledExactlyOnceWith('12:00:00')
  })

  it('auto-focuses the selected day inside the picker on mount', async () => {
    vi.useFakeTimers()
    renderPicker({ columnType: 'DATE', value: SAMPLE_DATE })

    await act(async () => {
      vi.advanceTimersByTime(AUTO_FOCUS_SETTLE_MS)
    })

    const popup = screen.getByTestId('date-time-picker-popup')
    expect(popup.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toHaveTextContent('24')

    vi.useRealTimers()
  })

  it('tab order cycles through interactive picker elements', () => {
    renderPicker({ columnType: 'DATETIME', value: SAMPLE_DATETIME })

    const popup = screen.getByTestId('date-time-picker-popup')
    const focusableElements = popup.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )

    const labels = Array.from(focusableElements).map(
      (element) =>
        element.getAttribute('data-testid') || element.textContent?.trim() || element.tagName
    )
    expect(labels).toEqual([
      'btn-prev-month',
      'btn-next-month',
      'btn-today',
      '24',
      'time-input',
      'btn-picker-cancel',
      'btn-picker-apply',
    ])
  })
})
