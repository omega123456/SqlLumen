import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatMessages } from '../../../../components/ai-panel/AiChatMessages'
import { resetAssistantStore, useAssistantStore } from '../../../../stores/ai-store/sessions'
import { applyAssistantEvent } from '../../../../stores/ai-store/events'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { makeOperationMetrics } from '../../../helpers/ai-test-utils'
import {
  COMPACTED_CHAT,
  COMPACTED_LABELS,
  COMPACTED_MARKERS,
  OPEN_SUMMARY_MARKER,
  OPEN_TRIMMED_MARKER,
  OVERFLOW_SUMMARY_RECORD,
} from './AiChatMessages.compaction.fixtures'
import {
  ANSWER_TEXT,
  COMMITTED_CHAT,
  COMMITTED_HISTORY_CHAT,
  EARLIER_OPERATION,
  EMPTY_CHAT,
  FINISHED_ANSWER,
  HISTORY_ROWS,
  LIVE_READ_ROWS,
  LIVE_STREAMING_TURN,
  NEXT_ANSWER,
  NEXT_ROUND,
  NEXT_THOUGHT,
  PENDING_REVIEW,
  RESTORED_READS,
  REVIEW_FINISHED,
  REVIEW_OPERATION,
  REVIEW_RESOLVED,
  SETTLED_READ_ROW,
  STREAMING_CHAT,
  SUMMARISING_TURN,
  TURN_END_CHAT,
} from './AiChatMessages.fixtures'
import { REVIEWING_MEMORIES_TURN } from './AiChatMessages.steps.fixtures'
import {
  COMMITTED_RECALL_DETAILS,
  LIVE_RECALL_TURN,
  RECALLED_CHAT,
} from './AiChatMessages.memories.fixtures'
import {
  ASSISTANT_SKILL_BODY,
  FAILED_SKILL_ROW,
  INSTRUCTIONS_MARKER_TEXT,
  LIVE_SKILL_TURN,
  SKILL_BUBBLES,
  SKILL_CHAT,
  SKILL_SUMMARIES,
  USER_SKILL_BODY,
} from './AiChatMessages.skills.fixtures'

const HOME = <p data-testid="home">Home</p>

function textsOf(testId: string): (string | undefined)[] {
  return screen.getAllByTestId(testId).map((element) => element.textContent?.trim())
}

function showLiveReads() {
  useAssistantStore.setState({
    liveTurns: { [STREAMING_CHAT.chat]: LIVE_STREAMING_TURN },
    approvals: { [PENDING_REVIEW.approvalId]: PENDING_REVIEW },
    operations: { [REVIEW_OPERATION.operationId]: REVIEW_OPERATION },
    finishedOperations: {
      [EARLIER_OPERATION.operationId]: {
        operation: EARLIER_OPERATION,
        terminal: { terminal: 'completed' },
        metrics: makeOperationMetrics(),
      },
    },
  })
}

beforeEach(() => {
  silenceConsole()
  vi.clearAllMocks()
  resetAssistantStore()
})

describe('AiChatMessages', () => {
  it('shows the home content with role=log while the chat is empty', () => {
    render(<AiChatMessages chat={EMPTY_CHAT} home={HOME} />)

    const container = screen.getByTestId('ai-chat-messages')
    expect(container).toHaveAttribute('role', 'log')
    expect(container).toHaveAttribute('aria-live', 'polite')
    expect(container).toHaveAttribute('aria-busy', 'false')
    expect(within(container).getByTestId('home')).toBeInTheDocument()
  })

  it('keeps committed questions, interim text, tool rows, denied reasons, hook notices and answers', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<AiChatMessages chat={COMMITTED_CHAT} home={HOME} />)

    expect(screen.queryByTestId('home')).not.toBeInTheDocument()
    expect(textsOf('ai-message-user')).toEqual(['Why are deliveries failing?'])
    expect(textsOf('ai-message-assistant')).toEqual([
      'Postal code checks account for most failures.',
    ])
    await user.click(screen.getByTestId('ai-steps-toggle'))
    const note = screen.getByText('Checking deliveries metadata.')
    const row = screen.getByTestId('ai-tool-evidence')
    expect(row).toHaveTextContent('Inspected shop.deliveries')
    expect(note).toAppearBefore(row)
    expect(row).toAppearBefore(screen.getByText('Repeat skipped'))

    rerender(<AiChatMessages chat={COMMITTED_HISTORY_CHAT} home={HOME} />)
    expect(textsOf('ai-message-assistant')).toEqual([
      expect.stringContaining('There are 42 failed deliveries.'),
    ])
    const [historyToggle] = screen.getAllByTestId('ai-steps-toggle')
    await user.click(historyToggle)
    expect(textsOf('ai-tool-evidence')).toEqual(HISTORY_ROWS)
    await user.click(screen.getByRole('button', { name: 'Read shop.secrets, not allowed' }))
    expect(screen.getByText('Writes are not permitted.')).toBeVisible()
  })

  it('restores read summaries and summary markers when the snapshot no longer has tool rounds', async () => {
    const user = userEvent.setup()
    render(<AiChatMessages chat={COMPACTED_CHAT} home={HOME} />)

    expect(textsOf('ai-step-free-summary')).toEqual(COMPACTED_LABELS)
    expect(textsOf('ai-compaction-marker')).toEqual(COMPACTED_MARKERS)
    const [plain, summarised, trimmed] = screen.getAllByTestId('ai-compaction-marker')
    expect(within(plain).queryByRole('button')).not.toBeInTheDocument()
    expect(summarised).toAppearBefore(screen.getAllByTestId('ai-message-user')[2])
    const toggle = within(summarised).getByRole('button', { expanded: false })
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(summarised.textContent).toBe(OPEN_SUMMARY_MARKER)
    await user.click(within(trimmed).getByRole('button'))
    expect(trimmed.textContent).toBe(OPEN_TRIMMED_MARKER)

    act(() => {
      useAssistantStore.setState({ liveTurns: { [COMPACTED_CHAT.chat]: SUMMARISING_TURN } })
    })
    expect(screen.getByTestId('ai-steps-toggle')).toHaveTextContent('Summarising earlier messages…')
    act(() => {
      useAssistantStore.setState({
        liveTurns: {
          [COMPACTED_CHAT.chat]: {
            ...SUMMARISING_TURN,
            phase: null,
            entries: [{ kind: 'compaction', record: OVERFLOW_SUMMARY_RECORD }],
          },
        },
      })
    })
    const markers = screen.getAllByTestId('ai-compaction-marker')
    expect(markers[markers.length - 1]).toHaveTextContent(COMPACTED_MARKERS[1])
  })

  it('keeps reviews in call order and moves a single cursor to the latest model output', () => {
    showLiveReads()
    render(<AiChatMessages chat={STREAMING_CHAT} home={HOME} />)

    expect(screen.getByTestId('ai-chat-messages')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('ai-message-user')).toHaveTextContent('Count failures')
    expect(screen.queryByTestId('ai-streaming-cursor')).not.toBeInTheDocument()
    expect(textsOf('ai-tool-evidence')).toEqual(LIVE_READ_ROWS)
    const [, pending] = screen.getAllByTestId('ai-tool-evidence')
    expect(pending).toAppearBefore(screen.getByTestId('ai-hook-notice'))

    act(() => [REVIEW_RESOLVED, REVIEW_FINISHED, NEXT_ROUND].forEach(applyAssistantEvent))
    expect(pending.textContent).toBe(SETTLED_READ_ROW)
    expect(screen.getByTestId('ai-steps-toggle')).toHaveTextContent('Investigating…')

    act(() => applyAssistantEvent(NEXT_THOUGHT))
    expect(screen.getByTestId('ai-streaming-thought')).toContainElement(
      screen.getByTestId('ai-streaming-cursor')
    )
    act(() => applyAssistantEvent(NEXT_ANSWER))
    const answer = screen.getByTestId('ai-message-assistant')
    expect(answer).toHaveTextContent(ANSWER_TEXT)
    expect(answer).toContainElement(screen.getByTestId('ai-streaming-cursor'))
    expect(pending).toAppearBefore(answer)

    act(() => {
      useAssistantStore.setState({ liveTurns: {} })
      applyAssistantEvent(NEXT_ANSWER)
    })
    const restored = screen.getByTestId('ai-steps-toggle')
    expect(restored).toHaveTextContent(RESTORED_READS)
    expect(restored).toAppearBefore(screen.getByTestId('ai-message-assistant'))

    act(() => applyAssistantEvent(FINISHED_ANSWER))
    expect(screen.queryByTestId('ai-streaming-cursor')).not.toBeInTheDocument()
  })

  it('shows skill chips, skill runs with their instructions and the instructions-updated marker', async () => {
    const user = userEvent.setup()
    useAssistantStore.setState({ liveTurns: { [SKILL_CHAT.chat]: LIVE_SKILL_TURN } })
    render(<AiChatMessages chat={SKILL_CHAT} home={HOME} />)

    expect(textsOf('ai-user-skill-bubble')).toEqual(SKILL_BUBBLES)
    expect(textsOf('ai-steps-toggle')).toEqual(SKILL_SUMMARIES)
    expect(screen.getByTestId('ai-instructions-updated')).toHaveTextContent(
      INSTRUCTIONS_MARKER_TEXT
    )

    const [firstTurn, secondTurn] = screen.getAllByTestId('ai-turn')
    await user.click(within(firstTurn).getByTestId('ai-steps-toggle'))
    const ownSkill = within(firstTurn).getByRole('button', { name: /^Ran skill \/check-naming/ })
    await user.click(ownSkill)
    expect(within(firstTurn).getByTestId('ai-skill-run')).toHaveTextContent(
      USER_SKILL_BODY.replace('\n', ' ')
    )

    await user.click(within(secondTurn).getByTestId('ai-steps-toggle'))
    expect(within(secondTurn).getByTestId('ai-tool-evidence')).toHaveTextContent(FAILED_SKILL_ROW)
    await user.click(
      within(secondTurn).getByRole('button', {
        name: 'Chose skill /explain-slow-query, Production',
      })
    )
    expect(within(secondTurn).getByText(ASSISTANT_SKILL_BODY)).toBeVisible()
  })

  it('renders recalled saved memories in both committed exchanges and live turns with expand/collapse', async () => {
    const user = userEvent.setup()
    useAssistantStore.setState({ liveTurns: { [RECALLED_CHAT.chat]: LIVE_RECALL_TURN } })
    render(<AiChatMessages chat={RECALLED_CHAT} home={HOME} />)

    const [committedToggle] = screen.getAllByTestId('ai-steps-toggle')
    expect(committedToggle).toHaveTextContent('1 step · no data read · 2 memories')
    await user.click(committedToggle)
    const [committed, live] = screen.getAllByTestId('ai-recalled-memories')
    expect(committed).toHaveTextContent('Recalled 2 saved memories')
    expect(live).toHaveTextContent('Recalled 1 saved memory')

    const row = within(committed).getByRole('button', { expanded: false })
    await user.click(row)
    expect(within(committed).getByRole('list').textContent).toBe(COMMITTED_RECALL_DETAILS)
    await user.click(row)
    expect(within(committed).queryByRole('list')).not.toBeInTheDocument()
  })

  it('renders reviewingMemories label, lists committed turnEnd calls after the answer, hides denied non-memory calls and omits no-op reviews', async () => {
    const user = userEvent.setup()
    useAssistantStore.setState({
      liveTurns: { [TURN_END_CHAT.chat]: REVIEWING_MEMORIES_TURN },
    })
    render(<AiChatMessages chat={TURN_END_CHAT} home={HOME} />)

    expect(textsOf('ai-tool-evidence')).toEqual(['Saved memory Itinerary holds bookings'])
    const row = screen.getByTestId('ai-tool-evidence')
    expect(screen.getByText('There were 12 bookings.')).toAppearBefore(row)
    expect(screen.getByTestId('ai-turn-waiting')).toHaveTextContent('Reviewing memories…')
    await user.click(within(row).getByRole('button'))
    expect(row).toHaveTextContent('Use sykes_reservations.itinerary.Domain')
  })
})
