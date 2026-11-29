import { describe, it, expect, beforeEach } from 'vitest'
import { act, screen, fireEvent, waitFor } from '@testing-library/react'
import { applySavedRowValues } from '../../../../../lib/result-window-cache'
import { useQueryStore } from '../../../../../stores/query-store'
import type { RowEditState } from '../../../../../types/schema'
import { dataViewResult } from '../../../../helpers/data-view-test-utils'
import { ipc } from '../../../../ipc-mock'
import { stubClipboard } from '../../../../helpers/dom-test-utils'
import {
  FAR_ROW_INDEX,
  FAR_ROW_WINDOW,
  FAR_VIEW_ROW_COUNT,
  FOURTH_ROW_INDEX,
  OTHER_SAVED_BASE_INDEX,
  THIRD_ROW_INDEX,
  UNFETCHABLE_ROW_INDEX,
} from './DataFormView.fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../../helpers/test-constants'
import {
  renderForm,
  mockClipboardWriteText,
  defaultProps,
  buildTabState,
  setUpDataFormViewTest,
  baseEditState,
  buildEditProps,
} from './test-helpers'
import { ResultFormView } from './test-constants'

stubClipboard({ writeText: mockClipboardWriteText })
beforeEach(() => {
  setUpDataFormViewTest()
})

describe('DataFormView — Edit Mode', () => {
  it('fetches a row outside the loaded pages when navigating to it', async () => {
    ipc.overridePayload('fetch_result_window', (args) => ({
      offset: args?.offset,
      ...FAR_ROW_WINDOW,
    }))
    renderForm(
      <ResultFormView
        {...defaultProps}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={FAR_ROW_INDEX}
      />
    )
    expect(await screen.findByTestId('form-record-label')).toHaveTextContent(
      /^Record 3,?500 of 4,?000$/
    )
    await waitFor(() => expect(screen.getByTestId('form-input-name')).toHaveTextContent('Far'))
    expect(ipc.payloads('fetch_result_window')[0]).toMatchObject({
      offset: FAR_ROW_INDEX,
      limit: 1,
    })
  })

  it('shows a saved edit of a fetched row outside the loaded pages', async () => {
    ipc.overridePayload('fetch_result_window', (args) => ({
      offset: args?.offset,
      ...FAR_ROW_WINDOW,
    }))
    renderForm(
      <ResultFormView
        {...defaultProps}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={FAR_ROW_INDEX}
      />
    )
    await waitFor(() => expect(screen.getByTestId('form-input-name')).toHaveTextContent('Far'))

    // The store saved the row: base index 3499, column 1 changed.
    act(() => {
      applySavedRowValues({
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        queryId: 'q-grid',
        baseIndex: FAR_ROW_INDEX,
        updates: { 1: 'Farther' },
      })
    })
    await waitFor(() => expect(screen.getByTestId('form-input-name')).toHaveTextContent('Farther'))
    // A save of another row leaves the shown row alone.
    act(() => {
      applySavedRowValues({
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        queryId: 'q-grid',
        baseIndex: OTHER_SAVED_BASE_INDEX,
        updates: { 1: 'Other' },
      })
    })
    expect(screen.getByTestId('form-input-name')).toHaveTextContent('Farther')
    expect(ipc.payloads('fetch_result_window')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        queryId: 'q-grid',
        viewVersion: 1,
        offset: FAR_ROW_INDEX,
        limit: 1,
      },
    ])
  })

  it('routes results_expired while fetching the row to the expired block', async () => {
    ipc.override('fetch_result_window', () => {
      throw new Error('results_expired: gone')
    })
    renderForm(
      <ResultFormView
        {...defaultProps}
        rows={[]}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={UNFETCHABLE_ROW_INDEX}
      />
    )
    await waitFor(() =>
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].results[0].view.residency.isExpired).toBe(
        true
      )
    )
  })

  it('logs and keeps the form empty when the row cannot be fetched', async () => {
    ipc.override('fetch_result_window', () => {
      throw new Error('offline')
    })
    renderForm(
      <ResultFormView
        {...defaultProps}
        rows={[]}
        totalRows={FAR_VIEW_ROW_COUNT}
        selectedRowIndex={UNFETCHABLE_ROW_INDEX}
      />
    )
    await waitFor(() =>
      expect(ipc.payloads('log_frontend')).toEqual([
        { level: 'warn', message: '[data-form-view] could not load row 3001: offline' },
      ])
    )
  })

  it('auto-saves modifications and navigates in edit mode (not prompt)', async () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(
      <ResultFormView
        {...defaultProps}
        selectedRowIndex={THIRD_ROW_INDEX}
        {...buildEditProps({ editState })}
      />
    )
    fireEvent.click(screen.getByTestId('btn-form-next'))
    await waitFor(() => expect(dataViewResult().selection.rowIndex).toBe(FOURTH_ROW_INDEX))
    expect(ipc.payloads('update_table_row')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        database: 'db',
        table: 'users',
        primaryKeyColumns: ['id'],
        originalPrimaryKeyValues: { id: 1 },
        updatedValues: { name: 'Modified' },
      },
    ])
  })

  it('discards unmodified edit state and navigates directly in edit mode', () => {
    renderForm(
      <ResultFormView {...defaultProps} selectedRowIndex={THIRD_ROW_INDEX} {...buildEditProps()} />
    )
    fireEvent.click(screen.getByTestId('btn-form-next'))
    expect(dataViewResult().edit.state).toBeNull()
    expect(dataViewResult().selection.rowIndex).toBe(FOURTH_ROW_INDEX)
  })

  it('stays on record when auto-save fails during navigation', async () => {
    ipc.override('update_table_row', () => {
      throw new Error('save failed')
    })
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'Modified', email: 'alice@example.com' },
      modifiedColumns: new Set(['name']),
    }
    renderForm(
      <ResultFormView
        {...defaultProps}
        selectedRowIndex={THIRD_ROW_INDEX}
        {...buildEditProps({ editState })}
      />
    )
    fireEvent.click(screen.getByTestId('btn-form-next'))
    await waitFor(() => expect(dataViewResult().edit.saveError).toBe('save failed'))
    expect(dataViewResult().selection.rowIndex).toBe(THIRD_ROW_INDEX)
  })

  it('uses edit state values when actively editing the current row', () => {
    const editState: RowEditState = {
      ...baseEditState,
      currentValues: { name: 'EditedName', email: 'edited@example.com' },
      modifiedColumns: new Set(['name', 'email']),
    }
    renderForm(<ResultFormView {...defaultProps} {...buildEditProps({ editState })} />)
    const nameInput = screen.getByTestId<HTMLInputElement>('form-input-name')
    expect(nameInput.value).toBe('EditedName')
    const emailInput = screen.getByTestId<HTMLInputElement>('form-input-email')
    expect(emailInput.value).toBe('edited@example.com')
  })

  it('keeps the fallback row uncommitted to store selection while selectedRowIndex is null', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: buildTabState({
          view: { selection: { rowIndex: null } },
        }),
      },
    })

    renderForm(
      <ResultFormView
        {...defaultProps}
        selectedRowIndex={null}
        {...buildEditProps({ editState: null, editingRowIndex: null })}
      />
    )

    fireEvent.focus(screen.getByTestId('form-input-name'))

    const result = useQueryStore.getState().tabs[TEST_TAB_ID]?.results[0]
    expect(result?.view.selection.rowIndex).toBeNull()
    expect(screen.getByTestId('form-record-label')).toHaveTextContent(/^Record 1 of 5$/)
  })
})
