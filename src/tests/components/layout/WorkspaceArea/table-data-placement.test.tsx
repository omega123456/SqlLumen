import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { WorkspaceArea } from '../../../../components/layout/WorkspaceArea'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { openTableDataTab } from '../../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  resetWorkspaceAreaStores,
  seedSingleConnection,
  waitForWorkspaceTableDataSettled,
} from './test-helpers'

function enableBottomTableTabs() {
  resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'true' }))
}

function disableBottomTableTabs() {
  resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'false' }))
}

beforeEach(() => {
  resetWorkspaceAreaStores()
})

describe('WorkspaceArea table-data tab placement', () => {
  it('with setting off (default): table-data tabs appear in the workspace stack and top rail', async () => {
    disableBottomTableTabs()
    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })

    render(<WorkspaceArea />)

    const topRail = screen.getByTestId('workspace-tabs')
    expect(topRail).toBeInTheDocument()
    expect(screen.getByText('users')).toBeInTheDocument()

    await waitForWorkspaceTableDataSettled()
  })

  it('with setting on: scoped table-data tabs are excluded from the top rail and live in the query panel', async () => {
    enableBottomTableTabs()
    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })

    render(<WorkspaceArea />)

    await waitForWorkspaceTableDataSettled()
    const topRail = screen.getByTestId('workspace-tabs')
    expect(topRail).not.toHaveTextContent('users')
    expect(
      screen.getAllByTestId('workspace-panel').map((panel) => panel.getAttribute('data-active'))
    ).toEqual(['true'])
  })

  it('with setting on: query tabs still render normally in top rail', async () => {
    enableBottomTableTabs()
    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    const topRail = screen.getByTestId('workspace-tabs')
    const groupRail = within(screen.getByTestId('active-connection-workspace')).getByTestId(
      'workspace-group-rail'
    )
    const memberRow = screen.getByTestId('workspace-tab-members')

    expect(within(groupRail).getByTestId('workspace-group-rail-item-queries')).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(
      within(groupRail).queryByTestId('workspace-group-rail-item-tables')
    ).not.toBeInTheDocument()
    expect(topRail).not.toHaveTextContent('users')
    expect(within(memberRow).getByText('Query 1')).toBeInTheDocument()
    expect(memberRow).not.toHaveTextContent('users')
  })

  it('saving the setting updates placement immediately without reloading', async () => {
    disableBottomTableTabs()
    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })

    render(<WorkspaceArea />)

    await waitForWorkspaceTableDataSettled()

    act(() => {
      enableBottomTableTabs()
    })

    await waitForWorkspaceTableDataSettled()

    act(() => {
      disableBottomTableTabs()
    })

    await waitForWorkspaceTableDataSettled()
  })

  it('with setting on and AI enabled: AI panel host still appears for active query tab', async () => {
    enableBottomTableTabs()

    resetSettingsStore(
      settingsWith({
        'results.tableTabsInBottomPanel': 'true',
        'ai.enabled': 'true',
        'ai.embeddingModel': 'nomic-embed-text',
      })
    )

    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    expect(
      screen.getAllByTestId('workspace-ai-panel-host').map((host) => ({
        tabId: host.getAttribute('data-tab-id'),
        hidden: host.getAttribute('aria-hidden'),
      }))
    ).toContainEqual({ tabId: queryTabId, hidden: null })
  })

  it('keeps scoped table-data content inside the query workspace panel when setting is on', async () => {
    enableBottomTableTabs()
    seedSingleConnection(TEST_CONNECTION_ID)

    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })

    render(<WorkspaceArea />)

    await waitFor(() => {
      expect(screen.getByTestId('query-editor-tab')).toBeInTheDocument()
    })

    expect(screen.queryByTestId('bottom-table-tabs')).not.toBeInTheDocument()
    await waitForWorkspaceTableDataSettled()
    expect(
      screen.getAllByTestId('workspace-panel').map((panel) => panel.getAttribute('data-tab-id'))
    ).toEqual([queryTabId])
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryTabId)
  })

  it('renders the cascade close confirm dialog when pendingCascadeClose is set', async () => {
    enableBottomTableTabs()
    seedSingleConnection(TEST_CONNECTION_ID)

    useWorkspaceStore.setState({
      pendingCascadeClose: {
        queryTabId: 'query-1',
        queryResultItems: ['Result 2'],
        tableDataItems: ['users', 'orders'],
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      },
    })

    render(<WorkspaceArea />)

    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument()
    expect(screen.getByText('Query results')).toBeInTheDocument()
    expect(screen.getByText('Table data tabs')).toBeInTheDocument()
    expect(screen.getByText('Result 2')).toBeInTheDocument()
    expect(screen.getByText('users')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard and close' })).toBeInTheDocument()
  })
})
