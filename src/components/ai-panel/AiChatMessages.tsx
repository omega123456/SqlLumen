import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { ChatSnapshot, ModelPhase, ReadSummary } from '../../lib/ai-commands'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import { ASSISTANT_SUBTLE_TEXT } from '../../lib/class-names-assistant'
import { useAssistantStore } from '../../stores/ai-store/sessions'
import { AiMessageBubble } from './AiMessageBubble'
import { AiWelcomeState } from './AiWelcomeState'
import { QueryReview } from './QueryReview'
import { HookNotice, ToolEvidence } from './ToolEvidence'
import { StreamingCursor } from './StreamingCursor'
import { committedEntries, liveEntries, type TimelineEntry } from './chat-timeline'

const PHASE_LABELS: Record<ModelPhase, string> = {
  investigating: 'Investigating…',
  finalAnswer: 'Writing the answer…',
}

const WAITING_LABEL = 'Thinking…'

function readSummaryLabel({ successful, limited, unsuccessful }: ReadSummary): string {
  const noReads = successful === 0 && unsuccessful === 0
  if (noReads) return 'No database read'
  if (successful === 0) {
    const attempts = unsuccessful === 1 ? 'attempt' : 'attempts'
    return `No successful database read (${unsuccessful} ${attempts})`
  }
  const parts = [`Database reads: ${successful} successful`]
  if (limited > 0) parts.push(`(${limited} limited)`)
  if (unsuccessful > 0) parts.push(`· ${unsuccessful} unsuccessful`)
  return parts.join(' ')
}

export interface AiChatMessagesProps {
  chat: ChatSnapshot
  onTriggerDiff?: (sql: string) => void
  onSuggestionFill: (text: string) => void
}

type EntryRenderer = (entry: TimelineEntry, onTriggerDiff?: (sql: string) => void) => ReactNode

const ENTRY_RENDERERS: Record<TimelineEntry['kind'], EntryRenderer> = {
  user: (entry) =>
    entry.kind === 'user' ? <AiMessageBubble role="user" content={entry.text} /> : null,
  assistant: (entry, onTriggerDiff) =>
    entry.kind === 'assistant' ? (
      <AiMessageBubble
        role="assistant"
        content={entry.text}
        thinking={entry.thinking}
        isStreaming={entry.streaming}
        onTriggerDiff={entry.streaming ? undefined : onTriggerDiff}
      />
    ) : null,
  evidence: (entry) => (entry.kind === 'evidence' ? <ToolEvidence item={entry.item} /> : null),
  readSummary: (entry) =>
    entry.kind === 'readSummary' ? (
      <p className={ASSISTANT_SUBTLE_TEXT} data-testid="ai-read-summary">
        {readSummaryLabel(entry.summary)}
      </p>
    ) : null,
  notice: (entry) => (entry.kind === 'notice' ? <HookNotice text={entry.text} /> : null),
  review: (entry) =>
    entry.kind === 'review' ? (
      <QueryReview
        approval={entry.approval}
        operation={entry.operation}
        finished={entry.finished}
        stateSince={entry.stateSince}
      />
    ) : null,
  waiting: (entry) =>
    entry.kind === 'waiting' ? (
      <p className={ASSISTANT_SUBTLE_TEXT} data-testid="ai-turn-waiting">
        {entry.phase ? PHASE_LABELS[entry.phase] : WAITING_LABEL}
        <StreamingCursor />
      </p>
    ) : null,
}

function useTimeline(chat: ChatSnapshot): TimelineEntry[] {
  const slices = useAssistantStore(
    useShallow((state) => ({
      evidence: state.evidence,
      liveTurns: state.liveTurns,
      approvals: state.approvals,
      operations: state.operations,
      operationsSince: state.operationsSince,
      finishedOperations: state.finishedOperations,
    }))
  )
  return useMemo(
    () => [...committedEntries(chat, slices.evidence), ...liveEntries(slices, chat.chat)],
    [chat, slices]
  )
}

const BOTTOM_TOLERANCE_PX = 2

function useScrollToLatest({ chat, activeTurn }: ChatSnapshot) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const following = useRef(true)

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const content = contentRef.current
    const missingElements = !viewport || !content
    if (missingElements) return

    following.current = true
    viewport.scrollTop = viewport.scrollHeight
    const trackScroll = () => {
      const remaining = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop
      following.current = remaining <= BOTTOM_TOLERANCE_PX
    }

    const observer = new ResizeObserver(() => {
      if (following.current) viewport.scrollTop = viewport.scrollHeight
    })
    viewport.addEventListener('scroll', trackScroll)
    observer.observe(viewport)
    observer.observe(content)
    return () => {
      viewport.removeEventListener('scroll', trackScroll)
      observer.disconnect()
    }
  }, [chat])

  useLayoutEffect(() => {
    if (activeTurn === null) return
    following.current = true
    const viewport = viewportRef.current
    if (viewport) viewport.scrollTop = viewport.scrollHeight
  }, [activeTurn])

  return { viewportRef, contentRef }
}

export function AiChatMessages({ chat, onTriggerDiff, onSuggestionFill }: AiChatMessagesProps) {
  const timeline = useTimeline(chat)
  const { viewportRef, contentRef } = useScrollToLatest(chat)
  const isAnswering = chat.activeTurn !== null
  return (
    <div
      ref={viewportRef}
      className={joinClassNames([
        'flex flex-1 flex-col overflow-y-auto p-3.5 select-text',
        SCROLLBAR,
      ])}
      role="log"
      aria-live="polite"
      aria-busy={isAnswering}
      aria-label={`Conversation: ${chat.title}`}
      data-testid="ai-chat-messages"
    >
      {timeline.length === 0 && <AiWelcomeState onSuggestionClick={onSuggestionFill} />}
      <div ref={contentRef} className="flex shrink-0 flex-col gap-3.5">
        {timeline.map((entry) => (
          <div key={entry.key} className="flex flex-col">
            {ENTRY_RENDERERS[entry.kind](entry, onTriggerDiff)}
          </div>
        ))}
      </div>
    </div>
  )
}
