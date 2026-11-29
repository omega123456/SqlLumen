import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TreeNode } from '../../../../components/object-browser/TreeNode'
import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import { TEST_DATABASE } from '../../../helpers/test-constants'
import { makeTreeNode, CONN_ID, setNodes, setUpTreeNodeTest } from './test-helpers'

beforeEach(() => {
  setUpTreeNodeTest()
})

describe('TreeNode', () => {
  it('keyboard Enter calls toggleExpand for nodes with children', async () => {
    const user = userEvent.setup()
    const node: TreeNodeType = {
      id: makeNodeId('database', TEST_DATABASE, TEST_DATABASE),
      label: TEST_DATABASE,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: false,
    }
    setNodes({ [node.id]: node })

    const toggleExpand = vi.fn()
    const selectNode = vi.fn()
    useSchemaStore.setState({ toggleExpand, selectNode })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    treeItem.focus()
    await user.keyboard('{Enter}')
    expect(toggleExpand).toHaveBeenCalledWith(node.id, CONN_ID)
    expect(selectNode).toHaveBeenCalledWith(node.id, CONN_ID)
  })

  it('keyboard Enter opens a table without toggling expansion', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node })

    const toggleExpand = vi.fn()
    const selectNode = vi.fn()
    const onActivate = vi.fn()
    useSchemaStore.setState({ toggleExpand, selectNode })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onActivate={onActivate} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    treeItem.focus()
    await user.keyboard('{Enter}')

    expect(selectNode).toHaveBeenCalledWith(node.id, CONN_ID)
    expect(onActivate).toHaveBeenCalledExactlyOnceWith(node.id)
    expect(toggleExpand).not.toHaveBeenCalled()
  })

  it('keyboard ArrowRight expands a collapsed node', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node })

    const toggleExpand = vi.fn()
    useSchemaStore.setState({ toggleExpand })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    treeItem.focus()
    await user.keyboard('{ArrowRight}')
    expect(toggleExpand).toHaveBeenCalledWith(node.id, CONN_ID)
  })

  it('keyboard ArrowLeft collapses an expanded node', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node }, { expanded: new Set([node.id]) })

    const toggleExpand = vi.fn()
    useSchemaStore.setState({ toggleExpand })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    treeItem.focus()
    await user.keyboard('{ArrowLeft}')
    expect(toggleExpand).toHaveBeenCalledWith(node.id, CONN_ID)
  })

  it('renders column type annotation for column nodes', () => {
    const colId = makeNodeId('column', TEST_DATABASE, 'users.id')
    const colNode: TreeNodeType = {
      id: colId,
      label: 'id',
      type: 'column',
      parentId: null,
      hasChildren: false,
      isLoaded: true,
      metadata: { columnType: 'bigint' },
    }
    setNodes({ [colId]: colNode })

    render(
      <div role="tree">
        <TreeNode nodeId={colId} connectionId={CONN_ID} level={0} />
      </div>
    )
    expect(screen.getByText('bigint')).toBeInTheDocument()
  })

  it('renders nothing when node is not found', () => {
    setNodes({})

    const { container } = render(
      <div role="tree">
        <TreeNode nodeId="nonexistent" connectionId={CONN_ID} level={0} />
      </div>
    )
    // Only the tree wrapper, no tree items
    expect(container.querySelector('[role="treeitem"]')).not.toBeInTheDocument()
  })

  it('right-click calls onContextMenu with node ID', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode()
    setNodes({ [node.id]: node })
    const onContextMenu = vi.fn()

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onContextMenu={onContextMenu} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    await user.pointer({ target: treeItem, keys: '[MouseRight]' })
    expect(onContextMenu).toHaveBeenCalledWith(expect.any(Object), node.id)
  })

  it('double-click calls onActivate with node ID for non-table nodes', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode({
      id: makeNodeId('view', TEST_DATABASE, 'active_users'),
      label: 'active_users',
      type: 'view',
      hasChildren: false,
      isLoaded: true,
    })
    setNodes({ [node.id]: node })
    const onActivate = vi.fn()

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onActivate={onActivate} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    await user.dblClick(treeItem)
    expect(onActivate).toHaveBeenCalledWith(node.id)
  })

  it.each(['trigger', 'event'] as const)(
    'double-click activates %s nodes that still open on double-click',
    async (nodeType) => {
      const user = userEvent.setup()
      const node = makeTreeNode({
        id: makeNodeId(nodeType, TEST_DATABASE, `sample_${nodeType}`),
        label: `sample_${nodeType}`,
        type: nodeType,
        hasChildren: false,
        isLoaded: true,
      })
      setNodes({ [node.id]: node })
      const onActivate = vi.fn()

      render(
        <div role="tree">
          <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onActivate={onActivate} />
        </div>
      )

      await user.dblClick(screen.getByRole('treeitem'))

      expect(onActivate).toHaveBeenCalledExactlyOnceWith(node.id)
    }
  )

  it.each(['trigger', 'event'] as const)(
    'keyboard Enter activates %s nodes without toggling expansion',
    async (nodeType) => {
      const user = userEvent.setup()
      const node = makeTreeNode({
        id: makeNodeId(nodeType, TEST_DATABASE, `sample_${nodeType}`),
        label: `sample_${nodeType}`,
        type: nodeType,
        hasChildren: false,
        isLoaded: true,
      })
      setNodes({ [node.id]: node })

      const toggleExpand = vi.fn()
      const selectNode = vi.fn()
      const onActivate = vi.fn()
      useSchemaStore.setState({ toggleExpand, selectNode })

      render(
        <div role="tree">
          <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onActivate={onActivate} />
        </div>
      )

      const treeItem = screen.getByRole('treeitem')
      treeItem.focus()
      await user.keyboard('{Enter}')

      expect(selectNode).toHaveBeenCalledWith(node.id, CONN_ID)
      expect(onActivate).toHaveBeenCalledExactlyOnceWith(node.id)
      expect(toggleExpand).not.toHaveBeenCalled()
    }
  )

  it('double-clicking a table row triggers open only once', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode()
    setNodes({ [node.id]: node })
    const onActivate = vi.fn()

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onActivate={onActivate} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    await user.dblClick(treeItem)

    expect(onActivate).toHaveBeenCalledExactlyOnceWith(node.id)
  })

  it('keyboard ArrowDown focuses the next visible tree item', async () => {
    const user = userEvent.setup()
    const firstNode = makeTreeNode({
      id: makeNodeId('table', TEST_DATABASE, 'users'),
      label: 'users',
      hasChildren: false,
      isLoaded: true,
    })
    const secondNode = makeTreeNode({
      id: makeNodeId('view', TEST_DATABASE, 'active_users'),
      label: 'active_users',
      type: 'view',
      hasChildren: false,
      isLoaded: true,
    })
    setNodes({ [firstNode.id]: firstNode, [secondNode.id]: secondNode })

    render(
      <div role="tree">
        <TreeNode nodeId={firstNode.id} connectionId={CONN_ID} level={0} isFirstVisible />
        <TreeNode nodeId={secondNode.id} connectionId={CONN_ID} level={0} />
      </div>
    )

    const [firstTreeItem, secondTreeItem] = screen.getAllByRole('treeitem')
    firstTreeItem.focus()

    await user.keyboard('{ArrowDown}')

    expect(secondTreeItem).toHaveFocus()
  })

  it('keyboard ArrowUp focuses the previous visible tree item', async () => {
    const user = userEvent.setup()
    const firstNode = makeTreeNode({
      id: makeNodeId('table', TEST_DATABASE, 'users'),
      label: 'users',
      hasChildren: false,
      isLoaded: true,
    })
    const secondNode = makeTreeNode({
      id: makeNodeId('view', TEST_DATABASE, 'active_users'),
      label: 'active_users',
      type: 'view',
      hasChildren: false,
      isLoaded: true,
    })
    setNodes({ [firstNode.id]: firstNode, [secondNode.id]: secondNode })

    render(
      <div role="tree">
        <TreeNode nodeId={firstNode.id} connectionId={CONN_ID} level={0} isFirstVisible />
        <TreeNode nodeId={secondNode.id} connectionId={CONN_ID} level={0} />
      </div>
    )

    const [firstTreeItem, secondTreeItem] = screen.getAllByRole('treeitem')
    secondTreeItem.focus()

    await user.keyboard('{ArrowUp}')

    expect(firstTreeItem).toHaveFocus()
  })
})
