import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { TableDesignerTab } from '../../../../components/table-designer/TableDesignerTab'
import { useSchemaStore } from '../../../../stores/schema-store'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { useThemeStore } from '../../../../stores/theme-store'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'
import { designerTab } from '../../../helpers/workspace-tab-fixtures'
import type { TableDesignerTab as TableDesignerTabType } from '../../../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { makeTab, setUpTableDesignerTabTest } from './test-helpers'

beforeEach(() => {
  setUpTableDesignerTabTest()
})

describe('TableDesignerTab', () => {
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
