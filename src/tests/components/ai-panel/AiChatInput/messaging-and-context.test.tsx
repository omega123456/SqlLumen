import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import { useAiStore } from '../../../../stores/ai-store'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  emptyTabState,
  resetAiChatInputState,
  SINGLE_ROW_TEXTAREA_HEIGHT,
  WRAPPED_PLACEHOLDER_SCROLL_HEIGHT_PX,
} from './test-helpers'

beforeEach(() => {
  resetAiChatInputState()
})

describe('AiChatInput messaging and context', () => {
  it('renders with data-testid="ai-chat-input"', () => {
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-chat-input')).toBeInTheDocument()
  })

  it('renders an editable textarea', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    expect(textarea).toBeInTheDocument()

    await user.type(textarea, 'Hello world')
    expect(textarea.value).toBe('Hello world')
  })

  it('keeps the empty textarea at one-row height when the placeholder would wrap', async () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'scrollHeight'
    )

    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get: () => {
        return WRAPPED_PLACEHOLDER_SCROLL_HEIGHT_PX
      },
    })

    try {
      render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      await waitFor(() => {
        const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
        expect(textarea.style.height).toBe(SINGLE_ROW_TEXTAREA_HEIGHT)
      })
    } finally {
      if (originalScrollHeight) {
        Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', originalScrollHeight)
      }
    }
  })

  it('shows send button during idle', () => {
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-send-button')).toBeInTheDocument()
    expect(screen.queryByTestId('ai-stop-button')).not.toBeInTheDocument()
  })

  it('shows stop button during generation', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({ isGenerating: true, activeStreamId: 'stream-1' }),
      },
    })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-stop-button')).toBeInTheDocument()
    expect(screen.queryByTestId('ai-send-button')).not.toBeInTheDocument()
  })

  it('textarea is disabled during generation', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({ isGenerating: true, activeStreamId: 'stream-1' }),
      },
    })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-chat-textarea')).toBeDisabled()
  })

  it('Enter sends message, Shift+Enter adds newline', async () => {
    const user = userEvent.setup()
    const sendMessageSpy = vi.fn()
    const originalSendMessage = useAiStore.getState().sendMessage
    useAiStore.setState({ sendMessage: sendMessageSpy })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')

    await user.type(textarea, 'line 1')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    await user.type(textarea, 'line 2')

    expect(textarea.value).toContain('line 1')
    expect(textarea.value).toContain('line 2')
    expect(sendMessageSpy).not.toHaveBeenCalled()

    await user.keyboard('{Enter}')

    expect(sendMessageSpy).toHaveBeenCalledWith(TEST_TAB_ID, {
      connectionId: TEST_CONNECTION_ID,
      message: expect.stringContaining('line 1'),
      settings: {},
    })

    useAiStore.setState({ sendMessage: originalSendMessage })
  })

  it('send button is disabled when textarea is empty', () => {
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-send-button')).toBeDisabled()
  })

  it('send button is enabled when textarea has content', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, 'Test query')

    await waitFor(() => {
      expect(screen.getByTestId('ai-send-button')).not.toBeDisabled()
    })
  })

  it('clicking send invokes store sendMessage', async () => {
    const user = userEvent.setup()
    const sendMessageSpy = vi.fn()
    const originalSendMessage = useAiStore.getState().sendMessage
    useAiStore.setState({ sendMessage: sendMessageSpy })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, 'SELECT * FROM users')
    await user.click(screen.getByTestId('ai-send-button'))

    expect(sendMessageSpy).toHaveBeenCalledWith(TEST_TAB_ID, {
      connectionId: TEST_CONNECTION_ID,
      message: 'SELECT * FROM users',
      settings: {},
    })

    useAiStore.setState({ sendMessage: originalSendMessage })
  })

  it('clicking stop invokes store cancelStream', async () => {
    const user = userEvent.setup()
    const cancelStreamSpy = vi.fn()
    const originalCancelStream = useAiStore.getState().cancelStream
    useAiStore.setState({ cancelStream: cancelStreamSpy })

    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({ isGenerating: true, activeStreamId: 'stream-1' }),
      },
    })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    await user.click(screen.getByTestId('ai-stop-button'))

    expect(cancelStreamSpy).toHaveBeenCalledWith(TEST_TAB_ID)

    useAiStore.setState({ cancelStream: originalCancelStream })
  })

  it('shows disabled placeholder when AI is not enabled', () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'false' }))

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    expect(textarea.placeholder).toContain('AI is disabled')
  })

  it('shows configure placeholder when endpoint/model missing', () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': '', 'ai.model': '' }))

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    expect(textarea.placeholder).toContain('Configure AI endpoint')
  })

  it('clears textarea after sending', async () => {
    const user = userEvent.setup()
    const sendMessageSpy = vi.fn()
    const originalSendMessage = useAiStore.getState().sendMessage
    useAiStore.setState({ sendMessage: sendMessageSpy })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, 'Test message')
    await user.click(screen.getByTestId('ai-send-button'))

    await waitFor(() => {
      expect(textarea.value).toBe('')
    })

    useAiStore.setState({ sendMessage: originalSendMessage })
  })

  it('does not send when connectionId is null', async () => {
    const user = userEvent.setup()
    const sendMessageSpy = vi.fn()
    const originalSendMessage = useAiStore.getState().sendMessage
    useAiStore.setState({ sendMessage: sendMessageSpy })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={null} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, 'Test message')
    await user.keyboard('{Enter}')

    expect(sendMessageSpy).not.toHaveBeenCalled()

    useAiStore.setState({ sendMessage: originalSendMessage })
  })

  it('shows context chip when attachedContext exists', () => {
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          attachedContext: {
            sql: 'SELECT * FROM users WHERE active = 1',
            range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 40 },
          },
        }),
      },
    })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('ai-context-chip')).toBeInTheDocument()
  })

  it('does not show context chip when no attachedContext', () => {
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.queryByTestId('ai-context-chip')).not.toBeInTheDocument()
  })

  it('truncates long context chip text', () => {
    const longSql =
      'SELECT column1, column2, column3, column4, column5, column6 FROM very_long_table_name WHERE active = 1'
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          attachedContext: {
            sql: longSql,
            range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 100 },
          },
        }),
      },
    })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const chip = screen.getByTestId('ai-context-chip')
    expect(chip.textContent).toContain('...')
  })

  it('calls clearAttachedContext when context chip remove is clicked', async () => {
    const user = userEvent.setup()
    const clearSpy = vi.fn()
    const original = useAiStore.getState().clearAttachedContext
    useAiStore.setState({ clearAttachedContext: clearSpy })

    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: emptyTabState({
          attachedContext: {
            sql: 'SELECT 1',
            range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 10 },
          },
        }),
      },
    })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    await user.click(screen.getByTestId('ai-context-chip-remove'))

    expect(clearSpy).toHaveBeenCalledWith(TEST_TAB_ID)

    useAiStore.setState({ clearAttachedContext: original })
  })

  it('fills textarea from suggestionText prop', async () => {
    const { rerender } = render(
      <AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />
    )

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    expect(textarea.value).toBe('')

    const onConsumed = vi.fn()
    rerender(
      <AiChatInput
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        suggestionText="Explain this query"
        onSuggestionConsumed={onConsumed}
      />
    )

    await waitFor(() => {
      expect(textarea.value).toBe('Explain this query')
    })
  })
})
