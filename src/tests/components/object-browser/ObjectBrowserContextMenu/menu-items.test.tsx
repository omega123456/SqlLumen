import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ObjectBrowserContextMenu } from '../../../../components/object-browser/ObjectBrowserContextMenu'
import { makeNodeId } from '../../../../stores/schema-store'
import { TEST_DATABASE } from '../../../helpers/test-constants'
import { CONN_ID, setNodes, makeNodes, setUpContextMenuTest } from './test-helpers'

beforeEach(() => {
  setUpContextMenuTest()
})

describe('ObjectBrowserContextMenu', () => {
  it('renders when visible=true', () => {
    const { nodes, tableId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={tableId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
      />
    )
    expect(screen.getByTestId('object-browser-context-menu')).toBeInTheDocument()
  })

  it('does not render when visible=false', () => {
    const { nodes, tableId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible={false}
        x={100}
        y={100}
        nodeId={tableId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
      />
    )
    expect(screen.queryByTestId('object-browser-context-menu')).not.toBeInTheDocument()
  })

  it('shows correct items for database node', () => {
    const { nodes, dbId } = makeNodes()
    setNodes(nodes)
    const onCreateTable = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={dbId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onCreateTable={onCreateTable}
      />
    )

    expect(screen.getByText('Create database...')).toBeInTheDocument()
    expect(screen.getByText('Create table...')).toBeInTheDocument()
    expect(screen.getByText('Alter database...')).toBeInTheDocument()
    expect(screen.getByText('Rename database...')).toBeInTheDocument()
    expect(screen.getByText('Drop database...')).toBeInTheDocument()
    expect(screen.getByText('Refresh')).toBeInTheDocument()
  })

  it('shows correct items for table node (including enabled designer items)', () => {
    const { nodes, tableId } = makeNodes()
    setNodes(nodes)
    const onDesignTable = vi.fn()
    const onCreateTable = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={tableId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onDesignTable={onDesignTable}
        onCreateTable={onCreateTable}
      />
    )

    // Always-disabled items
    const selectRows = screen.getByText('Select top 100 rows')
    expect(selectRows.closest('button')).toBeDisabled()
    expect(screen.getByText('Create table...').closest('button')).toBeEnabled()
    const designTable = screen.getByText('Alter table...')
    expect(designTable.closest('button')).toBeEnabled()

    // Enabled items
    expect(screen.getByText('Schema info')).toBeInTheDocument()
    expect(screen.getByText('Copy table name')).toBeInTheDocument()
    expect(screen.getByText('Refresh')).toBeInTheDocument()

    // Mutating items disabled when callbacks not provided
    const truncate = screen.getByText('Truncate table...')
    expect(truncate.closest('button')).toBeDisabled()
    const drop = screen.getByText('Drop table...')
    expect(drop.closest('button')).toBeDisabled()
    const rename = screen.getByText('Rename table...')
    expect(rename.closest('button')).toBeDisabled()
  })

  it('shows correct items for column node', () => {
    const { nodes, colId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={colId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
      />
    )

    expect(screen.getByText('Copy column name')).toBeInTheDocument()
    // Should not show other items
    expect(screen.queryByText('Schema info')).not.toBeInTheDocument()
    expect(screen.queryByText('Refresh')).not.toBeInTheDocument()
  })

  it('does not show mutating items for read-only connections (database)', () => {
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

    // Only refresh should be visible
    expect(screen.getByText('Refresh')).toBeInTheDocument()
    expect(screen.queryByText('Create database...')).not.toBeInTheDocument()
    expect(screen.queryByText('Create table...')).not.toBeInTheDocument()
    expect(screen.queryByText('Drop database...')).not.toBeInTheDocument()
  })

  it('does not show mutating items for read-only connections (table)', () => {
    const { nodes, tableId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={tableId}
        connectionId={CONN_ID}
        isReadOnly
        onClose={vi.fn()}
      />
    )

    expect(screen.getByText('Schema info')).toBeInTheDocument()
    expect(screen.getByText('Copy table name')).toBeInTheDocument()
    expect(screen.getByText('Refresh')).toBeInTheDocument()
    expect(screen.queryByText('Create table...')).not.toBeInTheDocument()
    expect(screen.queryByText('Alter table...')).not.toBeInTheDocument()
    expect(screen.queryByText('Select top 100 rows')).not.toBeInTheDocument()
    expect(screen.queryByText('Truncate table...')).not.toBeInTheDocument()
    expect(screen.queryByText('Drop table...')).not.toBeInTheDocument()
  })

  it('shows read-only view menu (no mutating items)', () => {
    const { nodes, viewId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={viewId}
        connectionId={CONN_ID}
        isReadOnly
        onClose={vi.fn()}
      />
    )

    expect(screen.getByText('Schema info')).toBeInTheDocument()
    expect(screen.getByText('Copy name')).toBeInTheDocument()
    expect(screen.getByText('Refresh')).toBeInTheDocument()
    expect(screen.queryByText('Alter view...')).not.toBeInTheDocument()
    expect(screen.queryByText('Drop view...')).not.toBeInTheDocument()
  })

  it('shows correct items for category node', () => {
    const { nodes, catId } = makeNodes()
    setNodes(nodes)
    const onCreateTable = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={catId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onCreateTable={onCreateTable}
      />
    )

    expect(screen.getByText('Create table...')).toBeInTheDocument()
    expect(screen.getByText('Refresh')).toBeInTheDocument()
    expect(screen.queryByText('Schema info')).not.toBeInTheDocument()
  })

  it('shows create object item for non-table category nodes', () => {
    const { nodes } = makeNodes()
    const viewCatId = makeNodeId('category', TEST_DATABASE, 'view')
    setNodes({
      ...nodes,
      [viewCatId]: {
        id: viewCatId,
        label: 'Views',
        type: 'category',
        parentId: makeNodeId('database', TEST_DATABASE, TEST_DATABASE),
        hasChildren: true,
        isLoaded: true,
        metadata: { categoryType: 'view', databaseName: TEST_DATABASE },
      },
    })
    const onCreateObject = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={viewCatId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onCreateTable={vi.fn()}
        onCreateObject={onCreateObject}
      />
    )

    expect(screen.queryByText('Create table...')).not.toBeInTheDocument()
    expect(screen.getByText('Create view...')).toBeInTheDocument()
    expect(screen.getByText('Create view...').closest('button')).toBeEnabled()
    expect(screen.getByText('Refresh')).toBeInTheDocument()
  })

  it('does not render when nodeId is null', () => {
    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={null}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
      />
    )
    expect(screen.queryByTestId('object-browser-context-menu')).not.toBeInTheDocument()
  })
})
