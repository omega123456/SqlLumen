import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EditModeDropdown } from '../../../components/query-editor/EditModeDropdown'
import { useQueryStore, querySurfaceRef } from '../../../stores/query-store'
import { useConnectionStore } from '../../../stores/connection-store'
import type { QueryTableEditInfo } from '../../../types/schema'
import { makeEditTable, makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import {
  ID_INT_COLUMNS,
  makeTabState,
  type MakeTabStateOverrides,
} from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const MOCK_TABLE_INFO: QueryTableEditInfo = makeEditTable({
  database: 'test_db',
  table: 'users',
  columns: [
    makeTableColumnMeta({
      name: 'id',
      dataType: 'INT',
      isNullable: false,
      isPrimaryKey: true,
      isAutoIncrement: true,
    }),
    makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
  ],
})

const MOCK_ORDERS_TABLE_INFO: QueryTableEditInfo = makeEditTable({
  database: 'other_db',
  table: 'orders',
  columns: [
    makeTableColumnMeta({
      name: 'id',
      dataType: 'INT',
      isNullable: false,
      isPrimaryKey: true,
      isAutoIncrement: true,
    }),
  ],
})

function setupTabState(tabId: string, overrides: MakeTabStateOverrides = {}) {
  useQueryStore.setState({
    tabs: {
      [tabId]: makeTabState(overrides),
    },
  })
}

function setupConnectionStore(connectionId: string, readOnly = false) {
  useConnectionStore.setState({
    activeConnections: {
      [connectionId]: makeActiveConnection({
        id: connectionId,
        profile: makeSavedConnection({
          id: 'profile-1',
          name: 'Test connection',
          username: 'test',
          defaultDatabase: 'test_db',
          readOnly: readOnly,
        }),
      }),
    },
  })
}

beforeEach(() => {
  useQueryStore.setState({ tabs: {} })
  resetConnectionStore()
})

describe('EditModeDropdown', () => {
  const tabId = TEST_TAB_ID
  const connectionId = TEST_CONNECTION_ID

  describe('visibility', () => {
    it('is hidden when status is idle', () => {
      setupTabState(tabId, { status: 'idle' })
      setupConnectionStore(connectionId)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })

    it('is hidden when status is error', () => {
      setupTabState(tabId, {
        status: 'error',
        errorMessage: 'Some error',
        view: { slot: { columns: ID_INT_COLUMNS } },
      })
      setupConnectionStore(connectionId)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })

    it('is hidden when no result columns', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: [] } },
      })
      setupConnectionStore(connectionId)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })

    it('is hidden when connection is read-only', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: ID_INT_COLUMNS } },
      })
      setupConnectionStore(connectionId, true)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })

    it('is visible when status is success with columns and not read-only', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: ID_INT_COLUMNS } },
        lastExecutedSql: 'SELECT * FROM users',
      })
      setupConnectionStore(connectionId)
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(screen.getByTestId('edit-mode-dropdown')).toBeInTheDocument()
    })

    it('is hidden for SHOW statements even with columns', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: [{ name: 'Tables_in_db', dataType: 'VARCHAR' }] } },
        lastExecutedSql: 'SHOW TABLES',
      })
      setupConnectionStore(connectionId)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })

    it('is hidden for DESCRIBE statements even with columns', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: [{ name: 'Field', dataType: 'VARCHAR' }] } },
        lastExecutedSql: 'DESCRIBE users',
      })
      setupConnectionStore(connectionId)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })

    it('is hidden for EXPLAIN statements even with columns', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: ID_INT_COLUMNS } },
        lastExecutedSql: 'EXPLAIN SELECT * FROM users',
      })
      setupConnectionStore(connectionId)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })

    it('is hidden when lastExecutedSql is null', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: ID_INT_COLUMNS } },
        lastExecutedSql: null,
      })
      setupConnectionStore(connectionId)
      const { container } = render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(container.innerHTML).toBe('')
    })
  })

  describe('rendering', () => {
    it('renders with data-testid="edit-mode-dropdown"', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: ID_INT_COLUMNS } },
        lastExecutedSql: 'SELECT * FROM users',
      })
      setupConnectionStore(connectionId)
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(screen.getByTestId('edit-mode-dropdown')).toBeInTheDocument()
    })

    it('renders with data-testid="edit-mode-group"', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: ID_INT_COLUMNS } },
        lastExecutedSql: 'SELECT * FROM users',
      })
      setupConnectionStore(connectionId)
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(screen.getByTestId('edit-mode-group')).toBeInTheDocument()
    })

    it('shows "Read only" as default option', () => {
      setupTabState(tabId, {
        status: 'success',
        view: { slot: { columns: ID_INT_COLUMNS } },
        lastExecutedSql: 'SELECT * FROM users',
      })
      setupConnectionStore(connectionId)
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(screen.getByTestId('edit-mode-dropdown')).toHaveTextContent('users')
    })
  })

  describe('interactions', () => {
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

      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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

      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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

      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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

      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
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
      render(
        <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
      )
      expect(screen.getByLabelText('Edit mode')).toBeInTheDocument()
    })
  })
})
