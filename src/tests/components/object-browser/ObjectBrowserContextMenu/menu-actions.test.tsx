import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowserContextMenu } from '../../../../components/object-browser/ObjectBrowserContextMenu'
import { useSchemaStore } from '../../../../stores/schema-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { TEST_DATABASE } from '../../../helpers/test-constants'
import { CONN_ID, setNodes, makeNodes, setUpContextMenuTest } from './test-helpers'

beforeEach(() => {
  setUpContextMenuTest()
})

describe('ObjectBrowserContextMenu', () => {
  it.each([
    ['database', () => makeNodes().dbId, false],
    ['database (read-only)', () => makeNodes().dbId, true],
    ['table', () => makeNodes().tableId, false],
    ['table (read-only)', () => makeNodes().tableId, true],
    ['procedure', () => makeNodes().procedureId, false],
    ['procedure (read-only)', () => makeNodes().procedureId, true],
    ['function', () => makeNodes().functionId, false],
    ['function (read-only)', () => makeNodes().functionId, true],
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

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('users')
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
})
