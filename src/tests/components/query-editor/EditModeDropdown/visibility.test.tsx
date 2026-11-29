import { describe, it, expect, beforeEach } from 'vitest'
import { screen } from '@testing-library/react'
import { ID_INT_COLUMNS } from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  renderEditModeDropdown,
  resetEditModeStores,
  setupConnectionStore,
  setupTabState,
} from './test-helpers'

beforeEach(() => {
  resetEditModeStores()
})

describe('EditModeDropdown — visibility', () => {
  const tabId = TEST_TAB_ID
  const connectionId = TEST_CONNECTION_ID

  it('is hidden when status is idle', () => {
    setupTabState(tabId, { status: 'idle' })
    setupConnectionStore(connectionId)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })

  it('is hidden when status is error', () => {
    setupTabState(tabId, {
      status: 'error',
      errorMessage: 'Some error',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    setupConnectionStore(connectionId)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })

  it('is hidden when no result columns', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: [] } },
    })
    setupConnectionStore(connectionId)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })

  it('is hidden when connection is read-only', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    setupConnectionStore(connectionId, true)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })

  it('is visible when status is success with columns and not read-only', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      lastExecutedSql: 'SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    renderEditModeDropdown(tabId, connectionId)
    expect(screen.getByTestId('edit-mode-dropdown')).toBeInTheDocument()
  })

  it('is hidden for SHOW statements even with columns', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: [{ name: 'Tables_in_db', dataType: 'VARCHAR' }] } },
      lastExecutedSql: 'SHOW TABLES',
    })
    setupConnectionStore(connectionId)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })

  it('is hidden for DESCRIBE statements even with columns', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: [{ name: 'Field', dataType: 'VARCHAR' }] } },
      lastExecutedSql: 'DESCRIBE users',
    })
    setupConnectionStore(connectionId)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })

  it('is hidden for EXPLAIN statements even with columns', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      lastExecutedSql: 'EXPLAIN SELECT * FROM users',
    })
    setupConnectionStore(connectionId)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })

  it('is hidden when lastExecutedSql is null', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      lastExecutedSql: null,
    })
    setupConnectionStore(connectionId)
    const { container } = renderEditModeDropdown(tabId, connectionId)
    expect(container.innerHTML).toBe('')
  })
})
