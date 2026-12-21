import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { secondsToMilliseconds } from 'date-fns'
import type { ActivitySnapshot, OperationSnapshot } from '../../../lib/ai-commands'
import { AssistantActivity } from '../../../components/ai-panel/AssistantActivity'
import { AssistantActivityStatusEntry } from '../../../components/ai-panel/activity/ActivityTrigger'
import { Button } from '../../../components/common/Button'
import { DialogShell } from '../../../components/dialogs/DialogShell'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import { useConnectionStore } from '../../../stores/connection-store'
import { createDeferred } from '../../helpers/assertion-utils'
import { hasFrontendLog, ipc } from '../../ipc-mock'
import { EXTENSION_REASON, FIRST_CHAT, TEST_CONN, TWO_CHAT_SESSION } from './assistant.fixtures'
import {
  APPROVAL_ONLY_FEED,
  COLLAPSED_STATEMENT,
  EMPTY_FEED,
  EXPECTED_RIGHT_INSET,
  EXPECTED_TICKED_STATUS,
  RESIZED_VIEWPORT_WIDTH,
  EXPECTED_APPROVE_PAYLOAD,
  EXPECTED_BOUND_VALUES,
  EXPECTED_CONNECTION_LABEL,
  EXPECTED_DEADLINE_BARS,
  EXPECTED_LIMITS,
  EXPECTED_PROGRESS_STATUSES,
  EXPECTED_STOP_LABELS,
  FROZEN_NOW,
  NEAR_DEADLINE_OPERATION_ID,
  OLDEST_FIRST_ORDER,
  RESTARTED_READ_LAST_ORDER,
  ALL_ROWS_LEAVING,
  PROGRESS_OPERATIONS,
  PROGRESS_STARTED_SECONDS_AGO,
  RUNNING_ONLY_FEED,
  TWO_CONNECTION_DIRECTORY,
} from './AssistantActivity.fixtures'

beforeEach(() => {
  resetAssistantStore()
  ipc.override('assistant_activity', () => APPROVAL_ONLY_FEED)
  ipc.override('assistant_session_snapshot', () => TWO_CHAT_SESSION)
})

const INITIAL_VIEWPORT_WIDTH = window.innerWidth

afterEach(() => {
  vi.useRealTimers()
  window.innerWidth = INITIAL_VIEWPORT_WIDTH
})

function renderActivity() {
  return render(
    <>
      <Button data-testid="outside">Outside</Button>
      <AssistantActivityStatusEntry />
      <AssistantActivity />
    </>
  )
}

function trigger(): HTMLElement {
  return screen.getByTestId('status-bar-assistant-activity')
}

function flyout(): HTMLElement | null {
  return screen.queryByTestId('ai-activity-panel')
}

async function openFlyout(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(trigger())
  return screen.findByRole('region', { name: 'Assistant activity' })
}

function startedAt(operation: OperationSnapshot) {
  const secondsAgo = PROGRESS_STARTED_SECONDS_AGO[operation.operationId]
  return { state: operation.state.state, since: FROZEN_NOW - secondsToMilliseconds(secondsAgo) }
}

function showProgress(operations: OperationSnapshot[]): void {
  act(() => {
    useAssistantStore.setState((state) => ({
      directory: TWO_CONNECTION_DIRECTORY,
      operations: Object.fromEntries(operations.map((item) => [item.operationId, item])),
      operationsSince: Object.fromEntries(
        operations.map((item) => [item.operationId, startedAt(item)])
      ),
      activityFeed: { ...state.activityFeed, loaded: true },
      pane: { ...state.pane, activityOpen: true },
    }))
  })
}

function textsOf(elements: HTMLElement[]): Array<string | null> {
  return elements.map((element) => element.textContent)
}

describe('AssistantActivity', () => {
  it('checks activity on open, focuses the heading and reviews and approves an approval row', async () => {
    const user = userEvent.setup()
    const feed = createDeferred<ActivitySnapshot>()
    ipc.override('assistant_activity', () => feed.promise)
    renderActivity()
    expect(trigger()).toHaveAccessibleName('Assistant activity: No activity')

    const panel = await openFlyout(user)
    expect(within(panel).getByTestId('ai-activity-notice')).toHaveTextContent('Checking activity…')
    expect(screen.getByRole('heading', { name: 'Assistant activity' })).toHaveFocus()
    expect(trigger()).toHaveAttribute('aria-expanded', 'true')

    await act(async () => feed.resolve(APPROVAL_ONLY_FEED))
    const needsYou = await screen.findByRole('region', { name: 'Needs you' })
    expect(trigger()).toHaveAccessibleName('Assistant activity: 1 needs approval')
    expect(within(needsYou).getByTestId('ai-activity-status')).toHaveTextContent(
      'Needs your approval'
    )
    expect(screen.queryByText(EXPECTED_LIMITS)).not.toBeInTheDocument()
    const sql = within(needsYou).getByTestId('ai-review-sql')
    expect(sql.textContent).toBe(COLLAPSED_STATEMENT)
    expect(within(needsYou).getByText(`Reason: ${EXTENSION_REASON}`)).toAppearBefore(sql)

    await user.click(within(needsYou).getByRole('button', { name: 'Show full SQL' }))
    expect(within(needsYou).getByText(EXPECTED_LIMITS)).toBeInTheDocument()
    expect(within(needsYou).getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      EXPECTED_BOUND_VALUES
    )

    await user.click(within(needsYou).getByRole('button', { name: 'Allow 5 min once' }))
    expect(ipc.payloads('assistant_decide_approval')).toEqual(EXPECTED_APPROVE_PAYLOAD)

    ipc.override('assistant_decide_approval', () => {
      throw new Error('Stale approval')
    })
    await user.click(within(needsYou).getByTestId('ai-reject'))
    expect(await within(needsYou).findByText('Stale approval')).toBeInTheDocument()
  })

  it('closes on an outside click, a second trigger click, Escape and Tab out, and keeps approvals pending', async () => {
    const user = userEvent.setup()
    renderActivity()

    await openFlyout(user)
    await user.click(screen.getByTestId('outside'))
    expect(flyout()).not.toBeInTheDocument()
    expect(screen.getByTestId('outside')).toHaveFocus()
    expect(trigger()).toHaveAccessibleName('Assistant activity: 1 needs approval')

    await openFlyout(user)
    await user.click(trigger())
    expect(flyout()).not.toBeInTheDocument()

    await openFlyout(user)
    await user.keyboard('{Escape}')
    expect(flyout()).not.toBeInTheDocument()
    expect(trigger()).toHaveFocus()

    await openFlyout(user)
    await user.click(screen.getByRole('button', { name: 'Close assistant activity' }))
    expect(flyout()).not.toBeInTheDocument()
    expect(trigger()).toHaveFocus()

    const panel = await openFlyout(user)
    await user.click(within(panel).getByTestId('ai-reject'))
    expect(flyout()).toBeInTheDocument()
    await user.tab()
    expect(flyout()).not.toBeInTheDocument()
  })

  it('keeps the flyout open while a modal dialog or a prevented handler takes Escape', async () => {
    const user = userEvent.setup()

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
    await openFlyout(user)

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByTestId('settings-modal')).not.toBeInTheDocument()
    })
    expect(flyout()).toBeInTheDocument()

    const preventEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault()
    }
    document.addEventListener('keydown', preventEscape)
    fireEvent.keyDown(document, { key: 'Escape' })
    document.removeEventListener('keydown', preventEscape)
    expect(flyout()).toBeInTheDocument()
  })

  it('opens the chat from a row title and asks its composer for focus', async () => {
    const user = userEvent.setup()
    const switchTab = vi.spyOn(useConnectionStore.getState(), 'switchTab')
    applySnapshot({ connectionId: TEST_CONN, snapshot: TWO_CHAT_SESSION })
    renderActivity()

    const panel = await openFlyout(user)
    await user.click(
      await within(panel).findByRole('button', { name: `Open chat ${FIRST_CHAT.title}` })
    )

    await waitFor(() => {
      expect(useAssistantStore.getState().pane.composerFocusConnection).toBe(TEST_CONN)
    })
    expect(switchTab).toHaveBeenCalledWith(TEST_CONN)
    expect(flyout()).not.toBeInTheDocument()
    switchTab.mockRestore()
  })

  it('shows a load failure with Retry and Dismiss, then the empty state', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_activity', () => {
      throw new Error('Activity unavailable')
    })
    renderActivity()

    const panel = await openFlyout(user)
    expect(await within(panel).findByText('Activity unavailable')).toBeInTheDocument()

    ipc.override('assistant_activity', () => EMPTY_FEED)
    await user.click(within(panel).getByRole('button', { name: 'Retry' }))
    await waitFor(() => {
      expect(within(panel).queryByText('Activity unavailable')).not.toBeInTheDocument()
    })
    expect(within(panel).getByTestId('ai-activity-notice')).toHaveTextContent(
      'No assistant work is waiting or running.'
    )

    ipc.override('assistant_activity', () => {
      throw new Error('Activity unavailable')
    })
    await user.click(trigger())
    await openFlyout(user)
    await user.click(await screen.findByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Activity unavailable')).not.toBeInTheDocument()
  })

  it('shows each in-progress state with its timing, action and deadline bar', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    vi.setSystemTime(FROZEN_NOW)
    renderActivity()
    showProgress(PROGRESS_OPERATIONS)

    const inProgress = screen.getByRole('region', { name: 'In progress' })
    expect(textsOf(within(inProgress).getAllByTestId('ai-activity-status'))).toEqual(
      EXPECTED_PROGRESS_STATUSES
    )
    expect(textsOf(within(inProgress).getAllByTestId('ai-stop-operation'))).toEqual(
      EXPECTED_STOP_LABELS
    )
    const bars = within(inProgress).getAllByRole('progressbar')
    expect(
      bars.map((bar) => ({
        near: bar.getAttribute('data-near-deadline'),
        value: bar.getAttribute('aria-valuenow'),
      }))
    ).toEqual(EXPECTED_DEADLINE_BARS)
    expect(within(inProgress).getByText(EXPECTED_CONNECTION_LABEL)).toBeInTheDocument()
    expect(trigger()).toHaveAccessibleName('Assistant activity: 1 stop failed, 4 running, 2 queued')

    act(() => {
      vi.advanceTimersByTime(secondsToMilliseconds(1))
    })
    expect(within(inProgress).getAllByTestId('ai-activity-status')[0]).toHaveTextContent(
      EXPECTED_TICKED_STATUS
    )

    act(() => {
      window.innerWidth = RESIZED_VIEWPORT_WIDTH
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByTestId('ai-activity-panel').style.right).toBe(EXPECTED_RIGHT_INSET)
  })

  it('stops a read, shows a failed stop on its row and expands its SQL', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_activity', () => RUNNING_ONLY_FEED)
    ipc.override('assistant_stop_operation', () => {
      throw new Error('Stop RPC failed')
    })
    renderActivity()

    const panel = await openFlyout(user)
    const row = await within(panel).findByTestId('ai-activity-item')
    await user.click(within(row).getByTestId('ai-stop-operation'))
    expect(await within(row).findByText('Stop RPC failed')).toBeInTheDocument()

    await user.click(within(row).getByRole('button', { name: 'Show full SQL' }))
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('Clipboard denied')) },
    })
    await user.click(within(row).getByRole('button', { name: 'Copy SQL' }))
    await waitFor(() => {
      expect(
        hasFrontendLog({ level: 'error', messageFragment: 'Copying the reviewed SQL failed' })
      ).toBe(true)
    })
  })

  it('keeps row order while the pointer is inside and fades out finished rows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(FROZEN_NOW)
    renderActivity()
    const [running, stopFailed] = PROGRESS_OPERATIONS
    showProgress([running, stopFailed])
    const panel = screen.getByRole('region', { name: 'Assistant activity' })
    const rowOrder = () => textsOf(within(panel).getAllByTestId('ai-stop-operation'))
    expect(rowOrder()).toEqual(OLDEST_FIRST_ORDER)

    fireEvent.pointerEnter(panel)
    act(() => {
      useAssistantStore.setState((state) => ({
        operationsSince: {
          ...state.operationsSince,
          [NEAR_DEADLINE_OPERATION_ID]: { state: 'running', since: FROZEN_NOW },
        },
      }))
    })
    expect(rowOrder()).toEqual(OLDEST_FIRST_ORDER)

    fireEvent.pointerLeave(panel)
    expect(rowOrder()).toEqual(OLDEST_FIRST_ORDER)
    act(() => {
      screen.getByRole('heading', { name: 'Assistant activity' }).blur()
    })
    expect(rowOrder()).toEqual(RESTARTED_READ_LAST_ORDER)

    act(() => {
      useAssistantStore.setState({ operations: {} })
    })
    const leaving = within(panel)
      .getAllByTestId('ai-activity-item')
      .map((row) => row.dataset.leaving)
    expect(leaving).toEqual(ALL_ROWS_LEAVING)
    await waitFor(() => {
      expect(within(panel).queryByTestId('ai-activity-item')).not.toBeInTheDocument()
    })
  })
})
