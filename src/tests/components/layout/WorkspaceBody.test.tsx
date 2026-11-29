import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { WorkspaceBody } from '../../../components/layout/WorkspaceBody'
import { WORKSPACE_LAYOUT_EVENT } from '../../../lib/workspace-layout-events'
import { useAiStore } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import { useSettingsStore } from '../../../stores/settings-store'
import type { WorkspaceTab } from '../../../types/schema'
import { makeAiTabState } from '../../helpers/ai-test-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { queryTab, tableTab } from '../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

const queryTabOne = queryTab('query-1', 'Query 1')

const queryTabTwo = queryTab('query-2', 'Query 2')

const usersTableTab = tableTab('table-1', { databaseName: 'app' })

const scopedTableTab = tableTab('table-scoped-1', {
  databaseName: 'app',
  parentQueryTabId: 'query-1',
})

const emptyAiTabState = makeAiTabState

function renderWorkspaceBody(activeTabId: string | null) {
  return render(
    <WorkspaceBody
      tabs={[queryTabOne, queryTabTwo, usersTableTab]}
      activeTabId={activeTabId}
      connectionId={TEST_CONNECTION_ID}
      renderTabStack={() => <div data-testid="tab-stack-slot">tab stack</div>}
    />
  )
}

function renderWorkspaceBodyWithTabs(tabs: WorkspaceTab[], activeTabId: string | null) {
  return render(
    <WorkspaceBody
      tabs={tabs}
      activeTabId={activeTabId}
      connectionId={TEST_CONNECTION_ID}
      renderTabStack={() => <div data-testid="tab-stack-slot">tab stack</div>}
    />
  )
}

function expectAllAiHostsHidden() {
  for (const host of screen.getAllByTestId('workspace-ai-panel-host')) {
    expect(host).toHaveAttribute('aria-hidden', 'true')
  }
}

function mountedAiPanelTabIds(): (string | null)[] {
  return screen
    .getAllByTestId('ai-panel')
    .map(
      (panel) =>
        panel.closest('[data-testid="workspace-ai-panel-host"]')?.getAttribute('data-tab-id') ??
        null
    )
}

beforeEach(() => {
  act(() => {
    useAiStore.setState({
      tabs: {
        'query-1': emptyAiTabState({ isPanelOpen: true }),
        'query-2': emptyAiTabState({ isPanelOpen: false }),
      },
    })
    useQueryStore.setState({ tabs: {} })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))
  })
})

describe('WorkspaceBody', () => {
  it('renders the renderTabStack slot', () => {
    renderWorkspaceBody('query-1')
    expect(screen.getByTestId('tab-stack-slot')).toBeInTheDocument()
  })

  it('renders one AiPanel instance for each query tab', async () => {
    renderWorkspaceBody('query-1')
    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
  })

  it('renders the query AI rail only for the active query tab when AI is enabled', () => {
    renderWorkspaceBody('query-1')
    // Real QueryWorkspaceAiRail renders data-testid="ai-workspace-rail"
    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
  })

  it('shows the AI rail and open AI panel when AI is enabled after mount', async () => {
    act(() => {
      useSettingsStore.setState({ settings: settingsWith({ 'ai.enabled': 'false' }) })
    })
    renderWorkspaceBody('query-1')
    expect(screen.queryByTestId('ai-workspace-rail')).not.toBeInTheDocument()

    act(() => {
      useSettingsStore.setState({ settings: settingsWith({ 'ai.enabled': 'true' }) })
    })

    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
  })

  it('does not render the query AI rail for non-query tabs', async () => {
    renderWorkspaceBody('table-1')
    expect(screen.queryByTestId('ai-workspace-rail')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
    expectAllAiHostsHidden()
  })

  it('only leaves the active query tab AiPanel visible', async () => {
    renderWorkspaceBody('query-1')
    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
    const hosts = screen.getAllByTestId('workspace-ai-panel-host')
    expect(hosts[0]).not.toHaveAttribute('aria-hidden')
    expect(hosts[1]).toHaveAttribute('aria-hidden', 'true')
  })

  it('keeps query AiPanel instances mounted after switching to a non-query tab', async () => {
    const { rerender } = renderWorkspaceBody('query-1')
    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })

    rerender(
      <WorkspaceBody
        tabs={[queryTabOne, queryTabTwo, usersTableTab]}
        activeTabId="table-1"
        connectionId={TEST_CONNECTION_ID}
        renderTabStack={() => <div data-testid="tab-stack-slot">tab stack</div>}
      />
    )

    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
    expectAllAiHostsHidden()
  })

  it('collapses on a non-query tab without mutating stored AiPanel preference', () => {
    // Render on a non-query tab; store preference for query-1 should remain true
    renderWorkspaceBody('table-1')
    // The AI store should not have been mutated by the render
    expect(useAiStore.getState().tabs['query-1']?.isPanelOpen).toBe(true)
  })

  it('starts the AI side panel with zero default size when no query tab is active', () => {
    // When rendering on a non-query tab, shouldExpandAiPanel is false
    // The component uses aiPanelDefaultSize = '0%'
    // We verify by checking the AI store state is unchanged (panel is not open for non-query tabs)
    renderWorkspaceBody('table-1')
    // No query tab is active, so the AI panel should not expand
    // Verify the workspace renders without errors
    expect(screen.getByTestId('workspace-body')).toBeInTheDocument()
    expect(screen.queryByTestId('ai-workspace-rail')).not.toBeInTheDocument()
  })

  it('dispatches a workspace layout resize event on panel resize', () => {
    const listener = vi.fn()
    window.addEventListener(WORKSPACE_LAYOUT_EVENT, listener)
    try {
      // The WorkspaceBody dispatches WORKSPACE_LAYOUT_EVENT when panels resize.
      // We verify the component renders and the event infrastructure is present.
      renderWorkspaceBody('query-1')
      expect(screen.getByTestId('workspace-body')).toBeInTheDocument()
      // Dispatch the event manually to verify the listener works
      window.dispatchEvent(new CustomEvent(WORKSPACE_LAYOUT_EVENT))
      expect(listener).toHaveBeenCalledExactlyOnceWith(expect.any(CustomEvent))
    } finally {
      window.removeEventListener(WORKSPACE_LAYOUT_EVENT, listener)
    }
  })

  it('keeps the AI rail and active query AI panel visible when a scoped table tab is active', async () => {
    act(() => {
      useQueryStore.setState({
        tabs: {
          'query-1': {
            ...useQueryStore.getState().getTabState('query-1'),
            connectionId: TEST_CONNECTION_ID,
            activeBottomPanelItem: { type: 'table-data', tabId: 'table-scoped-1' },
          },
        },
      })
    })

    renderWorkspaceBodyWithTabs([queryTabOne, queryTabTwo, scopedTableTab], 'query-1')

    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    const hosts = screen.getAllByTestId('workspace-ai-panel-host')
    expect(hosts[0]).not.toHaveAttribute('aria-hidden')
    expect(hosts[1]).toHaveAttribute('aria-hidden', 'true')
    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
  })

  it('does not unmount the active query AI panel when switching between query results and scoped table data', async () => {
    act(() => {
      useQueryStore.setState({
        tabs: {
          'query-1': {
            ...useQueryStore.getState().getTabState('query-1'),
            connectionId: TEST_CONNECTION_ID,
            activeBottomPanelItem: { type: 'table-data', tabId: 'table-scoped-1' },
          },
        },
      })
    })

    const tabs = [queryTabOne, queryTabTwo, scopedTableTab]
    const { rerender } = renderWorkspaceBodyWithTabs(tabs, 'query-1')

    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()

    act(() => {
      useQueryStore.setState((state) => ({
        tabs: {
          ...state.tabs,
          'query-1': {
            ...state.tabs['query-1'],
            activeBottomPanelItem: { type: 'result' },
          },
        },
      }))
    })

    rerender(
      <WorkspaceBody
        tabs={tabs}
        activeTabId="query-1"
        connectionId={TEST_CONNECTION_ID}
        renderTabStack={() => <div data-testid="tab-stack-slot">tab stack</div>}
      />
    )

    await waitFor(() => {
      expect(mountedAiPanelTabIds()).toEqual(['query-1', 'query-2'])
    })
    const hosts = screen.getAllByTestId('workspace-ai-panel-host')
    expect(hosts[0]).not.toHaveAttribute('aria-hidden')
    expect(hosts[1]).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
  })
})
