import { describe, it, expect, beforeEach } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ID_INT_COLUMNS, flat } from '../../../../helpers/query-test-utils'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { expectToast, ipc } from '../../../../ipc-mock'
import {
  setupTabState,
  renderToolbar,
  setUpDataToolbarTest,
  tabId,
  setupInsertableTab,
} from './test-helpers'
import { EDITING_USER_ROW_TAB_STATE, ORDERED_ROW_ACTION_NAMES } from './DataToolbar.fixtures'

beforeEach(() => {
  setUpDataToolbarTest()
})

describe('DataToolbar', () => {
  it('shows the row actions in table-data order when editable result mode is active', () => {
    setupTabState(tabId, EDITING_USER_ROW_TAB_STATE)

    renderToolbar()

    const rowActionNames = new Set(ORDERED_ROW_ACTION_NAMES)
    const actionNames = screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? '')
      .filter((name) => rowActionNames.has(name))

    expect(actionNames).toEqual(ORDERED_ROW_ACTION_NAMES)
    expect(screen.getByTestId('btn-save')).toBeEnabled()
    expect(screen.getByTestId('btn-save')).toHaveTextContent('Save')
    expect(screen.getByTestId('btn-discard')).toBeEnabled()
    expect(screen.getByTestId('btn-discard')).toHaveTextContent('Discard')
    expect(screen.getByTestId('btn-add-row').textContent).toBe('')
  })

  it('keeps Clone enabled when no unsaved edit exists while Save and Discard stay disabled', () => {
    setupInsertableTab()

    renderToolbar()

    expect(screen.getByTestId('btn-clone-row')).toBeEnabled()
    expect(screen.getByTestId('btn-clone-row')).toHaveAttribute(
      'title',
      'Clone selected row; auto-increment, generated and binary key fields are left blank.'
    )
    expect(screen.getByTestId('btn-save')).toBeDisabled()
    expect(screen.getByTestId('btn-save').textContent).toBe('')
    expect(screen.getByTestId('btn-save')).toHaveAccessibleName('Save changes')
    expect(screen.getByTestId('btn-discard')).toBeDisabled()
    expect(screen.getByTestId('btn-discard').textContent).toBe('')
    expect(screen.getByTestId('btn-discard')).toHaveAccessibleName('Discard changes')
  })

  it('disables Add and Clone when the current view does not support row insertion', () => {
    setupTabState(tabId, {
      status: 'success',
      view: {
        mode: 'text',
        slot: { columns: ID_INT_COLUMNS },
        selection: { rowIndex: 0 },
        editTarget: { tableName: 'users' },
      },
      rows: [[1]],
    })

    renderToolbar()

    expect(screen.getByTestId('btn-add-row')).toBeDisabled()
    expect(screen.getByTestId('btn-clone-row')).toBeDisabled()
  })

  it('clicking Clone selects and edits the cloned draft row', () => {
    setupInsertableTab()

    renderToolbar()

    fireEvent.click(screen.getByTestId('btn-clone-row'))

    const result = flat(tabId)
    expect(result.rows).toEqual([[1, 'Alice']])
    expect(result.view.edit.draftRow).not.toBeNull()
    expect(result.view.selection.rowIndex).toBe(1)
    expect(result.view.edit.rowIndex).toBe(1)
    expect(result.view.edit.state?.isNewRow).toBe(true)
  })

  it('clicking Add opens an empty draft row after the last view row', () => {
    setupInsertableTab()

    renderToolbar()

    fireEvent.click(screen.getByTestId('btn-add-row'))

    const result = flat(tabId)
    expect(result.view.edit.draftRow).toEqual([null, null])
    expect(result.view.selection.rowIndex).toBe(1)
    expect(result.view.edit.rowIndex).toBe(1)
    expect(result.view.edit.state?.isNewRow).toBe(true)
  })

  it('blocks Save with the invalid date toast when an edited date is invalid', async () => {
    const createdAtColumn = makeTableColumnMeta({ name: 'created_at', dataType: 'date' })
    setupInsertableTab({
      view: {
        slot: {
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'created_at', dataType: 'DATE' },
          ],
        },
        selection: { rowIndex: null },
        edit: {
          rowIndex: 0,
          state: {
            rowKey: { id: 1 },
            originalValues: { id: 1, created_at: '2025-01-01' },
            currentValues: { id: 1, created_at: 'not-a-date' },
            modifiedColumns: new Set(['created_at']),
            isNewRow: false,
          },
        },
        editTarget: {
          bindings: new Map([
            [0, 'id'],
            [1, 'created_at'],
          ]),
          tables: {
            users: {
              database: 'app',
              table: 'users',
              columns: [createdAtColumn],
              primaryKey: {
                keyColumns: ['id'],
                hasAutoIncrement: false,
                isUniqueKeyFallback: false,
              },
            },
          },
        },
      },
      rows: [[1, '2025-01-01']],
    })
    const user = userEvent.setup()

    renderToolbar()

    await user.click(screen.getByTestId('btn-save'))

    expectToast('error', 'Invalid date value')
    expect(ipc.payloads('update_table_row')).toEqual([])
    expect(flat(tabId).view.selection.rowIndex).toBe(0)
    expect(flat(tabId).view.edit.state?.currentValues.created_at).toBe('not-a-date')
  })
})
