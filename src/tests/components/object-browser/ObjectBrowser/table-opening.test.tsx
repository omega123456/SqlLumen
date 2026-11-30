import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { useSchemaStore } from '../../../../stores/schema-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { makeActiveConnection } from '../../../helpers/connection-test-utils'
import { ECOMMERCE_DB } from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  setupConnectedState,
  setConnectionState,
  setSchemaState,
  setBottomPanelSetting,
  setupDatabaseNodes,
  setupFilteredTableNodes,
  expandToUsersTable,
  setUpObjectBrowserTest,
} from './test-helpers'

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
  it('single-clicking a table opens the table view without expanding its columns', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupFilteredTableNodes()

    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          filterText: '',
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    await user.click(screen.getByText('users'))

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'users',
        objectType: 'table',
        objectName: 'users',
        databaseName: ECOMMERCE_DB,
      }),
    ])
  })

  it('shows "Not connected" when connection is disconnected', () => {
    setConnectionState({
      activeConnections: {
        [CONN_ID]: makeActiveConnection({ status: 'disconnected' }),
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    expect(screen.getByText('Not connected')).toBeInTheDocument()
  })

  it('right-clicking a tree node shows context menu', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    const dbNode = screen.getByText(ECOMMERCE_DB)
    await user.pointer({ target: dbNode, keys: '[MouseRight]' })
    await screen.findByTestId('object-browser-context-menu')

    expect(screen.getByTestId('object-browser-context-menu')).toBeInTheDocument()
  })

  it('double-clicking a table node opens a table-data workspace tab', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToUsersTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
    const tableNode = screen.getByText('users')
    await user.dblClick(tableNode)

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'users',
        objectType: 'table',
      }),
    ])
  })

  it('scopes a double-clicked table tab to the active query tab when the setting is enabled', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToUsersTable()
    setBottomPanelSetting(true)

    act(() => {
      useWorkspaceStore.getState().openQueryTab(CONN_ID, 'Query 1')
    })

    const activeQueryTabId = useWorkspaceStore.getState().activeTabByConnection[CONN_ID]
    expect(activeQueryTabId).toBeTruthy()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')
    expect(tableTabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        objectName: 'users',
        objectType: 'table',
        parentQueryTabId: activeQueryTabId,
      }),
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(activeQueryTabId)
  })

  it('auto-creates a parent query tab for a double-clicked table when the setting is enabled', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToUsersTable()
    setBottomPanelSetting(true)

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs).toEqual([expect.objectContaining({ type: 'query-editor' })])
    expect(tableTabs).toEqual([
      expect.objectContaining({
        parentQueryTabId: queryTabs[0].id,
        objectName: 'users',
      }),
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(queryTabs[0].id)
  })

  it('keeps table tabs standalone when the setting is disabled', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToUsersTable()
    setBottomPanelSetting(false)

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        objectName: 'users',
      }),
    ])
    expect(tabs[0]).not.toHaveProperty('parentQueryTabId')
    expect(state.activeTabByConnection[CONN_ID]).toBe(tabs[0].id)
  })

  it('deduplicates table opens within a query context but allows the same table in a different query tab', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToUsersTable()
    setBottomPanelSetting(true)

    act(() => {
      useWorkspaceStore.getState().openQueryTab(CONN_ID, 'Query 1')
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await user.dblClick(screen.getByText('users'))
    await user.dblClick(screen.getByText('users'))

    let state = useWorkspaceStore.getState()
    let tabs = state.tabsByConnection[CONN_ID]
    let queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    let tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs.map((tab) => tab.label)).toEqual(['Query 1'])
    expect(tableTabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        objectName: 'users',
        parentQueryTabId: queryTabs[0].id,
      }),
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(queryTabs[0].id)

    act(() => {
      useWorkspaceStore.getState().openQueryTab(CONN_ID, 'Query 2')
    })

    const secondQueryTabId = useWorkspaceStore.getState().activeTabByConnection[CONN_ID]

    await user.dblClick(screen.getByText('users'))

    state = useWorkspaceStore.getState()
    tabs = state.tabsByConnection[CONN_ID]
    queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs.map((tab) => tab.label)).toEqual(['Query 1', 'Query 2'])
    expect(tableTabs.map((tab) => tab.parentQueryTabId)).toEqual([
      queryTabs[0].id,
      secondQueryTabId,
    ])
    expect(state.activeTabByConnection[CONN_ID]).toBe(secondQueryTabId)
  })

  it('double-clicking a table row does not expand its columns', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupFilteredTableNodes()

    setSchemaState({
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          filterText: '',
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    await user.dblClick(screen.getByText('users'))

    expect(screen.queryByText('id')).not.toBeInTheDocument()

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        label: 'users',
        objectType: 'table',
        objectName: 'users',
        databaseName: ECOMMERCE_DB,
      }),
    ])
  })
})
