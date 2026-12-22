import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatMessages } from '../../../../components/ai-panel/AiChatMessages'
import { applyAssistantEvent } from '../../../../stores/ai-store/events'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../../stores/ai-store/sessions'
import type { ChatSnapshot } from '../../../../types/assistant'
import { makeSessionSnapshot } from '../../../helpers/ai-test-utils'
import {
  EARLIER_STEPS,
  LATEST_LONG_RUN_ROWS,
  LONG_LIVE_RUN,
  LONG_RUN_ROWS,
} from './AiChatMessages.long-run.fixtures'
import {
  ANSWER_AFTER_READ_EVENTS,
  ANSWER_EVENT,
  ANSWER_THINKING,
  CURRENT_THINKING,
  EARLIER_THINKING,
  FAILED_QUERY_EVENT,
  FAILURE_REASON,
  FINAL_ANSWER,
  FINAL_WAITING_EVENT,
  FINISHED_ANNOUNCEMENT,
  FINISHED_EVENT,
  FINISHED_REMOTE_ROW,
  FLAT_CHAT,
  FLAT_ROWS,
  GROUPED_CHAT,
  INTERIM_TEXT,
  LIVE_CHAT,
  LIVE_GROUP,
  NEXT_CALL_EVENT,
  NOTICE_EVENT,
  NOTICE_TEXT,
  OPEN_GROUP_PREFERENCES,
  PENDING_ROW,
  PROVISIONAL_TEXT,
  PROVISIONAL_TEXT_EVENT,
  READ_STARTED_EVENTS,
  READ_TIMED_OUT_EVENTS,
  REMOTE_CALL_FINISHED_EVENTS,
  REMOTE_CALL_STARTED_EVENT,
  REMOTE_OPERATION_EVENT,
  REVIEWED_ANNOUNCEMENT,
  REVIEWED_CHAT,
  REVIEWED_ROWS,
  RUNNING_REMOTE_ROW,
  START_READ_REVIEW,
  SUMMARY,
  THINKING_EVENT,
  TIMED_OUT_REASON,
  TIMED_OUT_ROW,
  TURN_END_ROWS,
  WAITING_EVENT,
} from './AiChatMessages.steps.fixtures'

const CONNECTION_ID = 'conn-1'
const HOME = <p>Home</p>

function snapshotFor(chat: ChatSnapshot) {
  applySnapshot({ connectionId: CONNECTION_ID, snapshot: makeSessionSnapshot({ chats: [chat] }) })
}

function showLiveGroup() {
  snapshotFor(LIVE_CHAT)
  useAssistantStore.setState({ liveTurns: { [LIVE_CHAT.chat]: LIVE_GROUP } })
}

function summaryLine(): HTMLElement {
  return screen.getByTestId('ai-steps-toggle')
}

function rowTexts(container: HTMLElement): (string | undefined)[] {
  return within(container)
    .getAllByTestId('ai-tool-evidence')
    .map((row) => row.textContent?.trim())
}

function lastRow(): HTMLElement {
  const rows = screen.getAllByTestId('ai-tool-evidence')
  return rows[rows.length - 1]
}

beforeEach(resetAssistantStore)

describe('AiChatMessages step lists', () => {
  it('gives every turn one summary line and opens its rows, failure reasons and reasoning in place', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<AiChatMessages chat={FLAT_CHAT} home={HOME} />)
    expect(summaryLine().textContent).toBe(SUMMARY.flat)
    await user.click(summaryLine())
    expect(rowTexts(screen.getByTestId('ai-step-list'))).toEqual(FLAT_ROWS)
    await user.click(summaryLine())

    rerender(<AiChatMessages chat={GROUPED_CHAT} home={HOME} />)
    expect(summaryLine().textContent).toBe(SUMMARY.finished)
    expect(summaryLine()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByTestId('ai-tool-evidence')).not.toBeInTheDocument()
    expect(summaryLine()).toAppearBefore(screen.getByText(FINAL_ANSWER))

    await user.click(summaryLine())
    expect(screen.getByText(INTERIM_TEXT)).toBeVisible()
    const [earlier, closing] = screen.getAllByTestId('ai-thought')
    await user.click(within(earlier).getByRole('button', { expanded: false }))
    expect(within(earlier).getByText(EARLIER_THINKING, { selector: 'p' })).toBeVisible()
    expect(earlier).toAppearBefore(screen.getByText('the schema'))
    expect(closing).toHaveTextContent(ANSWER_THINKING)
    expect(screen.queryByText(FAILURE_REASON)).not.toBeInTheDocument()
    await user.click(within(lastRow()).getByRole('button'))
    expect(screen.getByText(FAILURE_REASON)).toBeVisible()
  })

  it('opens the SQL of finished reads, keeps notices in their round and lists end-of-turn memory changes after the answer', async () => {
    const user = userEvent.setup()
    render(<AiChatMessages chat={REVIEWED_CHAT} home={HOME} />)
    expect(summaryLine().textContent).toBe(SUMMARY.reviewed)
    expect(screen.queryByTestId('ai-hook-notice')).not.toBeInTheDocument()
    const turnEnd = screen.getByTestId('ai-step-list')
    expect(rowTexts(turnEnd)).toEqual(TURN_END_ROWS)
    expect(screen.getByText(FINAL_ANSWER)).toAppearBefore(turnEnd)

    await user.click(summaryLine())
    const [work] = screen.getAllByTestId('ai-step-list')
    expect(rowTexts(work)).toEqual(REVIEWED_ROWS)
    const notice = within(work).getByTestId('ai-hook-notice')
    expect(notice).toHaveTextContent(NOTICE_TEXT)
    const [firstRead, timedOutRead] = within(work).getAllByRole('button', { name: /^Read shop\./ })
    expect(firstRead).toAppearBefore(notice)
    expect(notice).toAppearBefore(timedOutRead)

    await user.click(firstRead)
    expect(firstRead).toHaveAttribute('aria-expanded', 'true')
    const sql = screen.getByTestId('ai-query-step-sql')
    expect(sql).toHaveTextContent('SELECT')
    expect(within(sql).getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '?1 failed string'
    )
    await user.click(firstRead)
    await user.click(timedOutRead)
    expect(screen.getByTestId('ai-query-step-sql')).toHaveTextContent(TIMED_OUT_REASON)
  })

  it('shows running and thinking headlines, and folds interim prose in when that round starts a tool', () => {
    showLiveGroup()
    render(<AiChatMessages chat={LIVE_CHAT} home={HOME} />)
    expect(summaryLine().textContent).toBe(SUMMARY.running)
    expect(summaryLine()).toHaveAttribute('aria-expanded', 'true')
    expect(summaryLine()).toHaveAttribute('aria-live', 'off')

    act(() => [FAILED_QUERY_EVENT, NOTICE_EVENT, WAITING_EVENT].forEach(applyAssistantEvent))
    expect(summaryLine().textContent).toBe(SUMMARY.betweenSteps)

    act(() => applyAssistantEvent(THINKING_EVENT))
    const currentThinking = screen.getByText(CURRENT_THINKING)
    expect(currentThinking).toContainElement(screen.getByTestId('ai-streaming-cursor'))
    const notice = screen.getByTestId('ai-hook-notice')
    expect(lastRow()).toAppearBefore(notice)
    expect(notice).toAppearBefore(currentThinking)
    act(() => applyAssistantEvent(PROVISIONAL_TEXT_EVENT))
    expect(screen.getByTestId('ai-message-assistant')).toHaveTextContent(PROVISIONAL_TEXT)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    act(() => applyAssistantEvent(NEXT_CALL_EVENT))
    expect(summaryLine().textContent).toBe(SUMMARY.afterPrologue)
    expect(screen.getByTestId('ai-step-list')).toHaveTextContent(PROVISIONAL_TEXT)
    expect(screen.queryByTestId('ai-message-assistant')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-streaming-cursor')).not.toBeInTheDocument()
  })

  it('collapses for the answer, restores focus, and announces the failure once across commit', async () => {
    const user = userEvent.setup()
    showLiveGroup()
    const { rerender } = render(<AiChatMessages chat={LIVE_CHAT} home={HOME} />)
    const header = summaryLine()
    const memoryRow = screen.getByRole('button', { name: 'Saved a connection memory' })
    await user.click(memoryRow)
    expect(memoryRow).toHaveFocus()

    act(() => [FAILED_QUERY_EVENT, FINAL_WAITING_EVENT, ANSWER_EVENT].forEach(applyAssistantEvent))
    expect(header).toHaveFocus()
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText(FINAL_ANSWER)).toBeVisible()
    const status = screen.getByRole('status')
    expect(status.textContent).toBe(FINISHED_ANNOUNCEMENT)

    act(() => {
      applyAssistantEvent(FINISHED_EVENT)
      snapshotFor(GROUPED_CHAT)
      rerender(<AiChatMessages chat={GROUPED_CHAT} home={HOME} />)
    })
    expect(summaryLine()).toBe(header)
    expect(header).toHaveFocus()
    expect(screen.getByText(FINISHED_ANNOUNCEMENT)).toBe(status)
  })

  it('pauses the summary line for a decision, shows the running SQL and the outcome in the row, and announces failures once settled', async () => {
    const user = userEvent.setup()
    showLiveGroup()
    render(<AiChatMessages chat={LIVE_CHAT} home={HOME} />)
    const status = screen.getByRole('status')

    act(() => [FAILED_QUERY_EVENT, ...START_READ_REVIEW].forEach(applyAssistantEvent))
    expect(summaryLine().textContent).toBe(SUMMARY.paused)
    expect(lastRow().textContent).toBe(PENDING_ROW)
    expect(within(lastRow()).queryByRole('button')).not.toBeInTheDocument()

    act(() => READ_STARTED_EVENTS.forEach(applyAssistantEvent))
    expect(lastRow().textContent).toBe('Read shop.deliveries running')
    await user.click(within(lastRow()).getByRole('button', { expanded: false }))
    expect(screen.getByTestId('ai-query-step-sql')).toHaveTextContent('SELECT')

    act(() => READ_TIMED_OUT_EVENTS.forEach(applyAssistantEvent))
    expect(lastRow()).toHaveTextContent(TIMED_OUT_ROW)
    expect(screen.getByTestId('ai-query-step-sql')).toHaveTextContent(TIMED_OUT_REASON)
    expect(status).toBeEmptyDOMElement()
    act(() => ANSWER_AFTER_READ_EVENTS.forEach(applyAssistantEvent))
    expect(status.textContent).toBe(REVIEWED_ANNOUNCEMENT)
  })

  it('keeps one live list open around a running remote call', () => {
    showLiveGroup()
    render(<AiChatMessages chat={LIVE_CHAT} home={HOME} />)
    act(() => [FAILED_QUERY_EVENT, REMOTE_OPERATION_EVENT].forEach(applyAssistantEvent))
    expect(lastRow().textContent).toBe(RUNNING_REMOTE_ROW)

    act(() => applyAssistantEvent(REMOTE_CALL_STARTED_EVENT))
    expect(summaryLine().textContent).toBe(SUMMARY.runningRemote)
    expect(summaryLine()).toHaveAttribute('aria-expanded', 'true')
    expect(lastRow().textContent).toBe(RUNNING_REMOTE_ROW)

    act(() => REMOTE_CALL_FINISHED_EVENTS.forEach(applyAssistantEvent))
    expect(lastRow().textContent?.trim()).toBe(FINISHED_REMOTE_ROW)
  })

  it('folds the older rows of a long live run and keeps focus in the list when they return', async () => {
    const user = userEvent.setup()
    snapshotFor(LIVE_CHAT)
    useAssistantStore.setState({ liveTurns: { [LIVE_CHAT.chat]: LONG_LIVE_RUN } })
    render(<AiChatMessages chat={LIVE_CHAT} home={HOME} />)
    const list = screen.getByTestId('ai-step-list')
    expect(rowTexts(list)).toEqual(LATEST_LONG_RUN_ROWS)
    await user.click(screen.getByRole('button', { name: EARLIER_STEPS }))
    expect(rowTexts(list)).toEqual(LONG_RUN_ROWS)
    expect(list).toHaveFocus()
  })

  it('keeps explicit disclosure choices through commit and reopening the chat, then prunes compacted groups', async () => {
    const user = userEvent.setup()
    showLiveGroup()
    const { rerender, unmount } = render(<AiChatMessages chat={LIVE_CHAT} home={HOME} />)
    await user.click(summaryLine())
    expect(summaryLine()).toHaveAttribute('aria-expanded', 'false')
    await user.click(summaryLine())
    await user.click(within(screen.getByTestId('ai-thought')).getByRole('button'))

    act(() => {
      snapshotFor(GROUPED_CHAT)
      rerender(<AiChatMessages chat={GROUPED_CHAT} home={HOME} />)
    })
    expect(summaryLine()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(FINISHED_ANNOUNCEMENT)).toBeInTheDocument()
    expect(useAssistantStore.getState().stepGroups[GROUPED_CHAT.chat]).toEqual(
      OPEN_GROUP_PREFERENCES
    )
    unmount()

    render(<AiChatMessages chat={GROUPED_CHAT} home={HOME} />)
    const [thought] = screen.getAllByTestId('ai-thought')
    expect(within(thought).getByRole('button')).toHaveAttribute('aria-expanded', 'true')
    act(() => snapshotFor(LIVE_CHAT))
    expect(useAssistantStore.getState().stepGroups).toEqual({})
  })
})
