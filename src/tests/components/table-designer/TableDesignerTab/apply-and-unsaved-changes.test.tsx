import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TableDesignerTab } from '../../../../components/table-designer/TableDesignerTab'
import { useSchemaStore } from '../../../../stores/schema-store'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { requireTabOfType } from '../../../helpers/workspace-test-utils'
import { designerTabInput } from '../../../helpers/workspace-tab-fixtures'
import { ipc } from '../../../ipc-mock'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { APPLY_REGENERATE_DDL_REQUEST } from './TableDesignerTab.expected'
import { makeTab, setUpTableDesignerTabTest } from './test-helpers'

beforeEach(() => {
  setUpTableDesignerTabTest()
})

describe('TableDesignerTab', () => {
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
