import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatMessages } from '../../../components/ai-panel/AiChatMessages'
import { useAiStore } from '../../../stores/ai-store'
import { makeAiTabState } from '../../helpers/ai-test-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

/** Convenience: panel-open tab state for AiChatMessages tests. */
function emptyTabState(overrides?: Parameters<typeof makeAiTabState>[0]) {
  return makeAiTabState({ isPanelOpen: true, ...overrides })
}

beforeEach(() => {
  silenceConsole()
  vi.clearAllMocks()

  resetSettingsStore(
    settingsWith({
      'ai.enabled': 'true',
      'ai.endpoint': 'http://localhost:11434',
      'ai.model': 'llama3',
    })
  )

  useAiStore.setState({ tabs: { [TEST_TAB_ID]: emptyTabState() } })
})

describe('AiChatMessages', () => {
  it('renders with role="log" and aria-live="polite"', () => {
    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    const container = screen.getByTestId('ai-chat-messages')
    expect(container).toHaveAttribute('role', 'log')
    expect(container).toHaveAttribute('aria-live', 'polite')
  })

  it('shows welcome state when no messages', () => {
    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('ai-welcome-state')).toBeInTheDocument()
  })

  it('renders user messages when present', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          messages: [{ id: 'm1', role: 'user', content: 'Hello AI', timestamp: Date.now() }],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('ai-message-user')).toBeInTheDocument()
    expect(screen.getByText('Hello AI')).toBeInTheDocument()
  })

  it('renders assistant messages when present', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          messages: [
            { id: 'm1', role: 'assistant', content: 'I can help!', timestamp: Date.now() },
          ],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('ai-message-assistant')).toBeInTheDocument()
  })

  it('renders system messages when present', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          messages: [
            {
              id: 'm1',
              role: 'system',
              content: 'Database schema:\nCREATE TABLE ...',
              timestamp: Date.now(),
            },
          ],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('ai-message-system')).toBeInTheDocument()
    expect(screen.getByText('Schema context loaded')).toBeInTheDocument()
  })

  it('hides prompt-only context messages from the visible transcript regardless of role', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          messages: [
            {
              id: 'm1',
              role: 'system',
              content: 'Base system prompt',
              timestamp: 1,
            },
            {
              id: 'm2',
              role: 'user',
              kind: 'schema-context',
              content: 'Database schema:\nCREATE TABLE ...',
              timestamp: 2,
            },
            {
              id: 'm2b',
              role: 'user',
              kind: 'attached-context',
              content: 'Attached SQL snippet',
              timestamp: 2.5,
            },
            {
              id: 'm3',
              role: 'user',
              content: 'Hello AI',
              timestamp: 3,
            },
          ],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(
      screen.getAllByTestId('ai-message-system').map((element) => element.textContent)
    ).toEqual(['Schema context loaded'])
    expect(screen.getByTestId('ai-message-user')).toBeInTheDocument()
    expect(screen.queryByText('Database schema:\nCREATE TABLE ...')).not.toBeInTheDocument()
    expect(screen.queryByText('Attached SQL snippet')).not.toBeInTheDocument()
  })

  it('does not show welcome state when messages exist', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          messages: [{ id: 'm1', role: 'user', content: 'Test', timestamp: Date.now() }],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.queryByTestId('ai-welcome-state')).not.toBeInTheDocument()
  })

  it('renders error banner when error exists', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          error: 'Connection failed',
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-error-banner')).toBeInTheDocument()
    expect(screen.getByText('Connection failed')).toBeInTheDocument()
  })

  it('renders multiple messages in order', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          messages: [
            { id: 'm1', role: 'user', content: 'Question 1', timestamp: 1 },
            { id: 'm2', role: 'assistant', content: 'Answer 1', timestamp: 2 },
            { id: 'm3', role: 'user', content: 'Question 2', timestamp: 3 },
          ],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    const userMessages = screen.getAllByTestId('ai-message-user')
    const assistantMessages = screen.getAllByTestId('ai-message-assistant')
    expect(userMessages.map((element) => element.textContent)).toEqual(['Question 1', 'Question 2'])
    expect(assistantMessages.map((element) => element.textContent)).toEqual(['Answer 1'])
  })

  it('sets aria-busy=true during generation', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({ isGenerating: true }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('ai-chat-messages')).toHaveAttribute('aria-busy', 'true')
  })

  it('sets aria-busy=false when not generating', () => {
    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('ai-chat-messages')).toHaveAttribute('aria-busy', 'false')
  })

  it('does not show welcome state when error exists', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          error: 'Some error',
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.queryByTestId('ai-welcome-state')).not.toBeInTheDocument()
  })

  it('shows error banner with retry button when connectionId is provided', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          error: 'Connection failed',
          messages: [{ id: 'm1', role: 'user', content: 'Test', timestamp: 1 }],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-error-retry-button')).toBeInTheDocument()
  })

  it('calls retryLastMessage when retry button is clicked', async () => {
    const user = userEvent.setup()
    const retrySpy = vi.fn()
    const original = useAiStore.getState().retryLastMessage
    useAiStore.setState({ retryLastMessage: retrySpy })

    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          error: 'Connection failed',
          messages: [{ id: 'm1', role: 'user', content: 'Test', timestamp: 1 }],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    await user.click(screen.getByTestId('ai-error-retry-button'))

    expect(retrySpy).toHaveBeenCalled()

    useAiStore.setState({ retryLastMessage: original })
  })

  it('does not show retry button when connectionId is not provided', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          error: 'Connection failed',
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('ai-error-banner')).toBeInTheDocument()
    expect(screen.queryByTestId('ai-error-retry-button')).not.toBeInTheDocument()
  })

  it('calls onSuggestionFill when suggestion chip is clicked', async () => {
    const user = userEvent.setup()
    const onSuggestionFill = vi.fn()

    render(<AiChatMessages tabId={TEST_TAB_ID} onSuggestionFill={onSuggestionFill} />)

    const chips = screen.getAllByTestId('ai-suggestion-chip')
    await user.click(chips[0])

    expect(onSuggestionFill).toHaveBeenCalledWith('Explain this query step by step')
  })

  it('hides memory-context messages from the visible transcript', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          messages: [
            {
              id: 'm1',
              role: 'system',
              content: 'Base system prompt',
              timestamp: 1,
            },
            {
              id: 'm2',
              role: 'user',
              kind: 'memory-context',
              content: '## User Notes (from memory)\n- Secret memory content',
              timestamp: 2,
              memoryIds: ['connection-1'],
            },
            {
              id: 'm3',
              role: 'user',
              content: 'Hello AI',
              timestamp: 3,
            },
          ],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    expect(
      screen.getAllByTestId('ai-message-system').map((element) => element.textContent)
    ).toEqual(['Schema context loaded'])
    expect(screen.queryByText('Secret memory content')).not.toBeInTheDocument()
    expect(screen.getByTestId('ai-message-user')).toBeInTheDocument()
  })

  it('shows streaming cursor on last assistant message during generation', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          isGenerating: true,
          messages: [
            { id: 'm1', role: 'user', content: 'Hello', timestamp: 1 },
            { id: 'm2', role: 'assistant', content: 'Thinking...', timestamp: 2 },
          ],
        }),
      },
    })

    render(<AiChatMessages tabId={TEST_TAB_ID} />)
    const assistantMsg = screen.getByTestId('ai-message-assistant')
    const cursor = assistantMsg.querySelector('[aria-hidden="true"]')
    expect(cursor).toBeInTheDocument()
  })
})
