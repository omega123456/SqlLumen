import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { dispatchAuxClick } from '../../helpers/dispatch-aux-click'
import userEvent from '@testing-library/user-event'
import { WorkspaceTabs } from '../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { requireActiveTabId, resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { requireDefined } from '../../helpers/assertion-utils'
import { useSettingsStore } from '../../../stores/settings-store'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { makeNodeId, useSchemaStore } from '../../../stores/schema-store'
import { DEFAULT_SHORTCUTS, useShortcutStore } from '../../../stores/shortcut-store'
import type { TreeNode as TreeNodeType } from '../../../types/schema'
import { domRect, queryElement, requireElement } from '../../helpers/dom-test-utils'
import { connectionStateWith } from '../../helpers/schema-tree-fixtures'
import {
  CONNECTION_ID,
  designerTabInput,
  objectEditorTabInput,
  openTableDataTab,
  queryTab,
  schemaInfoTabInput,
  tableTab,
} from '../../helpers/workspace-tab-fixtures'

beforeEach(() => {
  resetWorkspaceStore()
  useSettingsStore.setState((state) => ({
    settings: {
      ...state.settings,
      'results.tableTabsInBottomPanel': 'false',
    },
  }))
  useTableDesignerStore.setState({ tabs: {} })
  useObjectEditorStore.setState({ tabs: {} })
})

async function chooseGroup(user: ReturnType<typeof userEvent.setup>, stackKey: string) {
  await user.click(screen.getByTestId(`workspace-group-rail-item-${stackKey}`))
}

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

  it('hides the tab strip while a pinned tab in the rail is selected', async () => {
    const user = userEvent.setup()
    act(() => {
      openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const historyTab = screen.getByTestId('workspace-pinned-tab-history')
    expect(historyTab).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByTestId('workspace-group-rail')).toContainElement(historyTab)

    await user.click(historyTab)

    expect(historyTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('workspace-group-rail-item-tables')).toHaveAttribute(
      'aria-selected',
      'false'
    )
    expect(screen.getByTestId('workspace-tabs')).not.toBeVisible()

    await user.click(screen.getByTestId('workspace-group-rail-item-tables'))

    expect(screen.getByTestId('workspace-tabs')).toBeVisible()
    expect(screen.getByText('users')).toBeVisible()
  })

  it('renders only the pinned tabs in the rail when no group is open', () => {
    act(() => {
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const rail = screen.getByTestId('workspace-group-rail')
    expect(within(rail).getAllByRole('tab')).toEqual([
      screen.getByTestId('workspace-pinned-tab-history'),
    ])
    expect(screen.getByTestId('workspace-group-rail-marker')).not.toBeVisible()
    expect(screen.getByTestId('new-query-tab-button')).toBeInTheDocument()
  })

  it('moves focus from the group rail into the shown tabs with ArrowRight and back with ArrowUp', async () => {
    const user = userEvent.setup()
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const railItem = screen.getByTestId('workspace-group-rail-item-queries')
    const memberTab = screen
      .getByTestId(`workspace-tab-${queryTabId}`)
      .querySelector('[role="button"]')

    if (!memberTab) {
      throw new Error('Expected workspace member tab label button to exist')
    }

    act(() => railItem.focus())
    await user.keyboard('{ArrowLeft}')
    expect(railItem).toHaveFocus()

    await user.keyboard('{ArrowRight}')
    await waitFor(() => {
      expect(memberTab).toHaveFocus()
    })

    await user.keyboard('{ArrowUp}')
    expect(railItem).toHaveFocus()
  })

  it('ArrowRight on the rail activates the shown group while a pinned tab is selected', async () => {
    const user = userEvent.setup()
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('workspace-pinned-tab-history'))

    act(() => screen.getByTestId('workspace-group-rail-item-queries').focus())
    await user.keyboard('{ArrowRight}')

    await waitFor(() => {
      const memberTab = screen
        .getByTestId(`workspace-tab-${queryTabId}`)
        .querySelector('[role="button"]')
      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
        queryTabId
      )
      expect(memberTab).toHaveFocus()
    })
  })

  it('shows dirty indicator on table-designer tabs', () => {
    useWorkspaceStore.getState().openTab(designerTabInput({ databaseName: 'mydb' }))

    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useTableDesignerStore.getState().initTab(tabId, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'mydb',
      objectName: 'users',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [tabId]: {
          ...state.tabs[tabId],
          isDirty: true,
        },
      },
    }))

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId(`workspace-tab-${tabId}`)).toHaveTextContent('users ●')
  })

  it('shows dirty indicator on object-editor tabs when content changes', () => {
    useWorkspaceStore.getState().openTab(
      objectEditorTabInput({
        label: 'Stored Procedure: my_proc',
        databaseName: 'mydb',
        objectName: 'my_proc',
        objectType: 'procedure',
      })
    )

    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useObjectEditorStore.setState({
      tabs: {
        [tabId]: {
          connectionId: TEST_CONNECTION_ID,
          database: 'mydb',
          objectName: 'my_proc',
          objectType: 'procedure',
          mode: 'alter',
          content: 'SELECT 2',
          originalContent: 'SELECT 1',
          isLoading: false,
          isSaving: false,
          error: null,
          pendingNavigationAction: null,
          savedObjectName: null,
        },
      },
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId(`workspace-tab-${tabId}`)).toHaveTextContent(
      'Stored Procedure: my_proc ●'
    )
  })

  it('does not show dirty indicator for object-editor tabs without editor state', () => {
    useWorkspaceStore.getState().openTab(
      objectEditorTabInput({
        label: 'Stored Procedure: my_proc',
        databaseName: 'mydb',
        objectName: 'my_proc',
        objectType: 'procedure',
      })
    )

    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId(`workspace-tab-${tabId}`)).not.toHaveTextContent('●')
  })

  it('does not show dirty indicator when object-editor content is unchanged', () => {
    useWorkspaceStore.getState().openTab(
      objectEditorTabInput({
        label: 'Stored Procedure: my_proc',
        databaseName: 'mydb',
        objectName: 'my_proc',
        objectType: 'procedure',
      })
    )

    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useObjectEditorStore.setState({
      tabs: {
        [tabId]: {
          connectionId: TEST_CONNECTION_ID,
          database: 'mydb',
          objectName: 'my_proc',
          objectType: 'procedure',
          mode: 'alter',
          content: 'SELECT 1',
          originalContent: 'SELECT 1',
          isLoading: false,
          isSaving: false,
          error: null,
          pendingNavigationAction: null,
          savedObjectName: null,
        },
      },
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId(`workspace-tab-${tabId}`)).not.toHaveTextContent('●')
  })

  it('right-click (auxclick button 2) on a tab does NOT close it', async () => {
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await act(async () => {
      const tabEl = screen.getByTestId(`workspace-tab-${tabId}`)
      tabEl.dispatchEvent(
        new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 2 })
      )
    })

    expect(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)
    ).toEqual([tabId])
  })

  it('scrolls newly active tab into view when active tab changes', async () => {
    const scrollIntoViewMock = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoViewMock

    // Open two tabs
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    openTableDataTab({ label: 'orders', databaseName: 'mydb', objectName: 'orders' })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    // Reset mock after initial render
    scrollIntoViewMock.mockClear()

    // Click the first tab to switch to it
    const user = userEvent.setup()
    await user.click(screen.getByText('users'))

    // The active tab element should have been scrolled into view
    expect(scrollIntoViewMock).toHaveBeenCalled()
  })

  it('suppresses the active-tab scroll-into-view lookup while the connection is inactive', () => {
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    openTableDataTab({ label: 'orders', databaseName: 'mydb', objectName: 'orders' })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} connectionActive={false} />)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    // The WorkspaceTabs scroll effect resolves its target via
    // document.querySelector('[data-testid="workspace-tab-<id>"]'). While the
    // connection is hidden and inert, that lookup must be skipped entirely.
    const querySpy = vi.spyOn(document, 'querySelector')

    act(() => {
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, tabs[0].id)
    })

    const lookedUpActiveTab = querySpy.mock.calls.some(
      ([selector]) => selector === `[data-testid="workspace-tab-${tabs[0].id}"]`
    )
    expect(lookedUpActiveTab).toBe(false)

    querySpy.mockRestore()
  })

  it('runs the active-tab scroll-into-view lookup while the connection is active', () => {
    const scrollIntoViewMock = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoViewMock

    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    openTableDataTab({ label: 'orders', databaseName: 'mydb', objectName: 'orders' })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} connectionActive={true} />)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    scrollIntoViewMock.mockClear()

    act(() => {
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, tabs[0].id)
    })

    expect(scrollIntoViewMock).toHaveBeenCalled()
  })

  it('prevents browser autoscroll by calling preventDefault on middle-button mousedown', () => {
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const tabEl = screen.getByTestId(`workspace-tab-${tabs[0].id}`)

    const mousedownEvent = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 1,
    })

    const preventDefaultSpy = vi.spyOn(mousedownEvent, 'preventDefault')
    tabEl.dispatchEvent(mousedownEvent)

    expect(preventDefaultSpy).toHaveBeenCalled()
  })

  it('renders the "+" button after the scrollable tab area and the pinned tabs in the rail', () => {
    act(() => {
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
      useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    const members = screen.getByTestId('workspace-tab-members')
    const memberTab = within(members).getByText('Query A')
    const scrollArea = requireDefined(
      Array.from(members.children).find((child) => child.contains(memberTab)),
      'scrollArea'
    )
    const newTabButton = screen.getByTestId('new-query-tab-button')

    expect(members.contains(newTabButton)).toBe(true)
    expect(scrollArea.contains(newTabButton)).toBe(false)
    expect(
      scrollArea.compareDocumentPosition(newTabButton) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()

    const rail = screen.getByTestId('workspace-group-rail')
    expect(rail).toContainElement(screen.getByTestId('workspace-pinned-tab-history'))
    expect(rail).toContainElement(screen.getByTestId('workspace-pinned-tab-processlist'))
    expect(members.contains(screen.getByTestId('workspace-pinned-tab-history'))).toBe(false)
  })

  it('renders the group rail outside the tab strip, before it', () => {
    act(() => {
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    const strip = screen.getByTestId('workspace-tabs')
    const rail = screen.getByTestId('workspace-group-rail')

    expect(strip.contains(rail)).toBe(false)
    expect(strip.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it('lays the body out beside the rail and under the strip', () => {
    act(() => {
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    })

    render(
      <WorkspaceTabs connectionId={TEST_CONNECTION_ID}>
        <div data-testid="workspace-body-probe" />
      </WorkspaceTabs>
    )

    const strip = screen.getByTestId('workspace-tabs')
    const body = screen.getByTestId('workspace-body-probe')
    expect(strip.contains(body)).toBe(false)
    expect(strip.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(body.parentElement?.parentElement).toBe(strip.parentElement)
  })

  it('names the icon-only pinned tabs and activates them from the rail', async () => {
    const user = userEvent.setup()
    act(() => {
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID)
      useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByRole('tab', { name: 'History' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Process list' }))

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      'processlist-conn-1'
    )
  })

  it('activates the most recent tab in a stack when clicking its stack chip', async () => {
    const user = userEvent.setup()

    const queryA = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const queryB = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query B')

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    act(() => {
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryA)
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryB)
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryA)
    })

    await chooseGroup(user, 'tables')
    await chooseGroup(user, 'queries')

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryA)
  })

  it('falls back to the first visible stack member when no recency exists', async () => {
    const user = userEvent.setup()

    const queryA = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query B')

    useWorkspaceStore.setState((state) => ({
      stackRecencyByConnection: {
        ...state.stackRecencyByConnection,
        [TEST_CONNECTION_ID]: {},
      },
      activeTabByConnection: {
        ...state.activeTabByConnection,
        [TEST_CONNECTION_ID]: null,
      },
    }))

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await chooseGroup(user, 'queries')

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryA)
  })

  it('does not activate a different stack when navigation is blocked on the current tab', async () => {
    const user = userEvent.setup()

    const activeQueryId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    const tableTabId = (() => {
      openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
      return useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]
    })()
    act(() => {
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, activeQueryId)
    })
    expect(tableTabId).not.toBe(activeQueryId)
    useWorkspaceStore.getState().setBlockingNavigation(activeQueryId, true)

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await chooseGroup(user, 'tables')

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      activeQueryId
    )
    expect(screen.queryByText('users')).not.toBeInTheDocument()
  })

  it('opens tab context menu with Shift+F10 and triggers rename action for query tabs', async () => {
    const user = userEvent.setup()
    const onRequestRenameTab = vi.fn()
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')

    render(
      <WorkspaceTabs connectionId={TEST_CONNECTION_ID} onRequestRenameTab={onRequestRenameTab} />
    )

    const tabLabelButton = requireElement(
      screen.getByText('Query A').closest('[role="button"]'),
      HTMLElement,
      'Query A tab button'
    )
    tabLabelButton.focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')

    await user.click(screen.getByTestId('tab-context-menu-item-rename'))
    expect(onRequestRenameTab).toHaveBeenCalledWith(tabId)
  })

  it('shows move actions disabled when movement is not possible', async () => {
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} onRequestMoveTab={vi.fn()} />)

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${tabId}`), {
      clientX: 100,
      clientY: 120,
    })

    expect(screen.getByTestId('tab-context-menu-item-move-left')).toBeDisabled()
    expect(screen.getByTestId('tab-context-menu-item-move-right')).toBeDisabled()
    expect(screen.getByTestId('tab-context-menu-item-move-start')).toBeDisabled()
    expect(screen.getByTestId('tab-context-menu-item-move-end')).toBeDisabled()
  })

  it('renames a query tab on double-click and Enter', async () => {
    const user = userEvent.setup()
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await user.dblClick(screen.getByText('Query 1'))
    const renameInput = screen.getByTestId('workspace-tab-rename-input')
    await user.clear(renameInput)
    await user.type(renameInput, 'Revenue-Query{Enter}')

    const tab = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((item) => item.id === tabId)
    expect(tab?.label).toBe('Revenue-Query')
    expect(screen.getByText('Revenue-Query')).toBeInTheDocument()
  })

  it('supports rename with F2, Escape cancel, and rejects blank commit', async () => {
    const user = userEvent.setup()
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Original')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const tabButton = requireElement(
      screen.getByText('Original').closest('[role="button"]'),
      HTMLElement,
      'Original tab button'
    )
    tabButton.focus()
    await user.keyboard('{F2}')
    const firstRenameInput = screen.getByTestId('workspace-tab-rename-input')
    await user.clear(firstRenameInput)
    await user.type(firstRenameInput, 'Updated{Escape}')
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].label).toBe(
      'Original'
    )
    expect(tabButton).toHaveFocus()

    tabButton.focus()
    await user.keyboard('{F2}')
    const renameInput = screen.getByTestId('workspace-tab-rename-input')
    await user.clear(renameInput)
    await user.type(renameInput, '   {Enter}')
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].label).toBe(
      'Original'
    )
  })

  it('right-click inside rename input does not open tab context menu', async () => {
    const user = userEvent.setup()
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await user.dblClick(screen.getByText('Query 1'))
    const renameInput = screen.getByTestId('workspace-tab-rename-input')
    fireEvent.contextMenu(renameInput, { clientX: 120, clientY: 80 })

    expect(screen.queryByTestId('tab-context-menu')).not.toBeInTheDocument()
  })

  it('opens context menu with Menu key, anchors from tab rect, and restores focus on close', async () => {
    const user = userEvent.setup()
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const tabEl = screen.getByTestId(`workspace-tab-${tabId}`)
    vi.spyOn(tabEl, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 44, top: 22, width: 100, height: 44 })
    )

    const tabButton = queryElement(tabEl, '[role="button"]', HTMLElement)
    tabButton.focus()
    await user.keyboard('{ContextMenu}')

    const menu = screen.getByTestId('tab-context-menu')
    expect(menu).toBeInTheDocument()
    expect(menu.style.left).not.toBe('')
    expect(menu.style.top).not.toBe('')

    await user.keyboard('{Escape}')
    expect(tabButton).toHaveFocus()
  })

  it('moves query tabs via context-menu move actions', async () => {
    const user = userEvent.setup()
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const q3 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${q2}`), {
      clientX: 120,
      clientY: 120,
    })
    await user.click(screen.getByTestId('tab-context-menu-item-move-left'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([q2, q1, q3])

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${q2}`), {
      clientX: 120,
      clientY: 120,
    })
    await user.click(screen.getByTestId('tab-context-menu-item-move-right'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([q1, q2, q3])

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${q1}`), {
      clientX: 120,
      clientY: 120,
    })
    await user.click(screen.getByTestId('tab-context-menu-item-move-end'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([q2, q3, q1])

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${q1}`), {
      clientX: 120,
      clientY: 120,
    })
    await user.click(screen.getByTestId('tab-context-menu-item-move-start'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([q1, q2, q3])
  })

  it('closes tabs to the left and right within the visible group via context menu', async () => {
    const user = userEvent.setup()
    useWorkspaceStore
      .getState()
      .openTab(schemaInfoTabInput({ label: 'users', databaseName: 'mydb', objectName: 'users' }))
    const schemaTabId = requireActiveTabId(TEST_CONNECTION_ID)
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q4')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    const openTabIds = () =>
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${q2}`), { clientX: 120, clientY: 120 })
    await user.click(screen.getByTestId('tab-context-menu-item-close-right'))
    expect(openTabIds()).toEqual([schemaTabId, q1, q2])

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${q2}`), { clientX: 120, clientY: 120 })
    await user.click(screen.getByTestId('tab-context-menu-item-close-left'))
    expect(openTabIds()).toEqual([schemaTabId, q2])

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${q2}`), { clientX: 120, clientY: 120 })
    expect(screen.getByTestId('tab-context-menu-item-close-left')).toBeDisabled()
    expect(screen.getByTestId('tab-context-menu-item-close-right')).toBeDisabled()
  })

  it('reorders movable tabs via drag and drop and keeps pinned tabs fixed', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const q3 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const draggingTab = screen.getByTestId(`workspace-tab-${q3}`)
    const targetTab = screen.getByTestId(`workspace-tab-${q1}`)
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 100, top: 0, width: 100, height: 30 })
    )

    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 260, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 198, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 198, clientY: 15 })

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(ordered.map((tab) => (tab.type === 'query-editor' ? tab.id : tab.type))).toEqual([
      'history',
      'processlist',
      q1,
      q3,
      q2,
    ])
  })

  it('does not reorder when pointer drag starts from the close button', () => {
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const closeButton = screen.getByLabelText('Close Q2')
    fireEvent.pointerDown(closeButton, { button: 0, clientX: 210, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 120, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 120, clientY: 15 })

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((entry) => entry.type === 'query-editor')
        .map((entry) => entry.id)
    ).toEqual([q1, q2])
  })

  it('starts pointer reorder from the tab container body (not only label hotspot)', async () => {
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const tab = screen.getByTestId(`workspace-tab-${q1}`)
    const targetTab = screen.getByTestId(`workspace-tab-${q2}`)
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 220, top: 0, width: 100, height: 30 })
    )

    fireEvent.pointerDown(tab, { button: 0, clientX: 180, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 222, clientY: 15 })

    await waitFor(() => expect(tab).toHaveAttribute('data-dragging', 'true'))
    fireEvent.pointerUp(window, { clientX: 222, clientY: 15 })

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((entry) => entry.type === 'query-editor')
        .map((entry) => entry.id)
    ).toEqual([q1, q2])
  })

  it('with hideTableDataTabs=true, only scoped table-data tabs are excluded from the top rail', () => {
    useWorkspaceStore.setState((state) => ({
      ...state,
      activeTabByConnection: {
        ...state.activeTabByConnection,
        [TEST_CONNECTION_ID]: 'query-a',
      },
      tabsByConnection: {
        ...state.tabsByConnection,
        [TEST_CONNECTION_ID]: [
          queryTab('query-a', 'Query A'),
          tableTab('scoped-users', { databaseName: 'mydb', parentQueryTabId: 'query-a' }),
          tableTab('scoped-orders', {
            label: 'orders',
            databaseName: 'mydb',
            objectName: 'orders',
            parentQueryTabId: 'query-a',
          }),
          tableTab('table-data-products-standalone', {
            label: 'products',
            databaseName: 'mydb',
            objectName: 'products',
          }),
        ],
      },
    }))

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} hideTableDataTabs={true} />)
    const row = screen.getByTestId('workspace-tabs')

    expect(within(row).queryByText('users')).not.toBeInTheDocument()
    expect(within(row).queryByText('orders')).not.toBeInTheDocument()
    expect(screen.queryByText('products')).not.toBeInTheDocument()

    expect(screen.getByTestId('workspace-group-rail-item-queries')).toHaveAccessibleName(
      'Queries, 1 tab'
    )
    expect(screen.getByTestId('workspace-group-rail-item-tables')).toHaveAccessibleName(
      'Tables, 1 tab'
    )
  })

  it('does not start pointer reorder for pinned tabs', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const historyTab = screen.getByTestId('workspace-pinned-tab-history')
    const processTab = screen.getByTestId('workspace-pinned-tab-processlist')

    if (historyTab === null || processTab === null) {
      throw new Error('Expected pinned tabs to be rendered')
    }

    fireEvent.pointerDown(historyTab, { button: 0, clientX: 180, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 188, clientY: 15 })
    expect(historyTab).not.toHaveAttribute('data-dragging')

    fireEvent.pointerDown(processTab, { button: 0, clientX: 180, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 188, clientY: 15 })
    expect(processTab).not.toHaveAttribute('data-dragging')
  })
})

// ---------------------------------------------------------------------------
// WorkspaceTabRail — filtered visible group and safe subset reorder tests
// ---------------------------------------------------------------------------

import { WorkspaceTabRail } from '../../../components/workspace/WorkspaceTabRail'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

describe('WorkspaceTabRail — filtered visible group rendering', () => {
  it('renders only the tabs passed in the visible group', () => {
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    // Only pass the first tab (Q1) as the visible group
    const visibleGroup = allTabs.filter((tab) => tab.id === firstQueryTabId)
    const allMovableTabIds = allTabs.map((tab) => tab.id)

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={visibleGroup}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
      />
    )

    expect(screen.getByText('Q1')).toBeInTheDocument()
    expect(screen.queryByText('Q2')).not.toBeInTheDocument()
    expect(screen.queryByText('users')).not.toBeInTheDocument()
  })

  it('activates a tab in a filtered visible group', async () => {
    const user = userEvent.setup()
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const allMovableTabIds = allTabs.map((tab) => tab.id)

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={allTabs}
        allMovableTabIds={allMovableTabIds}
        activeTabId={secondQueryTabId}
      />
    )

    await user.click(screen.getByText('Q1'))
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      firstQueryTabId
    )
  })

  it('closing a tab in a visible group removes it from the store', async () => {
    const user = userEvent.setup()
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const allMovableTabIds = allTabs.map((tab) => tab.id)

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={allTabs}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
      />
    )

    await user.click(screen.getByLabelText('Close Q1'))
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
  })
})

describe('WorkspaceTabRail — safe subset reorder', () => {
  /**
   * Full list: [pinned-history, pinned-processlist, A, B, C, D]
   * Visible group (subset): [A, C]   (B and D are intentionally excluded)
   * allMovableTabIds: [A, B, C, D]
   *
   * Reordering C before A (subsetInsertIndex=0) should translate to full list
   * insertIndex=0 (before A in the movable list), giving result [C, A, B, D].
   */
  it('reordering in a filtered subset does not disturb tabs outside the visible group', () => {
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const tabDId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'D')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const allMovableTabIds = [tabAId, tabBId, tabCId, tabDId]
    // Visible group contains only A and C
    const visibleGroup = allTabs.filter((tab) => tab.id === tabAId || tab.id === tabCId)

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={visibleGroup}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
      />
    )

    const draggingTab = screen.getByTestId(`workspace-tab-${tabCId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${tabAId}`)

    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 100, top: 0, width: 100, height: 30 })
    )

    // Drag C over the left half of A → drop before A → subsetInsertIndex=0 → fullInsertIndex=0
    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 260, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 130, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 130, clientY: 15 })

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    // C moved before A; B and D should remain in their original relative positions
    const movableOrder = ordered
      .filter((tab) => [tabAId, tabBId, tabCId, tabDId].includes(tab.id))
      .map((tab) => tab.id)
    expect(movableOrder).toEqual([tabCId, tabAId, tabBId, tabDId])
  })

  it('reordering to end of visible subset inserts after last visible tab in full list', () => {
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const allMovableTabIds = [tabAId, tabBId, tabCId]
    // Visible group contains only A and B; C is outside the visible group
    const visibleGroup = allTabs.filter((tab) => tab.id === tabAId || tab.id === tabBId)

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={visibleGroup}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
      />
    )

    const draggingTab = screen.getByTestId(`workspace-tab-${tabAId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${tabBId}`)

    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 200, top: 0, width: 100, height: 30 })
    )

    // Drag A over right half of B → drop after B → subsetInsertIndex=2 → fullInsertIndex=2
    // (after B, before C — C must stay after B in the full list)
    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 120, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 270, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 270, clientY: 15 })

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const movableOrder = ordered
      .filter((tab) => [tabAId, tabBId, tabCId].includes(tab.id))
      .map((tab) => tab.id)
    // A moved after B; C stays after B
    expect(movableOrder).toEqual([tabBId, tabAId, tabCId])
  })

  it('calls onRequestReorderTab with full-list insert index when reordering in subset', () => {
    const onRequestReorderTab = vi.fn()
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    // Visible group: A and C; B is outside the group
    const visibleGroup = allTabs.filter((tab) => tab.id === tabAId || tab.id === tabCId)
    const allMovableTabIds = [tabAId, tabBId, tabCId]

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={visibleGroup}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
        onRequestReorderTab={onRequestReorderTab}
      />
    )

    const draggingTab = screen.getByTestId(`workspace-tab-${tabCId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${tabAId}`)

    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 100, top: 0, width: 100, height: 30 })
    )

    // Drag C before A → subsetInsertIndex=0 → should translate to fullInsertIndex=0
    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 260, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 130, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 130, clientY: 15 })

    expect(onRequestReorderTab).toHaveBeenCalledWith(tabCId, 0)
  })

  describe('Reveal in object browser', () => {
    function seedUsersTree() {
      const dbId = makeNodeId('database', 'mydb', 'mydb')
      const catId = makeNodeId('category', 'mydb', 'table')
      const usersId = makeNodeId('table', 'mydb', 'users')
      const nodes: Record<string, TreeNodeType> = {
        [dbId]: {
          id: dbId,
          label: 'mydb',
          type: 'database',
          parentId: null,
          hasChildren: true,
          isLoaded: true,
        },
        [catId]: {
          id: catId,
          label: 'Tables',
          type: 'category',
          parentId: dbId,
          hasChildren: true,
          isLoaded: true,
        },
        [usersId]: {
          id: usersId,
          label: 'users',
          type: 'table',
          parentId: catId,
          hasChildren: true,
          isLoaded: false,
        },
      }
      useSchemaStore.setState({
        revealRequest: null,
        connectionStates: {
          [CONNECTION_ID]: connectionStateWith({
            nodes: nodes,
            childIdsByParentId: { __root__: [dbId], [dbId]: [catId], [catId]: [usersId] },
          }),
        },
      })
      return usersId
    }

    beforeEach(() => {
      useShortcutStore.setState({ shortcuts: { ...DEFAULT_SHORTCUTS } })
    })

    it('reveals a table tab object and shows the shortcut', async () => {
      const user = userEvent.setup()
      const usersId = seedUsersTree()
      openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
      const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

      render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
      fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${tabId}`), {
        clientX: 100,
        clientY: 120,
      })

      const item = screen.getByTestId('tab-context-menu-item-reveal-in-object-browser')
      expect(item).toBeEnabled()
      expect(item).toHaveTextContent('Reveal in object browser')
      expect(item).toHaveTextContent('Shift F1')
      // The reveal item is first and followed by a separator
      const menu = screen.getByTestId('tab-context-menu')
      expect(menu.firstElementChild).toBe(item)
      expect(item.nextElementSibling?.tagName).toBe('HR')

      await user.click(item)

      await waitFor(() =>
        expect(useSchemaStore.getState().revealRequest).toEqual({
          connectionId: TEST_CONNECTION_ID,
          nodeId: usersId,
          seq: 1,
        })
      )
    })

    it('follows a rebound shortcut and omits the hint when unbound', () => {
      useShortcutStore.setState({
        shortcuts: { ...DEFAULT_SHORTCUTS, 'reveal-in-object-browser': { key: '', modifiers: [] } },
      })
      useWorkspaceStore
        .getState()
        .openTab(
          schemaInfoTabInput({ label: 'orders', databaseName: 'mydb', objectName: 'orders' })
        )
      const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

      render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
      fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${tabId}`), {
        clientX: 100,
        clientY: 120,
      })

      const item = screen.getByTestId('tab-context-menu-item-reveal-in-object-browser')
      expect(item).toHaveTextContent(/^Reveal in object browser$/)
    })

    it('is disabled for a table being created', () => {
      useWorkspaceStore.getState().openTab(
        designerTabInput({
          mode: 'create',
          label: 'New table',
          databaseName: 'mydb',
          objectName: '__new_table__',
        })
      )
      const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

      render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
      fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${tabId}`), {
        clientX: 100,
        clientY: 120,
      })

      expect(screen.getByTestId('tab-context-menu-item-reveal-in-object-browser')).toBeDisabled()
    })

    it('is not offered on query tabs', () => {
      const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')

      render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
      fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${tabId}`), {
        clientX: 100,
        clientY: 120,
      })

      expect(screen.getByTestId('tab-context-menu')).toBeInTheDocument()
      expect(
        screen.queryByTestId('tab-context-menu-item-reveal-in-object-browser')
      ).not.toBeInTheDocument()
    })
  })
})
