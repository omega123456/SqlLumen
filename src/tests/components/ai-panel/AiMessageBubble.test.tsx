import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.unmock('react-markdown')
vi.unmock('remark-gfm')
vi.unmock('rehype-highlight')
import { AiMessageBubble } from '../../../components/ai-panel/AiMessageBubble'
import { silenceConsole } from '../../helpers/console-test-utils'

beforeEach(() => {
  silenceConsole()
  vi.clearAllMocks()
})

const LONG_MESSAGE_WORD_COUNT = 100
const WHITESPACE_THINKING = '\n'

describe('AiMessageBubble', () => {
  it('renders user messages without a streaming cursor and supports long text', () => {
    const longText = 'word '.repeat(LONG_MESSAGE_WORD_COUNT).trim()
    render(<AiMessageBubble role="user" content={longText} isStreaming={true} />)

    const bubble = screen.getByTestId('ai-message-user')
    expect(bubble).toHaveTextContent(longText)
    expect(bubble.querySelector('[aria-hidden="true"]')).not.toBeInTheDocument()
  })

  it('renders assistant markdown with optional streaming cursor and Diff trigger, and no reasoning block for whitespace-only thinking', () => {
    const onTriggerDiff = vi.fn()
    const { rerender } = render(
      <AiMessageBubble
        role="assistant"
        content={'```sql\nSELECT 1\n```'}
        isStreaming={true}
        onTriggerDiff={onTriggerDiff}
      />
    )

    const bubble = screen.getByTestId('ai-message-assistant')
    expect(screen.getByTestId('markdown-renderer')).toBeInTheDocument()
    expect(bubble.querySelector('[aria-hidden="true"]')).toBeInTheDocument()
    expect(screen.getByTestId('ai-code-diff-button')).toBeInTheDocument()

    rerender(<AiMessageBubble role="assistant" content="Done!" isStreaming={false} />)
    expect(
      screen.getByTestId('ai-message-assistant').querySelector('[aria-hidden="true"]')
    ).not.toBeInTheDocument()
    expect(screen.queryByTestId('thinking-block')).not.toBeInTheDocument()

    rerender(
      <AiMessageBubble
        role="assistant"
        content="Done!"
        thinking={WHITESPACE_THINKING}
        isStreaming
      />
    )
    expect(screen.queryByTestId('thinking-block')).not.toBeInTheDocument()
    expect(screen.getByTestId('ai-streaming-cursor')).toBeInTheDocument()
  })

  it('renders ThinkingBlock when assistant thinking text is provided', () => {
    render(
      <AiMessageBubble
        role="assistant"
        content="The answer is 42."
        thinking="Let me reason about this..."
        isStreaming={true}
      />
    )

    expect(screen.getByTestId('thinking-block')).toBeInTheDocument()
    expect(screen.getByTestId('thinking-block-header')).toHaveTextContent('Thinking…')
  })
})
