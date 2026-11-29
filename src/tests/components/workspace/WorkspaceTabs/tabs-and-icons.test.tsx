import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { dispatchAuxClick } from '../../../helpers/dispatch-aux-click'
import userEvent from '@testing-library/user-event'
import { WorkspaceTabs } from '../../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import {
  designerTabInput,
  objectEditorTabInput,
  openTableDataTab,
  schemaInfoTabInput,
} from '../../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { setUpWorkspaceTabsTest, chooseGroup } from './test-helpers'

beforeEach(() => {
  setUpWorkspaceTabsTest()
})

describe('WorkspaceTabs', () => {
  it('renders tab bar with "+" button even when no tabs exist', () => {
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('workspace-tabs')).toBeInTheDocument()
    expect(screen.getByTestId('new-query-tab-button')).toBeInTheDocument()
  })

  it('renders tabs for the active connection', () => {
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    useWorkspaceStore
      .getState()
      .openTab(schemaInfoTabInput({ label: 'orders', databaseName: 'mydb', objectName: 'orders' }))

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId('workspace-tabs')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-group-rail-item-schema')).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.queryByText('users')).not.toBeInTheDocument()
    expect(screen.getByText('orders')).toBeInTheDocument()
  })

  it('lists every group with its tab count in the rail', () => {
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query B')
    useWorkspaceStore
      .getState()
      .openTab(schemaInfoTabInput({ label: 'orders', databaseName: 'mydb', objectName: 'orders' }))

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const rail = screen.getByTestId('workspace-group-rail')
    expect(rail).toHaveAccessibleName('Tab groups')
    expect(rail).toHaveAttribute('aria-orientation', 'vertical')

    const queries = screen.getByTestId('workspace-group-rail-item-queries')
    const schema = screen.getByTestId('workspace-group-rail-item-schema')
    expect(queries).toHaveAccessibleName('Queries, 2 tabs')
    expect(queries).toHaveTextContent('2')
    expect(schema).toHaveAccessibleName('Schema, 1 tab')
    expect(schema).toHaveTextContent('1')
    expect(schema).toHaveAttribute('aria-selected', 'true')
    expect(queries).toHaveAttribute('aria-selected', 'false')
    expect(within(rail).getAllByRole('tab')).toEqual([queries, schema])
    expect(screen.queryByTestId('workspace-group-rail-item-tables')).not.toBeInTheDocument()
  })

  it('clicking a tab activates it', async () => {
    const user = userEvent.setup()

    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    openTableDataTab({ label: 'orders', databaseName: 'mydb', objectName: 'orders' })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    // orders is active (last opened)
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(tabs[1].id)

    // Click users tab
    await user.click(screen.getByText('users'))

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(tabs[0].id)
  })

  it('clicking close button (×) closes the tab', async () => {
    const user = userEvent.setup()

    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const closeBtn = screen.getByLabelText('Close users')
    await user.click(closeBtn)

    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
  })

  it('middle-click (aux click) on a tab closes it', async () => {
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await act(async () => {
      dispatchAuxClick(screen.getByTestId(`workspace-tab-${tabId}`))
    })

    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
  })

  it('middle-click on History tab does not close it', async () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, true)
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const historyTab = tabs.find((tab) => tab.type === 'history')
    expect(historyTab).toBeDefined()

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await act(async () => {
      dispatchAuxClick(screen.getByTestId('workspace-pinned-tab-history'))
    })

    expect(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.type)
    ).toEqual(['history', 'table-data'])
  })

  it('middle-click on Process List tab does not close it', async () => {
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const processListTab = tabs.find((tab) => tab.type === 'processlist')
    expect(processListTab).toBeDefined()

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await act(async () => {
      dispatchAuxClick(screen.getByTestId('workspace-pinned-tab-processlist'))
    })

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].some((tab) => tab.type === 'processlist')
    ).toBe(true)
  })

  it('shows icons for History and Process List tabs', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId('workspace-tab-icon-history')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-tab-icon-processlist')).toBeInTheDocument()
  })

  it('shows distinct icons for other tab types', async () => {
    const user = userEvent.setup()
    useWorkspaceStore
      .getState()
      .openTab(schemaInfoTabInput({ label: 'orders', databaseName: 'mydb', objectName: 'orders' }))
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(
      designerTabInput({
        label: 'users (design)',
        databaseName: 'mydb',
      })
    )
    useWorkspaceStore.getState().openTab(
      objectEditorTabInput({
        label: 'Stored Procedure: my_proc',
        databaseName: 'mydb',
        objectName: 'my_proc',
        objectType: 'procedure',
      })
    )

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId('workspace-stack-icon-objects')).toBeInTheDocument()

    await chooseGroup(user, 'schema')
    expect(screen.getByTestId('workspace-tab-icon-schema-info')).toBeInTheDocument()

    await chooseGroup(user, 'tables')
    expect(screen.getByTestId('workspace-stack-icon-tables')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-tab-icon-table-data')).toBeInTheDocument()

    await chooseGroup(user, 'queries')
    expect(screen.getByTestId('workspace-stack-icon-queries')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-tab-icon-query-editor')).toBeInTheDocument()

    await chooseGroup(user, 'designers')
    expect(screen.getByTestId('workspace-stack-icon-designers')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-tab-icon-table-designer')).toBeInTheDocument()

    await chooseGroup(user, 'objects')
    expect(screen.getByTestId('workspace-stack-icon-objects')).toBeInTheDocument()
    expect(screen.getByTestId('workspace-tab-icon-object-editor-procedure')).toBeInTheDocument()
  })

  it('shows correct tab labels', () => {
    openTableDataTab({ label: 'mydb.users', databaseName: 'mydb', objectName: 'users' })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByText('mydb.users')).toBeInTheDocument()
  })

  it('"+" button renders even with no tabs for a different connection', () => {
    openTableDataTab({
      label: 'users',
      connectionId: 'conn-2',
      databaseName: 'mydb',
      objectName: 'users',
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    // No tab labels from conn-2 visible
    expect(screen.queryByText('users')).not.toBeInTheDocument()
    // But "+" button is present
    expect(screen.getByTestId('new-query-tab-button')).toBeInTheDocument()
  })

  it('clicking "+" creates a new query tab', async () => {
    const user = userEvent.setup()

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toBeUndefined()

    await user.click(screen.getByTestId('new-query-tab-button'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs).toEqual([expect.objectContaining({ type: 'query-editor', label: 'Query 1' })])
  })

  it('clicking "+" multiple times creates numbered query tabs', async () => {
    const user = userEvent.setup()

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('new-query-tab-button'))
    await user.click(screen.getByTestId('new-query-tab-button'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs.map((tab) => tab.label)).toEqual(['Query 1', 'Query 2'])
  })
})
