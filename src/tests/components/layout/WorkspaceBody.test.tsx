import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkspaceBody } from '../../../components/layout/WorkspaceBody'
import { WORKSPACE_LAYOUT_EVENT } from '../../../lib/workspace-layout-events'
import { resetAssistantStore, setDraft, useAssistantStore } from '../../../stores/ai-store/sessions'
import { isPaneOpen, setPaneOpen } from '../../../stores/ai-store/activity'
import { useQueryStore } from '../../../stores/query-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { ipc } from '../../ipc-mock'
import { makeSessionSnapshot, seedConnectionSession } from '../../helpers/ai-test-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { queryTab, tableTab } from '../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

const queryTabOne = queryTab('query-1', 'Query 1')
const queryTabTwo = queryTab('query-2', 'Query 2')
const usersTableTab = tableTab('table-1', { databaseName: 'app' })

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

beforeEach(() => {
  const snapshot = makeSessionSnapshot({
    session: `session-${TEST_CONNECTION_ID}`,
    info: { connectionId: TEST_CONNECTION_ID, profileId: 'prof-1', label: 'Commerce' },
  })
  ipc.override('assistant_session_snapshot', () => snapshot)
  act(() => {
    resetAssistantStore()
    seedConnectionSession(TEST_CONNECTION_ID, snapshot)
    setPaneOpen(TEST_CONNECTION_ID, true)
    useQueryStore.setState({ tabs: {} })
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': 'http://localhost:11434/v1',
        'ai.model': 'qwen3',
      })
    )
  })
})

describe('WorkspaceBody', () => {
  it('renders the tab stack, connection-level AI rail and AI panel across query and non-query tabs', async () => {
    const { rerender } = renderWorkspaceBody('query-1')
    expect(screen.getByTestId('tab-stack-slot')).toBeInTheDocument()
    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('ai-panel')).toBeInTheDocument()
    })

    rerender(
      <WorkspaceBody
        tabs={[queryTabOne, queryTabTwo, usersTableTab]}
        activeTabId="table-1"
        connectionId={TEST_CONNECTION_ID}
        renderTabStack={() => <div data-testid="tab-stack-slot">tab stack</div>}
      />
    )

    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    expect(screen.getByTestId('ai-panel')).toBeInTheDocument()
    expect(isPaneOpen(useAssistantStore.getState(), TEST_CONNECTION_ID)).toBe(true)
  })

  it('shows the AI rail and panel once AI is enabled after mount', async () => {
    act(() => {
      useSettingsStore.setState({ settings: settingsWith({ 'ai.enabled': 'false' }) })
    })
    renderWorkspaceBody('table-1')
    expect(screen.queryByTestId('ai-workspace-rail')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-panel')).not.toBeInTheDocument()

    act(() => {
      useSettingsStore.setState({
        settings: settingsWith({
          'ai.enabled': 'true',
          'ai.endpoint': 'http://localhost:11434/v1',
          'ai.model': 'qwen3',
        }),
      })
    })

    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('ai-panel')).toBeInTheDocument()
    })
  })

  it('toggles the pane from the rail and returns focus to the trigger when closed', async () => {
    const user = userEvent.setup()
    renderWorkspaceBody('query-1')
    await waitFor(() => {
      expect(screen.getByTestId('ai-panel')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Close AI assistant' }))

    expect(isPaneOpen(useAssistantStore.getState(), TEST_CONNECTION_ID)).toBe(false)
    expect(screen.getByTestId('ai-sidebar-expand')).toHaveFocus()

    await user.click(screen.getByTestId('ai-sidebar-expand'))
    await waitFor(() => {
      expect(screen.getByTestId('ai-panel')).toBeInTheDocument()
    })
  })

  it('dispatches workspace layout resize events when the pane opens or closes', async () => {
    const listener = vi.fn()
    window.addEventListener(WORKSPACE_LAYOUT_EVENT, listener)
    try {
      renderWorkspaceBody('query-1')
      await waitFor(() => {
        expect(screen.getByTestId('ai-panel')).toBeInTheDocument()
      })
      expect(listener).toHaveBeenCalled()
    } finally {
      window.removeEventListener(WORKSPACE_LAYOUT_EVENT, listener)
    }
  })

  it('preserves the selected chat and draft across split and drawer dismissal', async () => {
    act(() => {
      setDraft(TEST_CONNECTION_ID, 'Keep my draft')
    })
    renderWorkspaceBody('query-1')
    await waitFor(() => {
      expect(screen.getByTestId('ai-chat-textarea')).toHaveValue('Keep my draft')
    })

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Close AI assistant' }))
    await user.click(screen.getByTestId('ai-sidebar-expand'))

    await waitFor(() => {
      expect(screen.getByTestId('ai-chat-textarea')).toHaveValue('Keep my draft')
    })
  })
})
