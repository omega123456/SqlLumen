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
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    expect(editedCell(1)).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/))
  })

  it('clicking calendar button opens date picker for non-null temporal field', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByText('Apply')).toBeInTheDocument()
    expect(screen.getByText('Cancel')).toBeInTheDocument()
  })

  it('applying date picker value calls onUpdateCell and closes picker', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByText('Apply')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Apply'))
    expect(editedCell(1)).toEqual(expect.any(String))
    expect(screen.queryByText('Apply')).not.toBeInTheDocument()
  })

  it('toggling NULL on closes open picker for that field', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    fireEvent.click(screen.getByTestId('calendar-btn-created_at'))
    expect(screen.getByText('Apply')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('btn-null-created_at'))
    expect(screen.queryByText('Apply')).not.toBeInTheDocument()
    expect(editedCell(1)).toEqual(null)
  })

  it('clicking temporal input opens picker on first focus (first-click-open)', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    const input = screen.getByTestId('form-input-created_at')
    fireEvent.click(input)
    expect(screen.getByText('Apply')).toBeInTheDocument()
  })

  it('blurring temporal input resets focus tracking', () => {
    renderForm(<ResultFormView {...temporalDefaultProps} {...buildTemporalEditProps()} />)
    const input = screen.getByTestId('form-input-created_at')
    fireEvent.focus(input)
    fireEvent.blur(input)
    expect(screen.getByTestId('form-input-created_at')).toBeInTheDocument()
  })
})
