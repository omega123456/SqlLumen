import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatMessages } from '../../../../components/ai-panel/AiChatMessages'
import { resetAssistantStore, useAssistantStore } from '../../../../stores/ai-store/sessions'
import { applyAssistantEvent } from '../../../../stores/ai-store/events'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { makeOperationMetrics } from '../../../helpers/ai-test-utils'
import {
  ANSWER_TEXT,
  COMMITTED_CHAT,
  COMMITTED_HISTORY_CHAT,
  COMPACTED_CHAT,
  COMPACTED_LABELS,
  COMPACTED_MARKERS,
  MARKERS_WITH_LIVE_ENTRY,
  OVERFLOW_SUMMARY_RECORD,
  SUMMARISING_TURN,
  FINISHED_ANSWER,
  MIXED_LABEL,
  EMPTY_CHAT,
  LIVE_STREAMING_TURN,
  STREAMING_CHAT,
  PENDING_REVIEW,
  EARLIER_OPERATION,
  REVIEW_OPERATION,
  REVIEW_STATES,
  REVIEW_RESOLVED,
  REVIEW_FINISHED,
  NEXT_ROUND,
  NEXT_THOUGHT,
  NEXT_ANSWER,
  TURN_END_CHAT,
} from './AiChatMessages.fixtures'
import { REVIEWING_MEMORIES_TURN } from './AiChatMessages.steps.fixtures'
import {
  SKILL_CHAT,
  LIVE_SKILL_TURN,
  SKILL_RUNNERS,
  SKILL_BUBBLES,
  INSTRUCTIONS_MARKER_TEXT,
  OPEN_SKILL_BODIES,
  ASSISTANT_SKILL_BODY,
  FAILED_SKILL_EVIDENCE,
} from './AiChatMessages.skills.fixtures'

beforeEach(() => {
  silenceConsole()
  vi.clearAllMocks()
  resetAssistantStore()
})

describe('AiChatMessages', () => {
  it('renders welcome state with role=log when empty and forwards suggestion clicks', async () => {
    const user = userEvent.setup()
    const onSuggestionFill = vi.fn()

    render(<AiChatMessages chat={EMPTY_CHAT} onSuggestionFill={onSuggestionFill} />)

    const container = screen.getByTestId('ai-chat-messages')
    expect(container).toHaveAttribute('role', 'log')
    expect(container).toHaveAttribute('aria-live', 'polite')
    expect(container).toHaveAttribute('aria-busy', 'false')
    expect(screen.getByTestId('ai-welcome-state')).toBeInTheDocument()

    await user.click(screen.getAllByTestId('ai-suggestion-chip')[0])
    expect(onSuggestionFill).toHaveBeenCalledWith('Explain this query step by step')
  })

  it('renders committed user questions, interim text, tool evidence, hook notices and answers', () => {
    render(<AiChatMessages chat={COMMITTED_CHAT} onSuggestionFill={vi.fn()} />)

    expect(screen.queryByTestId('ai-welcome-state')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-read-summary')).not.toBeInTheDocument()
    expect(screen.getByTestId('ai-message-user')).toHaveTextContent('Why are deliveries failing?')
    expect(screen.getByTestId('ai-tool-evidence')).toHaveTextContent('Inspected shop.deliveries')
    expect(screen.getByTestId('ai-hook-notice')).toHaveTextContent('Repeat skipped')
    expect(screen.getAllByTestId('ai-message-assistant').map((el) => el.textContent)).toEqual([
      'Checking deliveries metadata.',
      'Postal code checks account for most failures.',
    ])
  })

  it('retains committed thinking, query reviews and tool messages, without a bubble for a cut-off empty answer', async () => {
    const user = userEvent.setup()
    render(<AiChatMessages chat={COMMITTED_HISTORY_CHAT} onSuggestionFill={vi.fn()} />)

    const headers = screen.getAllByTestId('thinking-block-header')
    expect(headers.map((header) => header.textContent)).toEqual(['Reasoning', 'Reasoning'])
    await user.click(screen.getByTestId('ai-steps-toggle'))
    await user.click(screen.getByRole('button', { name: 'Show reasoning' }))
    expect(screen.getByText('Need to query failed deliveries.')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Show SQL for shop.deliveries' }))
    const sql = screen.getByTestId('ai-query-step-sql')
    expect(sql).toHaveTextContent('Completed · 7 rows · 0.4 s')
    expect(sql).toHaveTextContent('SELECT COUNT(*)')
    expect(within(sql).getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      'failed'
    )

    const evidenceItems = screen.getAllByTestId('ai-tool-evidence')
    expect(evidenceItems[0]).toHaveTextContent('Writes are not permitted.')
    expect(evidenceItems[1]).toHaveTextContent('Used codemap_trace on forge-mcp')
    expect(screen.queryByTestId('ai-remote-call-review')).not.toBeInTheDocument()
    const answers = screen.getAllByTestId('ai-message-assistant')
    expect(answers.map((answer) => answer.textContent)).toEqual([
      expect.stringContaining('There are 42 failed deliveries.'),
      'Reasoning',
    ])
  })

  it('restores read summaries and summary markers when the snapshot no longer has tool rounds', async () => {
    const user = userEvent.setup()
    render(<AiChatMessages chat={COMPACTED_CHAT} onSuggestionFill={vi.fn()} />)

    const summaries = await screen.findAllByTestId('ai-read-summary')
    expect(summaries.map((summary) => summary.textContent)).toEqual(COMPACTED_LABELS)
    const markers = screen.getAllByTestId('ai-compaction-marker')
    expect(markers.map((marker) => marker.textContent)).toEqual(COMPACTED_MARKERS)
    expect(screen.getAllByTestId('ai-message-user')[2]).toAppearBefore(markers[1])
    const toggle = screen.getByTestId('ai-compaction-summary-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('ai-compaction-summary')).toHaveTextContent(
      'Earlier deliveries discussion'
    )

    act(() => {
      useAssistantStore.setState({ liveTurns: { [COMPACTED_CHAT.chat]: SUMMARISING_TURN } })
    })
    expect(screen.getByTestId('ai-turn-waiting')).toHaveTextContent('Summarising earlier messages…')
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
    const liveMarkers = screen.getAllByTestId('ai-compaction-marker')
    expect(liveMarkers.map((marker) => marker.textContent)).toEqual(MARKERS_WITH_LIVE_ENTRY)
  })

  it('keeps reviews in call order and moves a single cursor to the latest model output', () => {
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

    render(<AiChatMessages chat={STREAMING_CHAT} onSuggestionFill={vi.fn()} />)

    expect(screen.getByTestId('ai-chat-messages')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('ai-message-user')).toHaveTextContent('Count failures')
    expect(screen.getByTestId('thinking-block-header')).toHaveTextContent('Reasoning')
    expect(screen.queryByTestId('ai-streaming-cursor')).not.toBeInTheDocument()
    const reviews = screen.getAllByTestId('ai-query-review')
    expect(reviews.map((review) => within(review).getByRole('status').textContent)).toEqual(
      REVIEW_STATES
    )
    const [completed, pending] = reviews
    const notice = screen.getByTestId('ai-hook-notice')
    expect(completed).toAppearBefore(notice)
    expect(notice).toAppearBefore(pending)

    act(() => {
      applyAssistantEvent(REVIEW_RESOLVED)
      applyAssistantEvent(REVIEW_FINISHED)
      applyAssistantEvent(NEXT_ROUND)
    })
    expect(pending).toHaveTextContent('Completed')
    expect(screen.getByTestId('ai-turn-waiting')).toHaveTextContent('Investigating…')
    expect(pending).toAppearBefore(screen.getByTestId('ai-streaming-cursor'))

    act(() => applyAssistantEvent(NEXT_THOUGHT))
    expect(screen.getByTestId('thinking-block-content')).toContainElement(
      screen.getByTestId('ai-streaming-cursor')
    )
    act(() => applyAssistantEvent(NEXT_ANSWER))
    const answer = screen
      .getByTestId('ai-streaming-cursor')
      .closest('[data-testid="ai-message-assistant"]')
    expect(answer).toHaveTextContent(ANSWER_TEXT)
    expect(pending).toAppearBefore(screen.getByTestId('ai-streaming-cursor'))

    act(() => {
      useAssistantStore.setState({ liveTurns: {} })
      applyAssistantEvent(NEXT_ANSWER)
    })
    const restored = screen.getAllByTestId('ai-query-review')
    for (const review of restored)
      expect(review).toAppearBefore(screen.getByTestId('ai-message-assistant'))

    act(() => applyAssistantEvent(FINISHED_ANSWER))
    expect(screen.queryByTestId('ai-streaming-cursor')).not.toBeInTheDocument()
    const summary = screen.getByTestId('ai-read-summary')
    expect(summary.textContent).toBe(MIXED_LABEL)
    expect(screen.getByTestId('ai-message-assistant')).toAppearBefore(summary)
  })

  it('shows skill chips, skill runs with their instructions and the instructions-updated marker', async () => {
    const user = userEvent.setup()
    useAssistantStore.setState({ liveTurns: { [SKILL_CHAT.chat]: LIVE_SKILL_TURN } })

    render(<AiChatMessages chat={SKILL_CHAT} onSuggestionFill={vi.fn()} />)

    expect(
      screen.getAllByTestId('ai-user-skill-bubble').map((bubble) => bubble.textContent)
    ).toEqual(SKILL_BUBBLES)
    const runs = screen.getAllByTestId('ai-skill-run')
    expect(runs.map((run) => run.getAttribute('data-by'))).toEqual(SKILL_RUNNERS)
    expect(screen.getAllByTestId('ai-skill-run-body').map((body) => body.textContent)).toEqual(
      OPEN_SKILL_BODIES
    )
    expect(runs[1]).toHaveTextContent('Assistant chose skill /explain-slow-queryProduction')
    expect(screen.getByTestId('ai-instructions-updated')).toHaveTextContent(
      INSTRUCTIONS_MARKER_TEXT
    )
    expect(screen.getByTestId('ai-tool-evidence')).toHaveTextContent(FAILED_SKILL_EVIDENCE)

    await user.click(within(runs[1]).getByTestId('ai-skill-run-toggle'))
    expect(within(runs[1]).getByTestId('ai-skill-run-body')).toHaveTextContent(ASSISTANT_SKILL_BODY)
  })

  const RECALLED_DOMAIN_ID = 4
  const RECALLED_PREFERENCE_ID = 9
  const RECALLED_LIVE_ID = 12
  const RECALLED_TIMESTAMP = 1_745_107_200

  const RECALLED_COMMITTED_MEMORIES = [
    {
      id: RECALLED_DOMAIN_ID,
      scope: 'connection' as const,
      memoryType: 'domain' as const,
      summary: 'Valid bookings rule',
      content: 'Exclude status IN (cancelled, test)',
      updatedAt: RECALLED_TIMESTAMP,
    },
    {
      id: RECALLED_PREFERENCE_ID,
      scope: 'global' as const,
      memoryType: 'preference' as const,
      summary: 'Use UTC',
      content: 'Use UTC',
      updatedAt: RECALLED_TIMESTAMP,
    },
  ]

  const RECALLED_LIVE_MEMORIES = [
    {
      id: RECALLED_LIVE_ID,
      scope: 'group' as const,
      memoryType: 'gotcha' as const,
      summary: 'Clock skew note',
      content: 'Clock skew note',
      updatedAt: RECALLED_TIMESTAMP,
    },
  ]

  it('renders recalled saved memories in both committed exchanges and live turns with expand/collapse', async () => {
    const user = userEvent.setup()
    const recalledChat = {
      ...COMMITTED_CHAT,
      transcript: {
        exchanges: [
          {
            ...COMMITTED_CHAT.transcript.exchanges[0],
            recalledMemories: {
              callId: 'recall-1',
              content: '[]',
              memories: RECALLED_COMMITTED_MEMORIES,
            },
          },
        ],
      },
    }
    useAssistantStore.setState({
      liveTurns: {
        [recalledChat.chat]: {
          turnId: 'turn-live-recall',
          startedSequence: 1,
          question: 'Follow up?',
          recalledMemories: RECALLED_LIVE_MEMORIES,
          phase: 'investigating',
          entries: [],
        },
      },
    })

    render(<AiChatMessages chat={recalledChat} onSuggestionFill={vi.fn()} />)

    const panels = screen.getAllByTestId('ai-recalled-memories')
    expect(panels[0]).toHaveTextContent('Recalled 2 saved memories')
    expect(panels[1]).toHaveTextContent('Recalled 1 saved memory')
    expect(screen.queryByTestId('ai-recalled-memories-list')).not.toBeInTheDocument()

    await user.click(within(panels[0]).getByTestId('ai-recalled-memories-toggle'))
    const list = within(panels[0]).getByTestId('ai-recalled-memories-list')
    expect(list).toHaveTextContent('Valid bookings rule')
    expect(list).toHaveTextContent('Exclude status IN (cancelled, test)')
    expect(list).toHaveTextContent('Domain · #4')
    expect(list).toHaveTextContent('Preference · #9')

    await user.click(within(panels[0]).getByTestId('ai-recalled-memories-toggle'))
    expect(screen.queryByTestId('ai-recalled-memories-list')).not.toBeInTheDocument()
  })

  it('renders reviewingMemories label, orders committed turnEnd calls before readSummary, hides denied non-memory calls and omits no-op reviews', () => {
    useAssistantStore.setState({
      liveTurns: { [TURN_END_CHAT.chat]: REVIEWING_MEMORIES_TURN },
    })

    render(<AiChatMessages chat={TURN_END_CHAT} onSuggestionFill={vi.fn()} />)

    const evidenceItems = screen.getAllByTestId('ai-tool-evidence')
    expect(evidenceItems.map((el) => el.textContent)).toEqual([
      'Saved memory “Itinerary holds bookings”Show',
    ])
    const readSummary = screen.getByTestId('ai-read-summary')
    expect(evidenceItems[0]).toAppearBefore(readSummary)
    expect(screen.getByTestId('ai-turn-waiting')).toHaveTextContent('Reviewing memories…')
  })
})
