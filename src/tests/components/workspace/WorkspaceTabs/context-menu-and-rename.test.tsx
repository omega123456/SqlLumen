import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkspaceTabs } from '../../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { requireActiveTabId } from '../../../helpers/workspace-test-utils'
import { queryElement, requireElement } from '../../../helpers/dom-test-utils'
import { TAB_ANCHOR_RECT, TAB_CONTEXT_MENU_POINT } from '../../../helpers/tab-pointer-fixtures'
import { openTableDataTab, schemaInfoTabInput } from '../../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { setUpWorkspaceTabsTest } from './test-helpers'

beforeEach(() => {
  setUpWorkspaceTabsTest()
})

describe('WorkspaceTabs', () => {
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

    fireEvent.contextMenu(screen.getByTestId(`workspace-tab-${tabId}`), TAB_CONTEXT_MENU_POINT)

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
    fireEvent.contextMenu(renameInput, TAB_CONTEXT_MENU_POINT)

    expect(screen.queryByTestId('tab-context-menu')).not.toBeInTheDocument()
  })

  it('opens context menu with Menu key, anchors from tab rect, and restores focus on close', async () => {
    const user = userEvent.setup()
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const tabElement = screen.getByTestId(`workspace-tab-${tabId}`)
    vi.spyOn(tabElement, 'getBoundingClientRect').mockReturnValue(TAB_ANCHOR_RECT)

    const tabButton = queryElement(tabElement, '[role="button"]', HTMLElement)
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
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const thirdQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    fireEvent.contextMenu(
      screen.getByTestId(`workspace-tab-${secondQueryTabId}`),
      TAB_CONTEXT_MENU_POINT
    )
    await user.click(screen.getByTestId('tab-context-menu-item-move-left'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([secondQueryTabId, firstQueryTabId, thirdQueryTabId])

    fireEvent.contextMenu(
      screen.getByTestId(`workspace-tab-${secondQueryTabId}`),
      TAB_CONTEXT_MENU_POINT
    )
    await user.click(screen.getByTestId('tab-context-menu-item-move-right'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([firstQueryTabId, secondQueryTabId, thirdQueryTabId])

    fireEvent.contextMenu(
      screen.getByTestId(`workspace-tab-${firstQueryTabId}`),
      TAB_CONTEXT_MENU_POINT
    )
    await user.click(screen.getByTestId('tab-context-menu-item-move-end'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([secondQueryTabId, thirdQueryTabId, firstQueryTabId])

    fireEvent.contextMenu(
      screen.getByTestId(`workspace-tab-${firstQueryTabId}`),
      TAB_CONTEXT_MENU_POINT
    )
    await user.click(screen.getByTestId('tab-context-menu-item-move-start'))
    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([firstQueryTabId, secondQueryTabId, thirdQueryTabId])
  })

  it('closes tabs to the left and right within the visible group via context menu', async () => {
    const user = userEvent.setup()
    useWorkspaceStore
      .getState()
      .openTab(schemaInfoTabInput({ label: 'users', databaseName: 'mydb', objectName: 'users' }))
    const schemaTabId = requireActiveTabId(TEST_CONNECTION_ID)
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q4')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    const openTabIds = () =>
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)

    fireEvent.contextMenu(
      screen.getByTestId(`workspace-tab-${secondQueryTabId}`),
      TAB_CONTEXT_MENU_POINT
    )
    await user.click(screen.getByTestId('tab-context-menu-item-close-right'))
    expect(openTabIds()).toEqual([schemaTabId, firstQueryTabId, secondQueryTabId])

    fireEvent.contextMenu(
      screen.getByTestId(`workspace-tab-${secondQueryTabId}`),
      TAB_CONTEXT_MENU_POINT
    )
    await user.click(screen.getByTestId('tab-context-menu-item-close-left'))
    expect(openTabIds()).toEqual([schemaTabId, secondQueryTabId])

    fireEvent.contextMenu(
      screen.getByTestId(`workspace-tab-${secondQueryTabId}`),
      TAB_CONTEXT_MENU_POINT
    )
    expect(screen.getByTestId('tab-context-menu-item-close-left')).toBeDisabled()
    expect(screen.getByTestId('tab-context-menu-item-close-right')).toBeDisabled()
  })
})
