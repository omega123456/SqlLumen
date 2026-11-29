import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TableDesignerTab } from '../../../components/table-designer/TableDesignerTab'
import { useSchemaStore } from '../../../stores/schema-store'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { useThemeStore } from '../../../stores/theme-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { requireTabOfType, resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { designerTab, designerTabInput } from '../../helpers/workspace-tab-fixtures'
import { ipc } from '../../ipc-mock'
import type {
  TableDesignerColumnDef,
  TableDesignerTab as TableDesignerTabType,
} from '../../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { APPLY_REGENERATE_DDL_REQUEST } from './TableDesignerTab.expected'

function makeColumn(name: string): TableDesignerColumnDef {
  return {
    name: name,
    type: 'INT',
    length: '',
    nullable: false,
    isPrimaryKey: false,
    isAutoIncrement: false,
    defaultValue: { tag: 'NO_DEFAULT' },
    comment: '',
    originalName: name,
  }
}

function makeTab(overrides: Partial<TableDesignerTabType> = {}): TableDesignerTabType {
  return designerTab(TEST_TAB_ID, { databaseName: 'app_db', ...overrides })
}

beforeEach(() => {
  useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
  useTableDesignerStore.setState({ tabs: {} })
  resetWorkspaceStore()
  useSchemaStore.setState({ connectionStates: {} })
  useThemeStore.setState({ theme: 'dark', resolvedTheme: 'dark' })
  ipc.override('load_table_for_designer', () => ({
    tableName: 'users',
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
  }))
  ipc.override('generate_table_ddl', () => ({ ddl: 'ALTER TABLE `users` ...', warnings: [] }))
  ipc.override('apply_table_ddl', () => undefined)
  ipc.override('list_schema_objects', () => ['roles', 'teams'])
  ipc.override('list_columns', () => [])
  ipc.override('list_charsets', () => [
    {
      charset: 'utf8mb4',
      description: 'UTF-8 Unicode',
      defaultCollation: 'utf8mb4_unicode_ci',
      maxLength: 4,
    },
  ])
  ipc.override('list_collations', () => [
    { name: 'utf8mb4_unicode_ci', charset: 'utf8mb4', isDefault: true },
  ])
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

  it('sub-tab bar renders 5 tabs', async () => {
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    render(<TableDesignerTab tab={makeTab()} />)

    await waitFor(() => {
      expect(screen.getByTestId('table-designer-subtabs')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Columns' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Indexes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Foreign keys' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Table properties' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'DDL preview' })).toBeInTheDocument()
  })

  it('renders error state when loadError is set', () => {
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
          loadError: 'Load failed',
        },
      },
    }))

    render(<TableDesignerTab tab={makeTab()} />)
    expect(screen.getByTestId('table-designer-error')).toHaveTextContent('Load failed')
  })

  it('shows unsaved changes through the enabled Discard and Apply buttons in both themes', () => {
    useThemeStore.setState({ theme: 'light', resolvedTheme: 'light' })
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
          currentSchema: {
            ...state.tabs[TEST_TAB_ID].currentSchema,
            tableName: 'users',
          },
        },
      },
    }))

    render(<TableDesignerTab tab={makeTab()} />)
    expect(screen.getByTestId('table-designer-discard')).toBeEnabled()
    expect(screen.getByTestId('table-designer-apply')).toHaveTextContent(/^Apply changes$/)
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
  })

  it('clicking the indexes sub-tab shows IndexEditor content', async () => {
    const user = userEvent.setup()
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    render(<TableDesignerTab tab={makeTab()} />)

    await user.click(screen.getByRole('button', { name: 'Indexes' }))

    expect(screen.getByTestId('index-editor')).toBeInTheDocument()
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.selectedSubTab).toBe('indexes')
  })

  it('clicking the foreign keys sub-tab shows ForeignKeyEditor content', async () => {
    const user = userEvent.setup()
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    render(<TableDesignerTab tab={makeTab()} />)

    await user.click(screen.getByRole('button', { name: 'Foreign keys' }))

    expect(screen.getByTestId('foreign-key-editor')).toBeInTheDocument()
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.selectedSubTab).toBe('fks')
  })

  it('clicking the table properties sub-tab shows TablePropertiesEditor content', async () => {
    const user = userEvent.setup()
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    render(<TableDesignerTab tab={makeTab()} />)

    await user.click(screen.getByRole('button', { name: 'Table properties' }))

    expect(screen.getByTestId('table-properties-editor')).toBeInTheDocument()
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.selectedSubTab).toBe('properties')
  })

  it('clicking the DDL Preview sub-tab shows DdlPreviewTab content', async () => {
    const user = userEvent.setup()
    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: 'users',
    })
    render(<TableDesignerTab tab={makeTab()} />)

    await user.click(screen.getByRole('button', { name: 'DDL preview' }))

    expect(screen.getByTestId('table-designer-ddl-preview')).toBeInTheDocument()
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.selectedSubTab).toBe('ddl')
  })

  it('clicking Apply Changes opens dialog after regenerate completes', async () => {
    const user = userEvent.setup()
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
          ddl: 'ALTER TABLE `users` ...',
        },
      },
    }))

    render(<TableDesignerTab tab={makeTab()} />)
    await user.click(screen.getByTestId('table-designer-apply'))

    await waitFor(() => {
      expect(screen.getByTestId('apply-schema-dialog')).toBeInTheDocument()
    })
    expect(ipc.calls('generate_table_ddl')).toEqual([APPLY_REGENERATE_DDL_REQUEST])
  })

  it('successful create apply updates workspace tab context and refreshes schema tree', async () => {
    const user = userEvent.setup()
    const refreshCategory = vi.fn().mockResolvedValue(undefined)
    useSchemaStore.setState({
      connectionStates: {},
      refreshCategory: refreshCategory,
    })

    useWorkspaceStore.getState().openTab(
      designerTabInput({
        label: '__new_table__',
        mode: 'create',
        databaseName: 'app_db',
        objectName: '__new_table__',
      })
    )

    const workspaceTab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'table-designer'
    )
    useTableDesignerStore.getState().initTab(workspaceTab.id, {
      mode: 'create',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'app_db',
      objectName: '__new_table__',
    })
    useTableDesignerStore.getState().updateTableName(workspaceTab.id, 'audit_log')
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [workspaceTab.id]: {
          ...state.tabs[workspaceTab.id],
          isDirty: true,
          ddl: 'CREATE TABLE `audit_log` (...)',
        },
      },
    }))

    render(
      <TableDesignerTab tab={{ ...workspaceTab, mode: 'create', objectName: '__new_table__' }} />
    )

    await user.click(screen.getByTestId('table-designer-apply'))
    await screen.findByTestId('apply-schema-dialog')
    await user.click(screen.getByTestId('apply-schema-confirm'))

    await waitFor(() => {
      const updatedTab = requireTabOfType(
        useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
        'table-designer'
      )
      expect(updatedTab.mode).toBe('alter')
      expect(updatedTab.objectName).toBe('audit_log')
      expect(updatedTab.label).toBe('audit_log')
    })
    expect(refreshCategory).toHaveBeenCalledWith(TEST_CONNECTION_ID, 'app_db', 'table')
  })

  it('unsaved schema changes dialog supports discard and cancel flows', async () => {
    const user = userEvent.setup()
    const action = vi.fn()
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
          pendingNavigationAction: action,
        },
      },
    }))

    const { rerender } = render(<TableDesignerTab tab={makeTab()} />)

    expect(screen.getByText('Unsaved schema changes')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn-cancel-changes'))
    await waitFor(() => {
      expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.pendingNavigationAction).toBeNull()
    })

    await act(async () => {
      useTableDesignerStore.setState((state) => ({
        tabs: {
          ...state.tabs,
          [TEST_TAB_ID]: {
            ...state.tabs[TEST_TAB_ID],
            isDirty: true,
            pendingNavigationAction: action,
          },
        },
      }))
      rerender(<TableDesignerTab tab={makeTab()} />)
    })

    await user.click(screen.getByTestId('btn-discard-changes'))
    expect(action).toHaveBeenCalledExactlyOnceWith()
  })
})

describe('create flow', () => {
  function makeCreateTab(): TableDesignerTabType {
    return designerTab('tab-create', {
      label: '__new_table__',
      mode: 'create',
      databaseName: 'app_db',
      objectName: '__new_table__',
    })
  }

  describe('TableDesignerTab create flow', () => {
    beforeEach(() => {
      useTableDesignerStore.getState().cleanupTab('tab-create')
      useTableDesignerStore.setState({ tabs: {} })
      resetWorkspaceStore()
      useSchemaStore.setState({ connectionStates: {} })
      useThemeStore.setState({ theme: 'dark', resolvedTheme: 'dark' })
    })

    it('renders the column editor when opening a new table designer tab', async () => {
      render(<TableDesignerTab tab={makeCreateTab()} />)

      await waitFor(() => {
        expect(useTableDesignerStore.getState().tabs['tab-create']).toBeDefined()
        expect(screen.getByTestId('column-editor')).toBeInTheDocument()
      })

      expect(screen.getByTestId('column-editor-ghost-add')).toBeInTheDocument()
    })
  })
})
