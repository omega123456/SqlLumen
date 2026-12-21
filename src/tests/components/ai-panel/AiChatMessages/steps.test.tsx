import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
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
  ANSWER_EVENT,
  ANSWER_THINKING,
  BETWEEN_STEPS_NAME,
  CURRENT_THINKING,
  EARLIER_THINKING,
  EXPECTED_FLAT_ROWS,
  EXPECTED_GROUP_HEADERS,
  EXPECTED_QUERY_ROWS,
  ANSWER_AFTER_READ_EVENTS,
  COMPLETED_SQL_HEADING,
  NOTICE_EVENT,
  NOTICE_TEXT,
  PENDING_NAME,
  PENDING_ROW_TEXT,
  REVIEWED_GROUP_NAME,
  TIMED_OUT_ROW_TEXT,
  TIMED_OUT_SQL_HEADING,
  FAILED_QUERY_EVENT,
  FINAL_ANSWER,
  FINAL_WAITING_EVENT,
  FINISHED_ANNOUNCEMENT,
  FINISHED_EVENT,
  FINISHED_HEADER,
  FINISHED_NAME,
  FLAT_CHAT,
  GROUPED_CHAT,
  INTERIM_TEXT,
  LIVE_AFTER_PROLOGUE_NAME,
  LIVE_CHAT,
  LIVE_GROUP,
  NEXT_CALL_EVENT,
  OPEN_GROUP_PREFERENCES,
  PROVISIONAL_TEXT,
  PROVISIONAL_TEXT_EVENT,
  READ_TIMED_OUT_EVENTS,
  REMOTE_CALL_FINISHED_EVENTS,
  REMOTE_CALL_STARTED_EVENT,
  REMOTE_LONG_RUNNING_ROW_TEXT,
  REMOTE_OPERATION_EVENT,
  REMOTE_OPERATION_ID,
  REMOTE_ROW_TEXT,
  REMOTE_RUNNING_NAME,
  REMOTE_STOP_NAME,
  REVIEWED_ANNOUNCEMENT,
  REVIEWED_CHAT,
  START_READ_REVIEW,
  RUNNING_NAME,
  THINKING_EVENT,
  WAITING_EVENT,
} from './AiChatMessages.steps.fixtures'

const CONNECTION_ID = 'conn-1'
const GROUP_TEST_ID = 'ai-steps-group'
const GROUP_TOGGLE_TEST_ID = 'ai-steps-toggle'
const SHOW_REASONING = 'Show reasoning'
const HIDE_REASONING = 'Hide reasoning'
const LONG_RUNNING_MS = 3000

function snapshotFor(chat: ChatSnapshot) {
  applySnapshot({ connectionId: CONNECTION_ID, snapshot: makeSessionSnapshot({ chats: [chat] }) })
}

function showLiveGroup() {
  snapshotFor(LIVE_CHAT)
  useAssistantStore.setState({ liveTurns: { [LIVE_CHAT.chat]: LIVE_GROUP } })
}

function lastRow(group: HTMLElement): HTMLElement {
  const rows = within(group).getAllByTestId('ai-tool-evidence')
  return rows[rows.length - 1]
}

beforeEach(resetAssistantStore)

describe('AiChatMessages step groups', () => {
  it('keeps two calls flat and groups three calls in one round, with reasoning behind one toggle', async () => {
    const user = userEvent.setup()
    const onSuggestionFill = vi.fn()
    const { rerender } = render(
      <AiChatMessages chat={FLAT_CHAT} onSuggestionFill={onSuggestionFill} />
    )
    const flatRows = await screen.findAllByTestId('ai-tool-evidence')
    expect(flatRows.map((row) => row.textContent)).toEqual(EXPECTED_FLAT_ROWS)
    expect(screen.queryByTestId(GROUP_TEST_ID)).not.toBeInTheDocument()

    rerender(<AiChatMessages chat={GROUPED_CHAT} onSuggestionFill={onSuggestionFill} />)
    const group = await screen.findByTestId(GROUP_TEST_ID)
    const header = within(group).getByRole('button', { name: FINISHED_NAME })
    expect(header.textContent).toBe(FINISHED_HEADER)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(within(group).getByRole('status')).toBeEmptyDOMElement()
    expect(screen.queryByTestId('ai-tool-evidence')).not.toBeInTheDocument()
    expect(group).toAppearBefore(screen.getByText(FINAL_ANSWER))

    await user.click(header)
    expect(within(group).getByText(INTERIM_TEXT)).toBeVisible()
    expect(within(group).queryByText(EARLIER_THINKING)).not.toBeInTheDocument()
    await user.click(within(group).getByRole('button', { name: SHOW_REASONING }))
    const reasoning = within(group).getByText(EARLIER_THINKING)
    expect(reasoning).toAppearBefore(within(group).getByText(EXPECTED_FLAT_ROWS[0]))
    await user.click(within(group).getByRole('button', { name: HIDE_REASONING }))
    expect(reasoning).not.toBeInTheDocument()

    await user.click(screen.getByTestId('thinking-block-header'))
    expect(screen.getByText(ANSWER_THINKING)).toBeVisible()
  })

  it('folds finished query reviews into one group with SQL toggles, keeps notices in order inside it and counts the turn-end calls as one round', async () => {
    const user = userEvent.setup()
    render(<AiChatMessages chat={REVIEWED_CHAT} onSuggestionFill={vi.fn()} />)

    const [group, turnEnd] = await screen.findAllByTestId(GROUP_TEST_ID)
    const headers = screen.getAllByTestId(GROUP_TOGGLE_TEST_ID)
    expect(headers.map((header) => header.textContent)).toEqual(EXPECTED_GROUP_HEADERS)
    expect(headers[0]).toHaveAccessibleName(REVIEWED_GROUP_NAME)
    expect(screen.queryByTestId('ai-query-review')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-hook-notice')).not.toBeInTheDocument()
    const answer = screen.getByText(FINAL_ANSWER)
    expect(group).toAppearBefore(answer)
    expect(answer).toAppearBefore(turnEnd)
    expect(turnEnd).toAppearBefore(screen.getByTestId('ai-read-summary'))

    await user.click(headers[0])
    const rows = within(group).getAllByTestId('ai-query-step')
    expect(rows.map((row) => row.textContent)).toEqual(EXPECTED_QUERY_ROWS)
    const notice = within(group).getByTestId('ai-hook-notice')
    expect(notice).toHaveTextContent(NOTICE_TEXT)
    expect(rows[0]).toAppearBefore(notice)
    expect(notice).toAppearBefore(rows[1])
    await user.click(within(group).getByRole('button', { name: 'Show SQL for shop.deliveries' }))
    const block = within(group).getByTestId('ai-query-step-sql')
    expect(block).toHaveTextContent(COMPLETED_SQL_HEADING)
    expect(within(block).getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '1. string failed'
    )
    const hideOne = within(group).getByRole('button', { name: 'Hide SQL for shop.deliveries' })
    expect(hideOne).toHaveAttribute('aria-expanded', 'true')

    await user.click(within(group).getByRole('button', { name: 'Show all SQL (3)' }))
    const blocks = within(group).getAllByTestId('ai-query-step-sql')
    expect(blocks[1]).toHaveTextContent(TIMED_OUT_SQL_HEADING)
    expect(blocks[2]).toHaveTextContent('Completed · 3 rows · 74 s of 5 min')
    const hideAll = within(group).getByRole('button', { name: 'Hide all SQL' })
    expect(hideAll).toHaveAttribute('aria-expanded', 'true')
    await user.click(hideAll)
    expect(within(group).queryByTestId('ai-query-step-sql')).not.toBeInTheDocument()
  })

  it('shows running and thinking headlines, and folds interim prose in when that round starts a tool', async () => {
    showLiveGroup()
    render(<AiChatMessages chat={LIVE_CHAT} onSuggestionFill={vi.fn()} />)

    const group = await screen.findByTestId(GROUP_TEST_ID)
    const header = within(group).getByRole('button', { name: RUNNING_NAME })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(header).toHaveAttribute('aria-live', 'off')
    expect(within(group).getByText(EARLIER_THINKING)).toBeVisible()

    act(() => [FAILED_QUERY_EVENT, NOTICE_EVENT, WAITING_EVENT].forEach(applyAssistantEvent))
    expect(header).toHaveAccessibleName(BETWEEN_STEPS_NAME)
    expect(screen.queryByTestId('ai-turn-waiting')).not.toBeInTheDocument()
    expect(within(group).queryByText(EARLIER_THINKING)).not.toBeInTheDocument()

    act(() => applyAssistantEvent(THINKING_EVENT))
    const currentThinking = within(group).getByText(CURRENT_THINKING)
    expect(currentThinking).toContainElement(screen.getByTestId('ai-streaming-cursor'))
    const notice = within(group).getByTestId('ai-hook-notice')
    expect(lastRow(group)).toAppearBefore(notice)
    expect(notice).toAppearBefore(currentThinking)
    act(() => applyAssistantEvent(PROVISIONAL_TEXT_EVENT))
    expect(group).toAppearBefore(screen.getByText(PROVISIONAL_TEXT))
    expect(within(group).getByRole('status')).toBeEmptyDOMElement()
    act(() => applyAssistantEvent(NEXT_CALL_EVENT))
    expect(header).toHaveAccessibleName(LIVE_AFTER_PROLOGUE_NAME)
    expect(within(group).getByText(PROVISIONAL_TEXT)).toBeVisible()
    expect(screen.queryByTestId('ai-streaming-cursor')).not.toBeInTheDocument()
  })

  it('collapses for the answer, restores focus, and announces the failure once across commit', async () => {
    const user = userEvent.setup()
    showLiveGroup()
    const onSuggestionFill = vi.fn()
    const { rerender } = render(
      <AiChatMessages chat={LIVE_CHAT} onSuggestionFill={onSuggestionFill} />
    )
    const group = await screen.findByTestId(GROUP_TEST_ID)
    const header = within(group).getByRole('button', { name: RUNNING_NAME })
    const memoryToggle = within(group).getByTestId('ai-memory-write-toggle')
    await user.click(memoryToggle)
    expect(memoryToggle).toHaveFocus()

    act(() => [FAILED_QUERY_EVENT, FINAL_WAITING_EVENT, ANSWER_EVENT].forEach(applyAssistantEvent))
    expect(header).toHaveFocus()
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText(FINAL_ANSWER)).toBeVisible()
    const status = within(group).getByRole('status')
    expect(status.textContent).toBe(FINISHED_ANNOUNCEMENT)

    act(() => {
      applyAssistantEvent(FINISHED_EVENT)
      snapshotFor(GROUPED_CHAT)
      rerender(<AiChatMessages chat={GROUPED_CHAT} onSuggestionFill={onSuggestionFill} />)
    })
    expect(screen.getByRole('button', { name: FINISHED_NAME })).toBe(header)
    expect(header).toHaveFocus()
    expect(screen.getByText(FINISHED_ANNOUNCEMENT)).toBe(status)
  })

  it('pins a pending review under the collapsed header, turns it into a row when it finishes and announces failures once settled', async () => {
    const user = userEvent.setup()
    showLiveGroup()
    render(<AiChatMessages chat={LIVE_CHAT} onSuggestionFill={vi.fn()} />)

    const group = await screen.findByTestId(GROUP_TEST_ID)
    const header = within(group).getByRole('button', { name: RUNNING_NAME })
    const status = within(group).getByRole('status')
    act(() => [FAILED_QUERY_EVENT, ...START_READ_REVIEW].forEach(applyAssistantEvent))
    expect(header).toHaveAccessibleName(PENDING_NAME)
    expect(within(group).getByTestId('ai-query-step')).toHaveTextContent(PENDING_ROW_TEXT)
    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    const pinned = within(group).getByTestId('ai-steps-pinned')
    expect(within(pinned).getByTestId('ai-approve-once')).toBeVisible()
    expect(status).toBeEmptyDOMElement()

    act(() => READ_TIMED_OUT_EVENTS.forEach(applyAssistantEvent))
    expect(within(group).queryByTestId('ai-steps-pinned')).not.toBeInTheDocument()
    await user.click(header)
    expect(within(group).getByTestId('ai-query-step').textContent).toBe(TIMED_OUT_ROW_TEXT)
    expect(status).toBeEmptyDOMElement()

    act(() => ANSWER_AFTER_READ_EVENTS.forEach(applyAssistantEvent))
    expect(status.textContent).toBe(REVIEWED_ANNOUNCEMENT)
  })

  it('keeps the live group open around a running remote call and hands focus to its header when the call ends', async () => {
    showLiveGroup()
    render(<AiChatMessages chat={LIVE_CHAT} onSuggestionFill={vi.fn()} />)
    const group = await screen.findByTestId(GROUP_TEST_ID)

    act(() => [FAILED_QUERY_EVENT, REMOTE_OPERATION_EVENT].forEach(applyAssistantEvent))
    expect(lastRow(group).textContent).toBe(REMOTE_ROW_TEXT)

    act(() => {
      useAssistantStore.setState({
        operationsSince: {
          [REMOTE_OPERATION_ID]: { state: 'running', since: Date.now() - LONG_RUNNING_MS },
        },
      })
      applyAssistantEvent(REMOTE_CALL_STARTED_EVENT)
    })
    expect(screen.getAllByTestId(GROUP_TEST_ID)).toEqual([group])
    const header = within(group).getByRole('button', { name: REMOTE_RUNNING_NAME })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(lastRow(group).textContent).toBe(REMOTE_LONG_RUNNING_ROW_TEXT)
    expect(lastRow(group)).toHaveAttribute('data-operation-state', 'running')
    expect(screen.queryByTestId('ai-query-review')).not.toBeInTheDocument()

    const stop = within(group).getByRole('button', { name: REMOTE_STOP_NAME })
    act(() => stop.focus())
    act(() => REMOTE_CALL_FINISHED_EVENTS.forEach(applyAssistantEvent))
    await waitFor(() => expect(header).toHaveFocus())
    expect(stop).not.toBeInTheDocument()
  })

  it('keeps explicit disclosure choices through commit and reopening the chat, then prunes compacted groups', async () => {
    const user = userEvent.setup()
    showLiveGroup()
    const onSuggestionFill = vi.fn()
    const { rerender, unmount } = render(
      <AiChatMessages chat={LIVE_CHAT} onSuggestionFill={onSuggestionFill} />
    )
    const header = await screen.findByRole('button', { name: RUNNING_NAME })
    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    await user.click(header)

    act(() => {
      snapshotFor(GROUPED_CHAT)
      rerender(<AiChatMessages chat={GROUPED_CHAT} onSuggestionFill={onSuggestionFill} />)
    })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(FINISHED_ANNOUNCEMENT)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: SHOW_REASONING }))
    expect(useAssistantStore.getState().stepGroups[GROUPED_CHAT.chat]).toEqual(
      OPEN_GROUP_PREFERENCES
    )
    unmount()

    render(<AiChatMessages chat={GROUPED_CHAT} onSuggestionFill={onSuggestionFill} />)
    const reasoningToggle = await screen.findByRole('button', { name: HIDE_REASONING })
    expect(reasoningToggle).toHaveAttribute('aria-expanded', 'true')
    act(() => snapshotFor(LIVE_CHAT))
    expect(useAssistantStore.getState().stepGroups).toEqual({})
  })
})
