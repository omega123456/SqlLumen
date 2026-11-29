import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { TableDesignerTab } from '../../../../components/table-designer/TableDesignerTab'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { makeColumn, makeTab, setUpTableDesignerTabTest } from './test-helpers'

beforeEach(() => {
  setUpTableDesignerTabTest()
})

describe('TableDesignerTab', () => {
  it('renders loading state while schema loads', () => {
    useTableDesignerStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          connectionId: TEST_CONNECTION_ID,
          databaseName: 'app_db',
          objectName: 'users',
          mode: 'alter',
          originalSchema: null,
          currentSchema: {
            tableName: '',
            columns: [],
            indexes: [],
            foreignKeys: [],
            properties: {
              engine: 'InnoDB',
              charset: 'utf8mb4',
              collation: 'utf8mb4_unicode_ci',
              autoIncrement: null,
              rowFormat: 'DEFAULT',
              comment: '',
            },
          },
          isDirty: false,
          isLoading: true,
          loadError: null,
          ddl: '',
          ddlWarnings: [],
          isDdlLoading: false,
          ddlError: null,
          validationErrors: {},
          pendingNavigationAction: null,
          selectedSubTab: 'columns',
        },
      },
    })

    render(<TableDesignerTab tab={makeTab()} />)
    expect(screen.getByTestId('table-designer-loading')).toBeInTheDocument()
  })

  it('renders alter mode header with table name as read-only label', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          currentSchema: {
            ...state.tabs[TEST_TAB_ID].currentSchema,
            tableName: 'users',
          },
        },
      },
    }))

    render(<TableDesignerTab tab={makeTab()} />)
    expect(screen.getByRole('heading', { name: 'Alter table users' })).toBeInTheDocument()
    expect(screen.queryByTestId('table-designer-name-input')).not.toBeInTheDocument()
  })

  it('renders create mode header with table name text input', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'create',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: '__new_table__',
    })
    render(<TableDesignerTab tab={makeTab({ mode: 'create', objectName: '__new_table__' })} />)

    expect(screen.getByText('Create table')).toBeInTheDocument()
    expect(screen.getByTestId('table-designer-name-input')).toBeInTheDocument()
  })

  it('renders a plain page header with the database and column count caption', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          isLoading: false,
          currentSchema: {
            ...state.tabs[TEST_TAB_ID].currentSchema,
            tableName: 'users',
            columns: [makeColumn('id'), makeColumn('email')],
          },
        },
      },
    }))
    render(<TableDesignerTab tab={makeTab()} />)

    expect(screen.getByTestId('table-designer-caption')).toHaveTextContent('app_db · 2 columns')
    expect(screen.getByTestId('table-designer-apply')).toHaveTextContent('Apply changes')
  })

  it('typing in create mode table name input calls store.updateTableName', async () => {
    const user = userEvent.setup()
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'create',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: '__new_table__',
    })
    render(<TableDesignerTab tab={makeTab({ mode: 'create', objectName: '__new_table__' })} />)

    const input = screen.getByTestId('table-designer-name-input')
    await user.type(input, 'audit_log')

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.currentSchema.tableName).toBe(
      'audit_log'
    )
  })

  it('Apply Changes button disabled when isDirty is false', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    render(<TableDesignerTab tab={makeTab()} />)
    expect(screen.getByTestId('table-designer-apply')).toBeDisabled()
  })

  it('Apply Changes button disabled when validationErrors is non-empty', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          isDirty: true,
          validationErrors: { tableName: 'Required' },
        },
      },
    }))

    render(<TableDesignerTab tab={makeTab()} />)
    expect(screen.getByTestId('table-designer-apply')).toBeDisabled()
  })

  it('Apply Changes button disabled when isDdlLoading is true', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          isDirty: true,
          isDdlLoading: true,
        },
      },
    }))

    render(<TableDesignerTab tab={makeTab()} />)
    expect(screen.getByTestId('table-designer-apply')).toBeDisabled()
  })

  it('Apply Changes button disabled when in create mode and tableName is empty', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'create',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: '__new_table__',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          isDirty: true,
        },
      },
    }))

    render(<TableDesignerTab tab={makeTab({ mode: 'create', objectName: '__new_table__' })} />)
    expect(screen.getByTestId('table-designer-apply')).toBeDisabled()
  })

  it('Discard button calls store.discardChanges', async () => {
    const user = userEvent.setup()
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'create',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: '__new_table__',
    })
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'audit_log')
    render(<TableDesignerTab tab={makeTab({ mode: 'create', objectName: '__new_table__' })} />)

    await user.click(screen.getByTestId('table-designer-discard'))

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.currentSchema.tableName).toBe('')
  })

  it('remount does not re-initialise store when state already exists', () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'create',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: '__new_table__',
    })
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'draft_users')

    const { rerender } = render(
      <TableDesignerTab tab={makeTab({ mode: 'create', objectName: '__new_table__' })} />
    )
    rerender(<TableDesignerTab tab={makeTab({ mode: 'create', objectName: '__new_table__' })} />)

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.currentSchema.tableName).toBe(
      'draft_users'
    )
  })
})
