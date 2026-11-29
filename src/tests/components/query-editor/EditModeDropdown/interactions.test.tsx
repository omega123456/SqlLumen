import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useQueryStore, querySurfaceRef } from '../../../../stores/query-store'
import { ID_INT_COLUMNS } from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  MOCK_TABLE_INFO,
  renderEditModeDropdown,
  resetEditModeStores,
  setupConnectionStore,
  setupTabState,
} from './test-helpers'

beforeEach(() => {
  resetEditModeStores()
})

describe('EditModeDropdown — interactions', () => {
  const tabId = TEST_TAB_ID
  const connectionId = TEST_CONNECTION_ID

  it('calls setEditMode when table is selected', async () => {
    const user = userEvent.setup()
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: { columns: ID_INT_COLUMNS },
        editTarget: { tables: { 'test_db.users': MOCK_TABLE_INFO } },
      },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)

    const setEditModeSpy = vi.fn()
    useQueryStore.setState({ setEditMode: setEditModeSpy })

    renderEditModeDropdown(tabId, connectionId)
    await user.click(screen.getByTestId('edit-mode-dropdown'))
    await user.click(screen.getByRole('option', { name: 'users' }))

    expect(setEditModeSpy).toHaveBeenCalledWith(querySurfaceRef(tabId, 0), 'test_db.users')
  })

  it('calls setEditMode with null when "Read only" is selected', async () => {
    const user = userEvent.setup()
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: { columns: ID_INT_COLUMNS },
        editTarget: { tables: { 'test_db.users': MOCK_TABLE_INFO }, tableName: 'test_db.users' },
      },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)

    const setEditModeSpy = vi.fn()
    useQueryStore.setState({ setEditMode: setEditModeSpy })

    renderEditModeDropdown(tabId, connectionId)
    await user.click(screen.getByTestId('edit-mode-dropdown'))
    await user.click(screen.getByRole('option', { name: 'Read only' }))

    expect(setEditModeSpy).toHaveBeenCalledWith(querySurfaceRef(tabId, 0), null)
  })

  it('triggers requestNavigationAction when edits are pending', async () => {
    const user = userEvent.setup()
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: { columns: ID_INT_COLUMNS },
        editTarget: { tables: { 'test_db.users': MOCK_TABLE_INFO }, tableName: 'test_db.users' },
        edit: {
          state: {
            rowKey: { id: 1 },
            originalValues: { name: 'Alice' },
            currentValues: { name: 'Bob' },
            modifiedColumns: new Set(['name']),
            isNewRow: false,
          },
        },
      },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)

    const requestNavSpy = vi.fn()
    useQueryStore.setState({ requestNavigationAction: requestNavSpy })

    renderEditModeDropdown(tabId, connectionId)
    await user.click(screen.getByTestId('edit-mode-dropdown'))
    await user.click(screen.getByRole('option', { name: 'Read only' }))

    expect(requestNavSpy).toHaveBeenCalledWith(querySurfaceRef(tabId, 0), expect.any(Function))
  })

  it('does not trigger requestNavigationAction when no modifications exist', async () => {
    const user = userEvent.setup()
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: { columns: ID_INT_COLUMNS },
        editTarget: { tables: { 'test_db.users': MOCK_TABLE_INFO }, tableName: 'test_db.users' },
        edit: {
          state: {
            rowKey: { id: 1 },
            originalValues: { name: 'Alice' },
            currentValues: { name: 'Alice' },
            modifiedColumns: new Set(),
            isNewRow: false,
          },
        },
      },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)

    const setEditModeSpy = vi.fn()
    const requestNavSpy = vi.fn()
    useQueryStore.setState({
      setEditMode: setEditModeSpy,
      requestNavigationAction: requestNavSpy,
    })

    renderEditModeDropdown(tabId, connectionId)
    await user.click(screen.getByTestId('edit-mode-dropdown'))
    await user.click(screen.getByRole('option', { name: 'Read only' }))

    expect(requestNavSpy).not.toHaveBeenCalled()
    expect(setEditModeSpy).toHaveBeenCalledWith(querySurfaceRef(tabId, 0), null)
  })

  it('has aria-label="Edit mode"', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    expect(screen.getByLabelText('Edit mode')).toBeInTheDocument()
  })
})
