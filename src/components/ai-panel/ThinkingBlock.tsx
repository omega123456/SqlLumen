import { memo, useLayoutEffect, useMemo, useState } from 'react'
import {
  useStickToBottom,
  type ScrollToBottomOptions,
  type StickToBottomOptions,
} from 'use-stick-to-bottom'
import { Brain, CaretRight, CaretDown } from '@phosphor-icons/react'
import { Button } from '../common/Button'
import { FOCUS_RING } from '../../lib/focus-ring'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import { StreamingCursor } from './StreamingCursor'

const THINKING_CHUNK_LINES = 16

function splitThinkingChunks(content: string): string[] {
  if (content === '') return []
  const lines = content.split('\n')
  const chunks: string[] = []
  let current: string[] = []

  for (const line of lines) {
    const startsNewBlock =
      current.length >= THINKING_CHUNK_LINES || (line === '' && current.length > 0)
    if (startsNewBlock) {
      chunks.push(current.join('\n'))
      current = []
    }
    current.push(line)
  }

  if (current.length > 0) {
    chunks.push(current.join('\n'))
  }
  return chunks
}

interface ThinkingChunkProps {
  text: string
  showCursor: boolean
}

const ThinkingChunk = memo(function ThinkingChunk({ text, showCursor }: ThinkingChunkProps) {
  return (
    <div className="whitespace-pre-wrap">
      {text}
      {showCursor && <StreamingCursor />}
    </div>
  )
})

const FOLLOW_STREAM: StickToBottomOptions = { initial: 'instant', resize: 'instant' }

const STAY_IN_PLACE: StickToBottomOptions = { initial: false, resize: 'instant' }

const JUMP_TO_LATEST: ScrollToBottomOptions = { animation: 'instant', ignoreEscapes: true }

function useFollowStreamingThinking(followsStream: boolean) {
  const { scrollRef, contentRef, scrollToBottom, stopScroll } = useStickToBottom(
    followsStream ? FOLLOW_STREAM : STAY_IN_PLACE
  )

  useLayoutEffect(() => {
    if (!followsStream) return
    scrollToBottom(JUMP_TO_LATEST)
    return stopScroll
  }, [followsStream, scrollToBottom, stopScroll])

  return { scrollRef, contentRef }
}

function useThinkingExpansion(streaming: boolean) {
  const [isOpen, setIsOpen] = useState(false)
  const [collapsedDuringStream, setCollapsedDuringStream] = useState(false)
  const [previousStreaming, setPreviousStreaming] = useState(streaming)

  if (streaming !== previousStreaming) {
    setPreviousStreaming(streaming)
    if (streaming) setCollapsedDuringStream(false)
  }

  const isExpanded = streaming ? !collapsedDuringStream : isOpen
  const toggle = () => {
    if (streaming) {
      setCollapsedDuringStream((previous) => !previous)
      return
    }
    setIsOpen((previous) => !previous)
  }

  return { isExpanded: isExpanded, toggle: toggle }
}

export interface ThinkingBlockProps {
  content: string
  isStreaming?: boolean
}

export const ThinkingBlock = memo(function ThinkingBlock({
  content,
  isStreaming,
}: ThinkingBlockProps) {
  const streaming = Boolean(isStreaming)
  const { isExpanded, toggle } = useThinkingExpansion(streaming)
  const followsStream = streaming && isExpanded
  const { scrollRef, contentRef } = useFollowStreamingThinking(followsStream)
  const chunks = useMemo(
    () => (isExpanded ? splitThinkingChunks(content) : []),
    [content, isExpanded]
  )

  return (
    <div
      className="mb-2 overflow-hidden rounded-card border border-light-stroke-divider dark:border-dark-stroke-divider"
      data-testid="thinking-block"
    >
      <Button
        variant="bare"
        className={joinClassNames([
          'flex w-full cursor-pointer items-center gap-1 px-2 py-1 text-left text-size-caption leading-compact text-light-on-surface-variant select-none hover:bg-light-fill-subtle-hover dark:text-dark-on-surface-variant dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
        ])}
        onClick={toggle}
        data-testid="thinking-block-header"
      >
        <span className="flex flex-1 items-center gap-1">
          <Brain size={14} />
          {streaming ? 'Thinking…' : 'Reasoning'}
        </span>
        {isExpanded ? <CaretDown size={12} /> : <CaretRight size={12} />}
      </Button>
      {isExpanded && (
        <div
          ref={scrollRef}
          className={joinClassNames([
            'max-h-75 overflow-y-auto bg-light-surface-container-lowest px-3 py-2 font-mono text-size-caption leading-body wrap-anywhere text-light-on-surface-variant dark:bg-dark-surface-container-lowest dark:text-dark-on-surface-variant',
            SCROLLBAR,
          ])}
          data-testid="thinking-block-content"
        >
          <div ref={contentRef}>
            {chunks.map((chunk, index) => (
              <ThinkingChunk
                key={index}
                text={chunk}
                showCursor={streaming && index === chunks.length - 1}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
})
