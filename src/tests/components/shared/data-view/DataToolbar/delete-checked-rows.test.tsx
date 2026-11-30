import { describe, it, expect, beforeEach } from 'vitest'
import { act, screen, fireEvent, waitFor } from '@testing-library/react'
import {
  flat,
  type MakeTabStateOverrides,
  mergedTabStateOverrides,
} from '../../../../helpers/query-test-utils'
import { setupTestConnection } from '../../../../helpers/table-data-test-utils'
import {
  CHECKED_DELETE_REMOVE_RESPONSE,
  DELETABLE_CHECKED_INDICES,
  DELETABLE_ROWS,
  EXPECTED_CHECKED_DELETED_PRIMARY_KEYS,
  EXPECTED_SINGLE_DELETED_PRIMARY_KEYS,
  SINGLE_DELETE_REMOVE_RESPONSE,
} from './DataToolbar.fixtures'
import { makeEditTable } from '../../../../helpers/column-meta-fixtures'
import { ipc } from '../../../../ipc-mock'
import {
  setupTabState,
  renderToolbar,
  setUpDataToolbarTest,
  tabId,
  connectionId,
} from './test-helpers'
import {
  REMAINING_ROWS_AFTER_SINGLE_DELETE,
  LONG_RUNNING_VIEW_ROW_COUNT,
  LONG_RUNNING_CHECKED_COUNT,
  EXCEED_DELETE_LIMIT_COUNT,
} from './test-constants'

beforeEach(() => {
  setUpDataToolbarTest()
})

describe('DataToolbar', () => {
  describe('delete checked rows (edit-mode DB delete)', () => {
    const editMetadata = {
      users: makeEditTable({ table: 'users' }),
    }

    function setupDeletableTab(overrides: MakeTabStateOverrides = {}) {
      setupTabState(
        tabId,
        mergedTabStateOverrides(
          {
            status: 'success',
            view: {
              slot: {
                columns: [
                  { name: 'id', dataType: 'INT' },
                  { name: 'name', dataType: 'VARCHAR' },
                ],
                totalRows: DELETABLE_ROWS.length,
                connectionId: connectionId,
              },
              editTarget: {
                tableName: 'users',
                tables: editMetadata,
                boundIndexByName: new Map([
                  ['id', 0],
                  ['name', 1],
                ]),
              },
            },
            rows: DELETABLE_ROWS,
            lastExecutedSql: null,
            checkedRowIndices: DELETABLE_CHECKED_INDICES,
          },
          overrides
        )
      )
    }

    it('disables the delete button when no rows are checked or selected', () => {
      setupDeletableTab({
        checkedRowIndices: [],
        view: { selection: { rowIndex: null } },
      })
      renderToolbar()
      expect(screen.getByTestId('btn-delete-row')).toBeDisabled()
    })

    it('disables the delete button when not in edit mode (no unique key)', () => {
      setupDeletableTab({
        view: { editTarget: { tableName: null } },
      })
      renderToolbar()
      expect(screen.getByTestId('btn-delete-row')).toBeDisabled()
    })

    it('disables the delete button on a read-only connection', () => {
      act(() => setupTestConnection(true))
      setupDeletableTab()
      renderToolbar()
      expect(screen.getByTestId('btn-delete-row')).toBeDisabled()
    })

    it('deletes the selected row when no rows are checked', async () => {
      ipc.override('delete_table_row', () => undefined)
      ipc.override('remove_result_rows', () => SINGLE_DELETE_REMOVE_RESPONSE)
      setupDeletableTab({
        checkedRowIndices: [],
        view: { selection: { rowIndex: 1 } },
      })
      renderToolbar()

      expect(screen.getByTestId('btn-delete-row')).toHaveAccessibleName('Delete row')
      expect(screen.queryByTestId('delete-count-badge')).not.toBeInTheDocument()
      fireEvent.click(screen.getByTestId('btn-delete-row'))
      expect(screen.getByText('Delete this row from users?')).toBeInTheDocument()
      fireEvent.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() =>
        expect(flat(tabId).view.slot.totalRows).toBe(REMAINING_ROWS_AFTER_SINGLE_DELETE)
      )
      const deleteRequests = ipc.payloads<Record<string, unknown>>('delete_table_row')
      expect(deleteRequests.map((request) => request.primaryKeyValues)).toEqual(
        EXPECTED_SINGLE_DELETED_PRIMARY_KEYS
      )
    })

    it('renders a delete button with the checked count when rows are checked in edit mode', () => {
      setupDeletableTab()
      renderToolbar()
      expect(screen.getByTestId('btn-delete-row')).toHaveAccessibleName('Delete 2 rows')
      expect(screen.getByTestId('delete-count-badge')).toHaveTextContent('2')
    })

    it('confirms then deletes the checked rows and tombstones them (no re-run)', async () => {
      ipc.override('delete_table_row', () => undefined)
      ipc.override('remove_result_rows', () => CHECKED_DELETE_REMOVE_RESPONSE)
      setupDeletableTab()
      renderToolbar()

      fireEvent.click(screen.getByTestId('btn-delete-row'))
      expect(ipc.payloads('delete_table_row')).toEqual([])
      expect(screen.getByRole('heading', { name: 'Delete rows' })).toBeInTheDocument()
      expect(screen.getByText('Delete 2 rows from users?')).toBeInTheDocument()
      expect(screen.getByText('This action cannot be undone.')).toBeInTheDocument()
      expect(screen.getByTestId('confirm-confirm-button')).toHaveTextContent('Delete 2 rows')

      fireEvent.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => expect(flat(tabId).view.slot.totalRows).toBe(1))
      const deleteRequests = ipc.payloads<Record<string, unknown>>('delete_table_row')
      expect(deleteRequests.map((request) => request.primaryKeyValues)).toEqual(
        EXPECTED_CHECKED_DELETED_PRIMARY_KEYS
      )
      expect(ipc.payloads('remove_result_rows')[0]).toMatchObject({
        baseIndices: DELETABLE_CHECKED_INDICES,
      })
      expect(ipc.payloads('execute_query')).toEqual([])
      expect(flat(tabId).view.checked.ranges).toEqual([])
    })

    it('uses the single-row copy for one checked row', () => {
      setupDeletableTab({ checkedRowIndices: [1] })
      renderToolbar()
      fireEvent.click(screen.getByTestId('btn-delete-row'))
      expect(screen.getByRole('heading', { name: 'Delete row' })).toBeInTheDocument()
      expect(screen.getByText('Delete this row from users?')).toBeInTheDocument()
      expect(screen.getByTestId('confirm-confirm-button')).toHaveTextContent('Delete row')
    })

    it('adds the long-running warning between 1,001 and 10,000 rows (wireframe 7)', () => {
      setupDeletableTab({
        view: {
          slot: { viewRowCount: LONG_RUNNING_VIEW_ROW_COUNT },
          checked: { ranges: [[0, LONG_RUNNING_CHECKED_COUNT]] },
        },
      })
      renderToolbar()
      expect(screen.getByTestId('btn-delete-row')).toHaveAccessibleName('Delete 4,200 rows')
      expect(screen.getByTestId('delete-count-badge')).toHaveTextContent('99+')
      fireEvent.click(screen.getByTestId('btn-delete-row'))
      expect(screen.getByText('Delete 4,200 rows from users?')).toBeInTheDocument()
      expect(
        screen.getByText(
          "This can't be undone. Deleting more than 1,000 rows can take a while. If a row fails, rows already deleted stay deleted."
        )
      ).toBeInTheDocument()
      expect(screen.getByTestId('confirm-confirm-button')).toHaveTextContent('Delete 4,200 rows')
      expect(screen.getByTestId('confirm-cancel-button')).toBeInTheDocument()
    })

    it('blocks more than 10,000 rows with a single OK and deletes nothing (wireframe 7)', async () => {
      ipc.override('delete_table_row', () => undefined)
      setupDeletableTab({
        view: {
          slot: { viewRowCount: EXCEED_DELETE_LIMIT_COUNT },
          checked: { ranges: [[0, EXCEED_DELETE_LIMIT_COUNT]] },
        },
      })
      renderToolbar()
      const deleteButton = screen.getByTestId('btn-delete-row')
      expect(deleteButton).toBeEnabled()
      fireEvent.click(deleteButton)

      expect(
        screen.getByRole('heading', { name: 'Too many rows to delete at once' })
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          'You have 100,000 rows checked. You can delete up to 10,000 rows at a time. Uncheck some rows, then try again.'
        )
      ).toBeInTheDocument()
      expect(screen.queryByText('This action cannot be undone.')).not.toBeInTheDocument()
      expect(screen.queryByTestId('confirm-cancel-button')).not.toBeInTheDocument()
      const ok = screen.getByTestId('confirm-confirm-button')
      expect(ok).toHaveTextContent('OK')

      fireEvent.click(ok)
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(ipc.payloads('delete_table_row')).toEqual([])
      expect(ipc.payloads('fetch_result_window')).toEqual([])
    })

    it('does not delete when the confirmation is cancelled', async () => {
      ipc.override('delete_table_row', () => undefined)
      setupDeletableTab()
      renderToolbar()

      fireEvent.click(screen.getByTestId('btn-delete-row'))
      fireEvent.click(screen.getByTestId('confirm-cancel-button'))

      expect(ipc.payloads('delete_table_row')).toEqual([])
      expect(flat(tabId).rows).toEqual(DELETABLE_ROWS)
      expect(ipc.payloads('remove_result_rows')).toEqual([])
    })
  })
})
