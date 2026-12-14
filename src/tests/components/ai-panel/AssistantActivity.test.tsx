import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  AssistantActivity,
  AssistantActivityStatusEntry,
} from '../../../components/ai-panel/AssistantActivity'
import { DialogShell } from '../../../components/dialogs/DialogShell'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import { useConnectionStore } from '../../../stores/connection-store'
import { ipc } from '../../ipc-mock'
import { ACTIVITY_FEED, FIRST_CHAT, TEST_CONN, TWO_CHAT_SESSION } from './assistant.fixtures'

beforeEach(() => {
  resetAssistantStore()
  ipc.override('assistant_activity', () => ACTIVITY_FEED)
  ipc.override('assistant_session_snapshot', () => TWO_CHAT_SESSION)
})

describe('AssistantActivity', () => {
  it('opens full-height activity from the status entry, navigates to originating chat and closes on Escape', async () => {
    const user = userEvent.setup()
    const switchTab = vi.spyOn(useConnectionStore.getState(), 'switchTab')
    applySnapshot({ connectionId: TEST_CONN, snapshot: TWO_CHAT_SESSION })

    render(
      <>
        <AssistantActivityStatusEntry />
        <AssistantActivity />
      </>
    )

    const statusEntry = screen.getByTestId('status-bar-assistant-activity')
    expect(statusEntry).toHaveTextContent('0 running')

    await user.click(statusEntry)
    await waitFor(() => {
      expect(screen.getByTestId('ai-activity-panel')).toBeInTheDocument()
      expect(screen.getByTestId('ai-activity-item')).toBeInTheDocument()
    })
    expect(screen.getByTestId('ai-activity-panel')).toHaveTextContent('1 running · 1 pending')

    await user.click(screen.getByRole('button', { name: `Review in chat ${FIRST_CHAT.title}` }))
    await waitFor(() => {
      expect(switchTab).toHaveBeenCalledWith(TEST_CONN)
      expect(screen.queryByTestId('ai-activity-panel')).not.toBeInTheDocument()
    })

    await user.click(statusEntry)
    await waitFor(() => {
      expect(screen.getByTestId('ai-activity-panel')).toBeInTheDocument()
    })
    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('ai-activity-panel')).not.toBeInTheDocument()

    switchTab.mockRestore()
  })

  it('displays activity errors in an InfoBar with Dismiss when loading fails', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_activity', () => {
      throw new Error('Activity unavailable')
    })

    render(
      <>
        <AssistantActivityStatusEntry />
        <AssistantActivity />
      </>
    )

    await user.click(screen.getByTestId('status-bar-assistant-activity'))
    await waitFor(() => {
      expect(screen.getByText('Activity unavailable')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(useAssistantStore.getState().activityError).toBeNull()
  })

  it('keeps Activity open on Escape while a modal dialog or prevented handler handles Escape', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_activity', () => ({ ...ACTIVITY_FEED, pendingApprovals: [] }))

    function ActivityWithModal() {
      const [modalOpen, setModalOpen] = useState(true)
      return (
        <>
          <AssistantActivityStatusEntry />
          <AssistantActivity />
          <DialogShell
            isOpen={modalOpen}
            onClose={() => setModalOpen(false)}
            ariaLabel="Settings"
            testId="settings-modal"
          >
            <p>Settings content</p>
          </DialogShell>
        </>
      )
    }

    render(<ActivityWithModal />)

    await user.click(screen.getByTestId('status-bar-assistant-activity'))
    await waitFor(() => {
      expect(screen.getByTestId('ai-activity-panel')).toBeInTheDocument()
      expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
        '1. string failed'
      )
    })

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByTestId('settings-modal')).not.toBeInTheDocument()
    })
    expect(screen.getByTestId('ai-activity-panel')).toBeInTheDocument()

    const preventEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault()
    }
    document.addEventListener('keydown', preventEscape)
    fireEvent.keyDown(document, { key: 'Escape' })
    document.removeEventListener('keydown', preventEscape)
    expect(screen.getByTestId('ai-activity-panel')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('ai-activity-panel')).not.toBeInTheDocument()
  })
})
