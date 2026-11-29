import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TreeNode } from '../../../../components/object-browser/TreeNode'
import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import { TEST_DATABASE } from '../../../helpers/test-constants'
import { makeTreeNode, CONN_ID, setNodes, setUpTreeNodeTest } from './test-helpers'

beforeEach(() => {
  setUpTreeNodeTest()
})

describe('TreeNode', () => {
  describe('pinned database row', () => {
    const dbId = makeNodeId('database', TEST_DATABASE, TEST_DATABASE)
    const dbNode: TreeNodeType = {
      id: dbId,
      label: TEST_DATABASE,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: true,
    }

    it('wraps a top-level row in a section and sticky wrapper', () => {
      setNodes({ [dbId]: dbNode })

      render(
        <div role="tree">
          <TreeNode nodeId={dbId} connectionId={CONN_ID} level={0} />
        </div>
      )

      const sticky = screen.getByTestId(`tree-node-sticky-${dbId}`)
      expect(sticky).toHaveAttribute('role', 'none')
      expect(sticky).not.toHaveAttribute('data-pinned')
      expect(sticky).toContainElement(screen.getByRole('treeitem'))
      const section = sticky.parentElement
      expect(section).toHaveAttribute('data-database-section', dbId)
      expect(section).toHaveAttribute('role', 'none')
      expect(screen.getByText(TEST_DATABASE)).toHaveAttribute('title', TEST_DATABASE)
    })

    it('does not wrap nested rows', () => {
      const tableId = makeNodeId('table', TEST_DATABASE, 'users')
      setNodes({ [tableId]: makeTreeNode({ id: tableId, parentId: dbId }) })

      render(
        <div role="tree">
          <TreeNode nodeId={tableId} connectionId={CONN_ID} level={1} />
        </div>
      )

      expect(screen.queryByTestId(`tree-node-sticky-${tableId}`)).not.toBeInTheDocument()
      expect(document.querySelector('[data-database-section]')).toBeNull()
    })

    it('marks the sticky wrapper while pinned', () => {
      setNodes({ [dbId]: dbNode })

      render(
        <div role="tree">
          <TreeNode nodeId={dbId} connectionId={CONN_ID} level={0} isPinned />
        </div>
      )

      expect(screen.getByTestId(`tree-node-sticky-${dbId}`)).toHaveAttribute('data-pinned', 'true')
    })

    it('reveals instead of selecting or toggling when a pinned row is clicked', async () => {
      const user = userEvent.setup()
      setNodes({ [dbId]: dbNode })
      const toggleExpand = vi.fn()
      const selectNode = vi.fn()
      useSchemaStore.setState({ toggleExpand, selectNode })
      const onRevealPinned = vi.fn()
      const onSelect = vi.fn()

      render(
        <div role="tree">
          <TreeNode
            nodeId={dbId}
            connectionId={CONN_ID}
            level={0}
            isPinned
            onRevealPinned={onRevealPinned}
            onSelect={onSelect}
          />
        </div>
      )

      await user.click(screen.getByRole('treeitem'))
      await user.click(screen.getByTestId('tree-node-chevron'))

      expect(onRevealPinned.mock.calls).toEqual([[dbId], [dbId]])
      expect(selectNode).not.toHaveBeenCalled()
      expect(toggleExpand).not.toHaveBeenCalled()
      expect(onSelect).not.toHaveBeenCalled()
    })

    it('ignores double-click activation while pinned', async () => {
      const user = userEvent.setup()
      const triggerId = makeNodeId('trigger', TEST_DATABASE, 'trg_audit')
      setNodes({
        [triggerId]: {
          id: triggerId,
          label: 'trg_audit',
          type: 'trigger',
          parentId: null,
          hasChildren: false,
          isLoaded: true,
        },
      })
      const onActivate = vi.fn()

      render(
        <div role="tree">
          <TreeNode
            nodeId={triggerId}
            connectionId={CONN_ID}
            level={0}
            isPinned
            onRevealPinned={vi.fn()}
            onActivate={onActivate}
          />
        </div>
      )

      await user.dblClick(screen.getByRole('treeitem'))
      expect(onActivate).not.toHaveBeenCalled()
    })
  })
})

describe('selection scroll', () => {
  const CONNECTION_ID = 'conn-test'

  function setNodes(nodes: Record<string, TreeNodeType>, selectedNodeId: string | null = null) {
    useSchemaStore.setState({
      connectionStates: {
        [CONNECTION_ID]: connectionStateWith({
          nodes: nodes,
          selectedNodeId: selectedNodeId,
        }),
      },
    })
  }

  describe('TreeNode selection scroll', () => {
    beforeEach(() => {
      vi.restoreAllMocks()
      useSchemaStore.setState({
        connectionStates: {},
      })
    })

    it('scrolls a node into view when it becomes selected', () => {
      const nodeId = makeNodeId('view', TEST_DATABASE, 'active_users')
      const nodes: Record<string, TreeNodeType> = {
        [nodeId]: {
          id: nodeId,
          label: 'active_users',
          type: 'view',
          parentId: null,
          hasChildren: false,
          isLoaded: true,
        },
      }

      setNodes(nodes)

      const scrollIntoView = vi.fn()
      vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(scrollIntoView)

      const { rerender } = render(
        <div role="tree">
          <TreeNode nodeId={nodeId} connectionId={CONNECTION_ID} level={0} />
        </div>
      )

      expect(scrollIntoView).not.toHaveBeenCalled()

      act(() => {
        setNodes(nodes, nodeId)
      })

      rerender(
        <div role="tree">
          <TreeNode nodeId={nodeId} connectionId={CONNECTION_ID} level={0} />
        </div>
      )

      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    })

    it('scrolls a node into view when it mounts already selected', () => {
      const nodeId = makeNodeId('table', TEST_DATABASE, 'users')
      const nodes: Record<string, TreeNodeType> = {
        [nodeId]: {
          id: nodeId,
          label: 'users',
          type: 'table',
          parentId: null,
          hasChildren: false,
          isLoaded: true,
        },
      }

      setNodes(nodes, nodeId)

      const scrollIntoView = vi.fn()
      vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(scrollIntoView)

      render(
        <div role="tree">
          <TreeNode nodeId={nodeId} connectionId={CONNECTION_ID} level={0} />
        </div>
      )

      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })
    })
  })
})
