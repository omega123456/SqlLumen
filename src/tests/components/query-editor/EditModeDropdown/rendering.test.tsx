import { describe, it, expect, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { QueryTableEditInfo } from '../../../../types/schema'
import { ID_INT_COLUMNS } from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  MOCK_ORDERS_TABLE_INFO,
  MOCK_TABLE_INFO,
  renderEditModeDropdown,
  resetEditModeStores,
  setupConnectionStore,
  setupTabState,
} from './test-helpers'

beforeEach(() => {
  resetEditModeStores()
})

describe('EditModeDropdown — rendering', () => {
  const tabId = TEST_TAB_ID
  const connectionId = TEST_CONNECTION_ID

  it('renders with data-testid="edit-mode-dropdown"', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    expect(screen.getByTestId('edit-mode-dropdown')).toBeInTheDocument()
  })

  it('renders with data-testid="edit-mode-group"', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    expect(screen.getByTestId('edit-mode-group')).toBeInTheDocument()
  })

  it('shows "Read only" as default option', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    expect(screen.getByTestId('edit-mode-dropdown')).toHaveTextContent('Read only')
  })

  it('shows detected table names as options', async () => {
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
    renderEditModeDropdown(tabId, connectionId)
    await user.click(screen.getByTestId('edit-mode-dropdown'))
    const options = screen.getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['Read only', 'users'])
    expect(options[1]).toHaveAccessibleName('users')
  })

  it('shows database prefix when tables come from multiple databases', async () => {
    const user = userEvent.setup()
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: { columns: ID_INT_COLUMNS },
        editTarget: {
          tables: {
            'test_db.users': MOCK_TABLE_INFO,
            'other_db.orders': MOCK_ORDERS_TABLE_INFO,
          },
        },
      },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    await user.click(screen.getByTestId('edit-mode-dropdown'))
    const options = screen.getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      'Read only',
      'test_db.users',
      'other_db.orders',
    ])
    expect(options[1]).toHaveAccessibleName('test_db.users')
    expect(options[2]).toHaveAccessibleName('other_db.orders')
  })

  it('does not show database prefix when all tables from same database', async () => {
    const user = userEvent.setup()
    const sameDbTable: QueryTableEditInfo = { ...MOCK_ORDERS_TABLE_INFO, database: 'test_db' }
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: { columns: ID_INT_COLUMNS },
        editTarget: {
          tables: {
            'test_db.users': MOCK_TABLE_INFO,
            'test_db.orders': sameDbTable,
          },
        },
      },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    await user.click(screen.getByTestId('edit-mode-dropdown'))
    const options = screen.getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['Read only', 'users', 'orders'])
    expect(options[1]).toHaveAccessibleName('users')
    expect(options[2]).toHaveAccessibleName('orders')
  })

  it('is disabled when isAnalyzingQuery is true', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      isAnalyzingQuery: true,
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    expect(screen.getByTestId('edit-mode-dropdown')).toBeDisabled()
  })

  it('reflects current editMode as selected value', () => {
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: { columns: ID_INT_COLUMNS },
        editTarget: { tables: { 'test_db.users': MOCK_TABLE_INFO }, tableName: 'test_db.users' },
      },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    expect(screen.getByTestId('edit-mode-dropdown')).toHaveTextContent('users')
  })
})
