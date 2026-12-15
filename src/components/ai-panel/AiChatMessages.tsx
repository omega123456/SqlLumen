import { memo, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type {
  ApprovalSnapshot,
  ChatSnapshot,
  ModelPhase,
  OperationSnapshot,
  ReadSummary,
  RecordedResult,
} from '../../lib/ai-commands'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import { ASSISTANT_SUBTLE_TEXT } from '../../lib/class-names-assistant'
import {
  useAssistantStore,
  type FinishedOperation,
  type OperationStateSince,
} from '../../stores/ai-store/sessions'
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

function selectChatEvidence(
  evidence: Record<string, RecordedResult>,
  chatId: string
): Record<string, RecordedResult> {
  const prefix = `${chatId}:`
  const matched: Record<string, RecordedResult> = {}
  for (const [key, value] of Object.entries(evidence)) {
    if (key.startsWith(prefix)) matched[key] = value
  }
  return matched
}

function selectChatApprovals(
  approvals: Record<string, ApprovalSnapshot>,
  chatId: string
): ApprovalSnapshot[] {
  return Object.values(approvals).filter((approval) => approval.request.identity.chat === chatId)
}

function selectChatOperations(
  operations: Record<string, OperationSnapshot>,
  chatId: string
): OperationSnapshot[] {
  return Object.values(operations).filter((operation) => operation.identity.chat === chatId)
}

function selectChatOperationsSince(
  operations: Record<string, OperationSnapshot>,
  operationsSince: Record<string, OperationStateSince>,
  chatId: string
): Record<string, OperationStateSince> {
  const matched: Record<string, OperationStateSince> = {}
  for (const operation of Object.values(operations)) {
    const since = operationsSince[operation.operationId]
    const belongsHere = operation.identity.chat === chatId && since !== undefined
    if (belongsHere) matched[operation.operationId] = since
  }
  return matched
}

function selectChatFinishedOperations(
  finishedOperations: Record<string, FinishedOperation>,
  chatId: string
): FinishedOperation[] {
  return Object.values(finishedOperations).filter(
    (finished) => finished.operation.identity.chat === chatId
  )
}

function useTimeline(chat: ChatSnapshot): {
  committed: TimelineEntry[]
  live: TimelineEntry[]
} {
  const chatId = chat.chat
  const chatEvidence = useAssistantStore(
    useShallow((state) => selectChatEvidence(state.evidence, chatId))
  )
  const liveTurn = useAssistantStore((state) => state.liveTurns[chatId])
  const approvals = useAssistantStore(
    useShallow((state) => selectChatApprovals(state.approvals, chatId))
  )
  const operations = useAssistantStore(
    useShallow((state) => selectChatOperations(state.operations, chatId))
  )
  const operationsSince = useAssistantStore(
    useShallow((state) =>
      selectChatOperationsSince(state.operations, state.operationsSince, chatId)
    )
  )
  const finishedOperations = useAssistantStore(
    useShallow((state) => selectChatFinishedOperations(state.finishedOperations, chatId))
  )

  const committed = useMemo(() => committedEntries(chat, chatEvidence), [chat, chatEvidence])
  const live = useMemo(
    () =>
      liveEntries({
        liveTurn: liveTurn,
        approvals: approvals,
        operations: operations,
        operationsSince: operationsSince,
        finishedOperations: finishedOperations,
      }),
    [liveTurn, approvals, operations, operationsSince, finishedOperations]
  )
  return { committed: committed, live: live }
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
    viewport.addEventListener('scroll', trackScroll, { passive: true })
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

interface TimelineRowProps {
  entry: TimelineEntry
  committed: boolean
  onTriggerDiff?: (sql: string) => void
}

const TimelineRow = memo(function TimelineRow({
  entry,
  committed,
  onTriggerDiff,
}: TimelineRowProps) {
  return (
    <div className={committed ? 'flex flex-col ai-committed-item' : 'flex flex-col'}>
      {ENTRY_RENDERERS[entry.kind](entry, onTriggerDiff)}
    </div>
  )
})

export const AiChatMessages = memo(function AiChatMessages({
  chat,
  onTriggerDiff,
  onSuggestionFill,
}: AiChatMessagesProps) {
  const { committed, live } = useTimeline(chat)
  const { viewportRef, contentRef } = useScrollToLatest(chat)
  const isAnswering = chat.activeTurn !== null
  const isEmpty = committed.length === 0 && live.length === 0
  return (
    <div
      ref={viewportRef}
      className={joinClassNames([
        'flex flex-1 flex-col overflow-y-auto p-3.5 select-text contain-layout contain-style',
        SCROLLBAR,
      ])}
      role="log"
      aria-live="polite"
      aria-busy={isAnswering}
      aria-label={`Conversation: ${chat.title}`}
      data-testid="ai-chat-messages"
    >
      {isEmpty && <AiWelcomeState onSuggestionClick={onSuggestionFill} />}
      <div ref={contentRef} className="flex shrink-0 flex-col gap-3.5">
        {committed.map((entry) => (
          <TimelineRow
            key={entry.key}
            entry={entry}
            committed={true}
            onTriggerDiff={onTriggerDiff}
          />
        ))}
        {live.map((entry) => (
          <TimelineRow
            key={entry.key}
            entry={entry}
            committed={false}
            onTriggerDiff={onTriggerDiff}
          />
        ))}
      </div>
    </div>
  )
})
