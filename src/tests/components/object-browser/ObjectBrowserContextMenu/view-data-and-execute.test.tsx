import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowserContextMenu } from '../../../../components/object-browser/ObjectBrowserContextMenu'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { TEST_DATABASE } from '../../../helpers/test-constants'
import {
  CONN_ID,
  setNodes,
  makeNodes,
  setBottomPanelSetting,
  setUpContextMenuTest,
} from './test-helpers'

beforeEach(() => {
  setUpContextMenuTest()
})

describe('ObjectBrowserContextMenu', () => {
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
