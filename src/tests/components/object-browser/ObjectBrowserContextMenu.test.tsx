import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowserContextMenu } from '../../../components/object-browser/ObjectBrowserContextMenu'
import { useSchemaStore, makeNodeId } from '../../../stores/schema-store'
import { useSettingsStore, SETTINGS_DEFAULTS } from '../../../stores/settings-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { connectionStateWith } from '../../helpers/schema-tree-fixtures'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import type { TreeNode as TreeNodeType } from '../../../types/schema'
import { TEST_DATABASE } from '../../helpers/test-constants'

const CONN_ID = 'conn-test'
let writeClipboardTextSpy: ReturnType<typeof vi.spyOn>

function setNodes(
  nodes: Record<string, TreeNodeType>,
  opts?: { expanded?: Set<string>; loading?: Set<string> }
) {
  act(() => {
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: connectionStateWith({
          nodes: nodes,
          expandedNodes: opts?.expanded ?? new Set(),
          loadingNodes: opts?.loading ?? new Set(),
        }),
      },
    })
  })
}

function makeNodes() {
  const dbId = makeNodeId('database', TEST_DATABASE, TEST_DATABASE)
  const catId = makeNodeId('category', TEST_DATABASE, 'table')
  const tableId = makeNodeId('table', TEST_DATABASE, 'users')
  const viewId = makeNodeId('view', TEST_DATABASE, 'user_stats')
  const procId = makeNodeId('procedure', TEST_DATABASE, 'sp_example')
  const funcId = makeNodeId('function', TEST_DATABASE, 'calc_total')
  const triggerId = makeNodeId('trigger', TEST_DATABASE, 'before_insert')
  const eventId = makeNodeId('event', TEST_DATABASE, 'cleanup_job')
  const colId = makeNodeId('column', TEST_DATABASE, 'users.id')

  const nodes: Record<string, TreeNodeType> = {
    [dbId]: {
      id: dbId,
      label: TEST_DATABASE,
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
      metadata: { categoryType: 'table', databaseName: TEST_DATABASE },
    },
    [tableId]: {
      id: tableId,
      label: 'users',
      type: 'table',
      parentId: catId,
      hasChildren: true,
      isLoaded: false,
      metadata: { databaseName: TEST_DATABASE },
    },
    [viewId]: {
      id: viewId,
      label: 'user_stats',
      type: 'view',
      parentId: null,
      hasChildren: false,
      isLoaded: true,
      metadata: { databaseName: TEST_DATABASE },
    },
    [procId]: {
      id: procId,
      label: 'sp_example',
      type: 'procedure',
      parentId: null,
      hasChildren: false,
      isLoaded: true,
      metadata: { databaseName: TEST_DATABASE },
    },
    [funcId]: {
      id: funcId,
      label: 'calc_total',
      type: 'function',
      parentId: null,
      hasChildren: false,
      isLoaded: true,
      metadata: { databaseName: TEST_DATABASE },
    },
    [triggerId]: {
      id: triggerId,
      label: 'before_insert',
      type: 'trigger',
      parentId: null,
      hasChildren: false,
      isLoaded: true,
      metadata: { databaseName: TEST_DATABASE },
    },
    [eventId]: {
      id: eventId,
      label: 'cleanup_job',
      type: 'event',
      parentId: null,
      hasChildren: false,
      isLoaded: true,
      metadata: { databaseName: TEST_DATABASE },
    },
    [colId]: {
      id: colId,
      label: 'id',
      type: 'column',
      parentId: tableId,
      hasChildren: false,
      isLoaded: true,
      metadata: { columnType: 'bigint', databaseName: TEST_DATABASE },
    },
  }

  return { dbId, catId, tableId, viewId, procId, funcId, triggerId, eventId, colId, nodes }
}

function setBottomPanelSetting(enabled: boolean) {
  act(() => {
    useSettingsStore.setState((state) => ({
      ...state,
      settings: {
        ...SETTINGS_DEFAULTS,
        ...state.settings,
        'results.tableTabsInBottomPanel': enabled ? 'true' : 'false',
      },
      pendingChanges: {},
    }))
  })
}

beforeEach(() => {
  writeClipboardTextSpy = vi
    .spyOn(navigator.clipboard, 'writeText')
    .mockImplementation(() => Promise.resolve())
  act(() => {
    resetWorkspaceStore({ visibleConnectionSessionId: CONN_ID })
    useSchemaStore.setState({
      connectionStates: {},
      refreshDatabase: vi.fn().mockResolvedValue(undefined),
      refreshAll: vi.fn().mockResolvedValue(undefined),
    })
    resetSettingsStore()
  })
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

  it.each([
    ['database', () => makeNodes().dbId, false],
    ['database (read-only)', () => makeNodes().dbId, true],
    ['table', () => makeNodes().tableId, false],
    ['table (read-only)', () => makeNodes().tableId, true],
    ['procedure', () => makeNodes().procId, false],
    ['procedure (read-only)', () => makeNodes().procId, true],
    ['function', () => makeNodes().funcId, false],
    ['function (read-only)', () => makeNodes().funcId, true],
    ['trigger', () => makeNodes().triggerId, false],
    ['trigger (read-only)', () => makeNodes().triggerId, true],
    ['event', () => makeNodes().eventId, false],
    ['event (read-only)', () => makeNodes().eventId, true],
  ] as const)('shows "Copy to another host..." for %s menus', (_, getNodeId, isReadOnly) => {
    const { nodes } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={getNodeId()}
        connectionId={CONN_ID}
        isReadOnly={isReadOnly}
        onClose={vi.fn()}
        onCopyToHost={vi.fn()}
      />
    )

    expect(screen.getByText('Copy to another host...')).toBeInTheDocument()
    expect(screen.getByTestId('ctx-copy-to-host')).toBeInTheDocument()
  })

  it('invokes onCopyToHost with table preselection', async () => {
    const user = userEvent.setup()
    const { nodes, tableId } = makeNodes()
    const onCopyToHost = vi.fn()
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
        onCopyToHost={onCopyToHost}
      />
    )

    await user.click(screen.getByTestId('ctx-copy-to-host'))

    expect(onCopyToHost).toHaveBeenCalledWith(TEST_DATABASE, { category: 'tables', name: 'users' })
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

  it('"Schema info" click calls openTab with correct args', async () => {
    const user = userEvent.setup()
    const { nodes, tableId } = makeNodes()
    setNodes(nodes)
    const onClose = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={tableId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={onClose}
      />
    )

    await user.click(screen.getByText('Schema info'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'schema-info',
        label: 'users',
        connectionId: CONN_ID,
        databaseName: TEST_DATABASE,
        objectName: 'users',
        objectType: 'table',
      }),
    ])
  })

  it('"Copy table name" click writes to clipboard', async () => {
    const user = userEvent.setup()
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

    await user.click(screen.getByText('Copy table name'))

    expect(writeClipboardTextSpy).toHaveBeenCalledWith('users')
  })

  it('"Refresh" click calls schema-store refreshDatabase', async () => {
    const user = userEvent.setup()
    const { nodes, dbId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={dbId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
      />
    )

    await user.click(screen.getByText('Refresh'))

    const refreshDatabase = useSchemaStore.getState().refreshDatabase
    expect(refreshDatabase).toHaveBeenCalledWith(CONN_ID, TEST_DATABASE)
  })

  it('closes on Escape key press', async () => {
    const user = userEvent.setup()
    const { nodes, tableId } = makeNodes()
    setNodes(nodes)
    const onClose = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={tableId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={onClose}
      />
    )

    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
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

  // ---------------------------------------------------------------------------
  // Phase 3 — View Data context menu item
  // ---------------------------------------------------------------------------

  it('view context menu has "View data" option', () => {
    const { nodes, viewId } = makeNodes()
    setNodes(nodes)

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={viewId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
      />
    )

    expect(screen.getByTestId('ctx-view-data')).toBeInTheDocument()
  })

  it('clicking "View data" opens table-data tab with objectType view', async () => {
    const user = userEvent.setup()
    const { nodes, viewId } = makeNodes()
    setNodes(nodes)
    const onClose = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={viewId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={onClose}
      />
    )

    await user.click(screen.getByTestId('ctx-view-data'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'user_stats',
        connectionId: CONN_ID,
        databaseName: TEST_DATABASE,
        objectName: 'user_stats',
        objectType: 'view',
      }),
    ])
  })

  it('scopes "View data" opens to the active query tab when the setting is enabled', async () => {
    const user = userEvent.setup()
    const { nodes, viewId } = makeNodes()
    setNodes(nodes)
    setBottomPanelSetting(true)

    act(() => {
      useWorkspaceStore.getState().openQueryTab(CONN_ID, 'Query 1')
    })

    const activeQueryTabId = useWorkspaceStore.getState().activeTabByConnection[CONN_ID]
    expect(activeQueryTabId).toBeTruthy()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={viewId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
      />
    )

    await user.click(screen.getByTestId('ctx-view-data'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(tableTabs).toEqual([
      expect.objectContaining({
        objectName: 'user_stats',
        objectType: 'view',
        parentQueryTabId: activeQueryTabId,
      }),
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(activeQueryTabId)
  })

  // ---------------------------------------------------------------------------
  // Phase 8.5 — Execute routine
  // ---------------------------------------------------------------------------

  it('Execute is enabled for procedure when onExecuteRoutine is provided', () => {
    const { nodes, procId } = makeNodes()
    setNodes(nodes)
    const onExecuteRoutine = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={procId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onExecuteRoutine={onExecuteRoutine}
      />
    )

    const execute = screen.getByText('Execute')
    expect(execute.closest('button')).toBeEnabled()
  })

  it('Execute is enabled for function when onExecuteRoutine is provided', () => {
    const { nodes, funcId } = makeNodes()
    setNodes(nodes)
    const onExecuteRoutine = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={funcId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={vi.fn()}
        onExecuteRoutine={onExecuteRoutine}
      />
    )

    const execute = screen.getByText('Execute')
    expect(execute.closest('button')).toBeEnabled()
  })

  it('"Execute" calls onExecuteRoutine with correct args for procedure', async () => {
    const user = userEvent.setup()
    const { nodes, procId } = makeNodes()
    setNodes(nodes)
    const onExecuteRoutine = vi.fn()
    const onClose = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={procId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={onClose}
        onExecuteRoutine={onExecuteRoutine}
      />
    )

    await user.click(screen.getByText('Execute'))
    expect(onExecuteRoutine).toHaveBeenCalledWith(TEST_DATABASE, 'sp_example', 'procedure')
  })

  it('"Execute" calls onExecuteRoutine with correct args for function', async () => {
    const user = userEvent.setup()
    const { nodes, funcId } = makeNodes()
    setNodes(nodes)
    const onExecuteRoutine = vi.fn()
    const onClose = vi.fn()

    render(
      <ObjectBrowserContextMenu
        visible
        x={100}
        y={100}
        nodeId={funcId}
        connectionId={CONN_ID}
        isReadOnly={false}
        onClose={onClose}
        onExecuteRoutine={onExecuteRoutine}
      />
    )

    await user.click(screen.getByText('Execute'))
    expect(onExecuteRoutine).toHaveBeenCalledWith(TEST_DATABASE, 'calc_total', 'function')
  })
})
