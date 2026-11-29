import { describe, it, expect, beforeEach } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { useQueryStore } from '../../../../../stores/query-store'
import type { RowEditState } from '../../../../../types/schema'
import { stubClipboard } from '../../../../helpers/dom-test-utils'
import { TEST_TAB_ID } from '../../../../helpers/test-constants'
import {
  editedCell,
  renderForm,
  mockClipboardWriteText,
  defaultProps,
  buildTabState,
  setUpDataFormViewTest,
  baseEditState,
  buildEditProps,
  temporalColumns,
  temporalRows,
  temporalEditState,
  temporalDefaultProps,
  buildTemporalEditProps,
} from './test-helpers'
import { ResultFormView } from './test-constants'

stubClipboard({ writeText: mockClipboardWriteText })
beforeEach(() => {
  setUpDataFormViewTest()
})

describe('DataFormView — Temporal Fields', () => {
  beforeEach(() => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: buildTabState({
          view: { slot: { columns: temporalColumns, totalRows: 1 } },
          rows: temporalRows,
        }),
      },
    })
  })

  it('copies NULL for null-value editable fields', async () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: null, email: 'alice@example.com' },
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    // Copy the name field which is null in edit state
    fireEvent.click(screen.getByTestId('btn-copy-name'))
    await waitFor(() => {
      expect(mockClipboardWriteText).toHaveBeenCalledWith('NULL')
    })
  })

  it('renders calendar button for DATETIME columns', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    expect(screen.getByTestId('calendar-btn-created_at')).toBeInTheDocument()
    expect(
      screen.getAllByLabelText('Open date picker').map((button) => button.dataset.testid)
    ).toEqual(['calendar-btn-created_at', 'calendar-btn-birth_date'])
  })

  it('renders clock button for TIME columns', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    expect(screen.getByTestId('calendar-btn-login_time')).toBeInTheDocument()
    expect(screen.getByLabelText('Open time picker')).toBeInTheDocument()
  })

  it('toggles NULL off with today date for temporal columns', () => {
    const nullEditState: RowEditState = {
      ...temporalEditState,
      currentValues: {
        created_at: null,
        birth_date: null,
        login_time: null,
      },
    }
    renderForm(
      <ResultFormView
        {...temporalDefaultProps}
        {...buildTemporalEditProps({
          editState: nullEditState,
        })}
      />
    )
    // Toggle NULL off for created_at (DATETIME column)
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    // Should be called with a date string (not empty string)
    expect(editedCell(1)).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/))
  })

  it('clicking calendar button opens date picker for non-null temporal field', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    // Click the calendar button for created_at (DATETIME) which is non-null
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    // The DateTimePicker should now be rendered (portal-based)
    // Verify picker controls appear (Apply / Cancel buttons from DateTimePicker)
    expect(screen.getByText('Apply')).toBeInTheDocument()
    expect(screen.getByText('Cancel')).toBeInTheDocument()
  })

  it('applying date picker value calls onUpdateCell and closes picker', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    // Open picker for created_at (DATETIME)
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByText('Apply')).toBeInTheDocument()
    // Click Apply to close the picker with the current value
    fireEvent.click(screen.getByText('Apply'))
    // onUpdateCell should have been called with the value
    expect(editedCell(1)).toEqual(expect.any(String))
    // Picker should be dismissed
    expect(screen.queryByText('Apply')).not.toBeInTheDocument()
  })

  it('toggling NULL on closes open picker for that field', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    // Open picker for created_at
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByText('Apply')).toBeInTheDocument()
    // Toggle NULL on for created_at
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    // Picker should be dismissed (toggling NULL closes open picker)
    expect(screen.queryByText('Apply')).not.toBeInTheDocument()
    // Should have set value to null
    expect(editedCell(1)).toEqual(null)
  })

  it('clicking temporal input opens picker on first focus (first-click-open)', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    const input = screen.getByTestId('form-input-created_at') // created_at DATETIME
    // Click the input — this fires focus + click; since input wasn't already focused,
    // the onClick handler should open the picker
    fireEvent.click(input)
    // DateTimePicker should now be visible
    expect(screen.getByText('Apply')).toBeInTheDocument()
  })

  it('blurring temporal input resets focus tracking', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    const input = screen.getByTestId('form-input-created_at') // created_at DATETIME
    // Focus and then blur to exercise the onBlur handler
    fireEvent.focus(input)
    fireEvent.blur(input)
    // No crash; the ref is reset — verify component is still rendered
    expect(screen.getByTestId('form-input-created_at')).toBeInTheDocument()
  })
})
