import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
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
  it('renders node label', () => {
    const node = makeTreeNode()
    setNodes({ [node.id]: node })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )
    expect(screen.getByText('users')).toBeInTheDocument()
  })

  it('renders chevron for nodes with hasChildren=true', () => {
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )
    expect(screen.getByTestId('tree-node-chevron')).toBeInTheDocument()
  })

  it('does not render chevron for column nodes (hasChildren=false)', () => {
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
    expect(screen.queryByTestId('tree-node-chevron')).not.toBeInTheDocument()
  })

  it('click on chevron selects node and calls toggleExpand', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node })

    const toggleExpand = vi.fn()
    const selectNode = vi.fn()
    useSchemaStore.setState({ toggleExpand, selectNode })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )

    await user.click(screen.getByTestId('tree-node-chevron'))
    expect(selectNode).toHaveBeenCalledWith(node.id, CONN_ID)
    expect(toggleExpand).toHaveBeenCalledWith(node.id, CONN_ID)
  })

  it('calls onSelect when the row is clicked', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode()
    setNodes({ [node.id]: node })
    const onSelect = vi.fn()

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onSelect={onSelect} />
      </div>
    )

    await user.click(screen.getByRole('treeitem'))
    expect(onSelect).toHaveBeenCalledWith(node.id)
  })

  it('clicking a database row expands it', async () => {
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

    await user.click(screen.getByRole('treeitem'))

    expect(selectNode).toHaveBeenCalledWith(node.id, CONN_ID)
    expect(toggleExpand).toHaveBeenCalledWith(node.id, CONN_ID)
  })

  it('clicking a table row opens it without toggling expansion', async () => {
    const user = userEvent.setup()
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node })

    const toggleExpand = vi.fn()
    const onActivate = vi.fn()
    useSchemaStore.setState({ toggleExpand })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onActivate={onActivate} />
      </div>
    )

    await user.click(screen.getByRole('treeitem'))

    expect(onActivate).toHaveBeenCalledWith(node.id)
    expect(toggleExpand).not.toHaveBeenCalled()
  })

  it.each([
    ['view', false],
    ['procedure', false],
    ['function', false],
  ] as const)(
    'single-clicking a %s row activates it without toggling expansion',
    async (nodeType, hasChildren) => {
      const user = userEvent.setup()
      const node = makeTreeNode({
        id: makeNodeId(nodeType, TEST_DATABASE, `sample_${nodeType}`),
        label: `sample_${nodeType}`,
        type: nodeType,
        hasChildren: hasChildren,
        isLoaded: true,
      })
      setNodes({ [node.id]: node })

      const toggleExpand = vi.fn()
      const onActivate = vi.fn()
      useSchemaStore.setState({ toggleExpand })

      render(
        <div role="tree">
          <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} onActivate={onActivate} />
        </div>
      )

      await user.click(screen.getByRole('treeitem'))

      expect(onActivate).toHaveBeenCalledExactlyOnceWith(node.id)
      expect(toggleExpand).not.toHaveBeenCalled()
    }
  )

  it('shows loading spinner when node is in loadingNodes', () => {
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node }, { loading: new Set([node.id]) })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )
    expect(screen.getByTestId('tree-node-spinner')).toBeInTheDocument()
    expect(screen.queryByTestId('tree-node-chevron')).not.toBeInTheDocument()
  })

  it('shows children when expanded', () => {
    const parentId = makeNodeId('database', TEST_DATABASE, TEST_DATABASE)
    const childId = makeNodeId('category', TEST_DATABASE, 'table')
    const parentNode: TreeNodeType = {
      id: parentId,
      label: TEST_DATABASE,
      type: 'database',
      parentId: null,
      hasChildren: true,
      isLoaded: true,
    }
    const childNode: TreeNodeType = {
      id: childId,
      label: 'Tables',
      type: 'category',
      parentId: parentId,
      hasChildren: true,
      isLoaded: false,
    }
    setNodes({ [parentId]: parentNode, [childId]: childNode }, { expanded: new Set([parentId]) })

    render(
      <div role="tree">
        <TreeNode nodeId={parentId} connectionId={CONN_ID} level={0} />
      </div>
    )
    expect(screen.getByText('Tables')).toBeInTheDocument()
  })

  it('has correct ARIA attributes', () => {
    const node = makeTreeNode({ hasChildren: true })
    setNodes({ [node.id]: node })

    // Set selectedNodeId in the connection state
    const connState = useSchemaStore.getState().connectionStates[CONN_ID]
    act(() => {
      useSchemaStore.setState({
        connectionStates: {
          ...useSchemaStore.getState().connectionStates,
          [CONN_ID]: {
            ...connState,
            selectedNodeId: node.id,
          },
        },
      })
    })

    render(
      <div role="tree">
        <TreeNode nodeId={node.id} connectionId={CONN_ID} level={0} />
      </div>
    )

    const treeItem = screen.getByRole('treeitem')
    expect(treeItem).toHaveAttribute('aria-expanded', 'false')
    expect(treeItem).toHaveAttribute('aria-level', '1')
    expect(treeItem).toHaveAttribute('aria-selected', 'true')
  })
})
