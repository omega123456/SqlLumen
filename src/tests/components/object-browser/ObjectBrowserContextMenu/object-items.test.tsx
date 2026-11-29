import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowserContextMenu } from '../../../../components/object-browser/ObjectBrowserContextMenu'
import { makeNodeId } from '../../../../stores/schema-store'
import { TEST_DATABASE } from '../../../helpers/test-constants'
import { CONN_ID, setNodes, makeNodes, setUpContextMenuTest } from './test-helpers'

beforeEach(() => {
  setUpContextMenuTest()
})

describe('ObjectBrowserContextMenu', () => {
  // ---------------------------------------------------------------------------
  // Phase 8.4 — Alter, Create, Drop for all object types
  // ---------------------------------------------------------------------------

  it('calls onAlterObject and onDropObject with the schema, name and kind of each object node', async () => {
    const user = userEvent.setup()
    const { nodes, viewId, procId, funcId, triggerId, eventId } = makeNodes()
    setNodes(nodes)
    const objectNodes = [
      { nodeId: viewId, kind: 'view', name: 'user_stats' },
      { nodeId: procId, kind: 'procedure', name: 'sp_example' },
      { nodeId: funcId, kind: 'function', name: 'calc_total' },
      { nodeId: triggerId, kind: 'trigger', name: 'before_insert' },
      { nodeId: eventId, kind: 'event', name: 'cleanup_job' },
    ]

    for (const objectNode of objectNodes) {
      const onAlterObject = vi.fn()
      const onDropObject = vi.fn()
      const { unmount } = render(
        <ObjectBrowserContextMenu
          visible
          x={100}
          y={100}
          nodeId={objectNode.nodeId}
          connectionId={CONN_ID}
          isReadOnly={false}
          onClose={vi.fn()}
          onAlterObject={onAlterObject}
          onDropObject={onDropObject}
          onExecuteRoutine={vi.fn()}
        />
      )

      expect(screen.getByText('Schema info')).toBeInTheDocument()
      expect(screen.getByText('Copy name')).toBeInTheDocument()
      expect(screen.getByText('Refresh')).toBeInTheDocument()
      expect(screen.getByText(`Alter ${objectNode.kind}...`).closest('button')).toBeEnabled()
      expect(screen.getByText(`Drop ${objectNode.kind}...`).closest('button')).toBeEnabled()
      await user.click(screen.getByText(`Alter ${objectNode.kind}...`))
      await user.click(screen.getByText(`Drop ${objectNode.kind}...`))

      expect(onAlterObject).toHaveBeenCalledWith(TEST_DATABASE, objectNode.name, objectNode.kind)
      expect(onDropObject).toHaveBeenCalledWith(TEST_DATABASE, objectNode.name, objectNode.kind)
      unmount()
    }
  })

  it('Execute is disabled for procedures when onExecuteRoutine is not provided', () => {
    const { nodes, procId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={procId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onAlterObject={vi.fn()}
        onDropObject={vi.fn()}
      />
    )

    const execute = screen.getByText('Execute')
    expect(execute.closest('button')).toBeDisabled()
  })

  it('Execute is disabled for functions when onExecuteRoutine is not provided', () => {
    const { nodes, funcId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={funcId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onAlterObject={vi.fn()}
        onDropObject={vi.fn()}
      />
    )

    const execute = screen.getByText('Execute')
    expect(execute.closest('button')).toBeDisabled()
  })

  it('read-only procedure shows no alter/drop items', () => {
    const { nodes, procId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={procId}
        connectionId={CONN_ID}
        isReadOnly
        onClose={vi.fn()}
      />
    )

    expect(screen.getByText('Schema info')).toBeInTheDocument()
    expect(screen.getByText('Copy name')).toBeInTheDocument()
    expect(screen.getByText('Refresh')).toBeInTheDocument()
    expect(screen.queryByText('Alter procedure...')).not.toBeInTheDocument()
    expect(screen.queryByText('Drop procedure...')).not.toBeInTheDocument()
    expect(screen.queryByText('Execute')).not.toBeInTheDocument()
  })

  it('read-only trigger shows no alter/drop items', () => {
    const { nodes, triggerId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={triggerId}
        connectionId={CONN_ID}
        isReadOnly
        onClose={vi.fn()}
      />
    )

    expect(screen.getByText('Schema info')).toBeInTheDocument()
    expect(screen.queryByText('Alter trigger...')).not.toBeInTheDocument()
    expect(screen.queryByText('Drop trigger...')).not.toBeInTheDocument()
  })

  it('read-only event shows no alter/drop items', () => {
    const { nodes, eventId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={eventId}
        connectionId={CONN_ID}
        isReadOnly
        onClose={vi.fn()}
      />
    )

    expect(screen.getByText('Schema info')).toBeInTheDocument()
    expect(screen.queryByText('Alter event...')).not.toBeInTheDocument()
    expect(screen.queryByText('Drop event...')).not.toBeInTheDocument()
  })

  it('database node shows create items for all 5 object types', () => {
    const { nodes, dbId } = makeNodes()
    setNodes(nodes)
    const onCreateObject = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={dbId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onCreateObject={onCreateObject}
      />
    )

    expect(screen.getByText('Create view...')).toBeInTheDocument()
    expect(screen.getByText('Create procedure...')).toBeInTheDocument()
    expect(screen.getByText('Create function...')).toBeInTheDocument()
    expect(screen.getByText('Create trigger...')).toBeInTheDocument()
    expect(screen.getByText('Create event...')).toBeInTheDocument()
  })

  it('"Create view..." on database node calls onCreateObject', async () => {
    const user = userEvent.setup()
    const { nodes, dbId } = makeNodes()
    setNodes(nodes)
    const onCreateObject = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={dbId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onCreateObject={onCreateObject}
      />
    )

    await user.click(screen.getByText('Create view...'))
    expect(onCreateObject).toHaveBeenCalledWith(TEST_DATABASE, 'view')
  })

  it('procedure category node shows "Create procedure..." item', () => {
    const { nodes } = makeNodes()
    const procCatId = makeNodeId('category', TEST_DATABASE, 'procedure')
    setNodes({
      ...nodes,
      [procCatId]: {
        id: procCatId,
        label: 'Procedures',
        type: 'category',
        parentId: makeNodeId('database', TEST_DATABASE, TEST_DATABASE),
        hasChildren: true,
        isLoaded: true,
        metadata: { categoryType: 'procedure', databaseName: TEST_DATABASE },
      },
    })
    const onCreateObject = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={procCatId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onCreateObject={onCreateObject}
      />
    )

    expect(screen.getByText('Create procedure...')).toBeInTheDocument()
    expect(screen.getByText('Create procedure...').closest('button')).toBeEnabled()
  })

  it('read-only category shows no create items', () => {
    const { nodes } = makeNodes()
    const procCatId = makeNodeId('category', TEST_DATABASE, 'procedure')
    setNodes({
      ...nodes,
      [procCatId]: {
        id: procCatId,
        label: 'Procedures',
        type: 'category',
        parentId: makeNodeId('database', TEST_DATABASE, TEST_DATABASE),
        hasChildren: true,
        isLoaded: true,
        metadata: { categoryType: 'procedure', databaseName: TEST_DATABASE },
      },
    })

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={procCatId}
        connectionId={CONN_ID}
        isReadOnly
        onClose={vi.fn()}
        onCreateObject={vi.fn()}
      />
    )

    expect(screen.queryByText('Create procedure...')).not.toBeInTheDocument()
    expect(screen.getByText('Refresh')).toBeInTheDocument()
  })

  it('read-only database shows no create object items', () => {
    const { nodes, dbId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={dbId}
        connectionId={CONN_ID}
        isReadOnly
        onClose={vi.fn()}
      />
    )

    expect(screen.queryByText('Create view...')).not.toBeInTheDocument()
    expect(screen.queryByText('Create procedure...')).not.toBeInTheDocument()
    expect(screen.queryByText('Create function...')).not.toBeInTheDocument()
    expect(screen.queryByText('Create trigger...')).not.toBeInTheDocument()
    expect(screen.queryByText('Create event...')).not.toBeInTheDocument()
  })
})
