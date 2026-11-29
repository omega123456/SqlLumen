import { describe, it, expect, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkspaceTabs } from '../../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { makeNodeId, useSchemaStore } from '../../../../stores/schema-store'
import { DEFAULT_SHORTCUTS, useShortcutStore } from '../../../../stores/shortcut-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import {
  CONNECTION_ID,
  designerTabInput,
  openTableDataTab,
  schemaInfoTabInput,
} from '../../../helpers/workspace-tab-fixtures'
import { WorkspaceTabRail } from '../../../../components/workspace/WorkspaceTabRail'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { setUpWorkspaceTabsTest } from './test-helpers'

beforeEach(() => {
  setUpWorkspaceTabsTest()
})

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
