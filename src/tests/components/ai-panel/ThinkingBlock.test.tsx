import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThinkingBlock } from '../../../components/ai-panel/ThinkingBlock'
import { silenceConsole } from '../../helpers/console-test-utils'

const STREAMING_SCROLL_HEIGHT_PX = 480
const STREAMING_SCROLL_TARGET_PX = 479
const STREAMING_CONTENT_HEIGHT_PX = 460

let reportResize: ResizeObserverCallback = () => {}

class CapturingResizeObserver implements ResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    reportResize = callback
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

function reportContentHeight(height: number) {
  const entry = { contentRect: { height: height } } as ResizeObserverEntry
  act(() => reportResize([entry], new CapturingResizeObserver(() => {})))
}

beforeEach(() => {
  silenceConsole()
  vi.clearAllMocks()
  vi.stubGlobal('ResizeObserver', CapturingResizeObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ThinkingBlock', () => {
  it('renders with isStreaming=true — shows "Thinking…" label and content is visible', () => {
    render(<ThinkingBlock content="Let me think about this..." isStreaming={true} />)
    const header = screen.getByTestId('thinking-block-header')
    expect(header).toHaveTextContent('Thinking…')
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('thinking-block-content')).toBeVisible()
  })

  it('renders with isStreaming=false — shows "Reasoning" label and is collapsed', () => {
    render(<ThinkingBlock content="I thought about this." isStreaming={false} />)
    expect(screen.getByTestId('thinking-block-header')).toHaveTextContent('Reasoning')
    expect(screen.queryByTestId('thinking-block-content')).not.toBeInTheDocument()
  })

  it('clicking header when collapsed expands content', async () => {
    const user = userEvent.setup()
    render(<ThinkingBlock content="Some reasoning" isStreaming={false} />)
    expect(screen.queryByTestId('thinking-block-content')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('thinking-block-header'))
    expect(screen.getByTestId('thinking-block-content')).toBeInTheDocument()
  })

  it('clicking header when expanded collapses content', async () => {
    const user = userEvent.setup()
    render(<ThinkingBlock content="Some reasoning" isStreaming={false} />)
    const header = screen.getByTestId('thinking-block-header')
    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('thinking-block-content')).toBeInTheDocument()
    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('thinking-block-content')).not.toBeInTheDocument()
  })

  it('collapses and re-expands mid-stream, renders chunked paragraphs, and auto-collapses when done', async () => {
    const user = userEvent.setup()
    const multiParagraph = 'First thought.\n\nSecond thought.'
    const { rerender } = render(<ThinkingBlock content={multiParagraph} isStreaming={true} />)

    const content = screen.getByTestId('thinking-block-content')
    expect(content).toHaveTextContent('First thought.')
    expect(content).toHaveTextContent('Second thought.')

    await user.click(screen.getByTestId('thinking-block-header'))
    expect(screen.queryByTestId('thinking-block-content')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('thinking-block-header'))
    expect(screen.getByTestId('thinking-block-content')).toBeInTheDocument()

    rerender(<ThinkingBlock content={multiParagraph} isStreaming={false} />)
    expect(screen.queryByTestId('thinking-block-content')).not.toBeInTheDocument()
  })

  it('auto-scrolls to the bottom while streaming new reasoning text', async () => {
    render(<ThinkingBlock content="step 1" isStreaming={true} />)
    const contentElement = screen.getByTestId('thinking-block-content')
    Object.defineProperty(contentElement, 'scrollHeight', {
      configurable: true,
      value: STREAMING_SCROLL_HEIGHT_PX,
    })

    reportContentHeight(STREAMING_CONTENT_HEIGHT_PX)
    await waitFor(() => {
      expect(contentElement.scrollTop).toBe(STREAMING_SCROLL_TARGET_PX)
    })
  })

  it('has data-testid="thinking-block" on container', () => {
    render(<ThinkingBlock content="test" isStreaming={false} />)
    expect(screen.getByTestId('thinking-block')).toBeInTheDocument()
  })

  it('has data-testid="thinking-block-header" on header', () => {
    render(<ThinkingBlock content="test" isStreaming={false} />)
    expect(screen.getByTestId('thinking-block-header')).toBeInTheDocument()
  })
})
