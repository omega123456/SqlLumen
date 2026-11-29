import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkspaceTabs } from '../../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../../stores/object-editor-store'
import {
  designerTabInput,
  objectEditorTabInput,
  openTableDataTab,
} from '../../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { setUpWorkspaceTabsTest } from './test-helpers'

beforeEach(() => {
  setUpWorkspaceTabsTest()
})

describe('WorkspaceTabs', () => {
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
})
