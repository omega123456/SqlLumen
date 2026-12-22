import { memo, useLayoutEffect, useMemo, type ReactNode } from 'react'
import {
  useStickToBottom,
  type ScrollToBottomOptions,
  type StickToBottomOptions,
} from 'use-stick-to-bottom'
import { useShallow } from 'zustand/react/shallow'
import type {
  ApprovalSnapshot,
  ChatSnapshot,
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
  type WaitingPhase,
} from '../../stores/ai-store/sessions'
import { CompactionMarker } from './CompactionMarker'
import { InstructionsUpdatedMarker } from './InstructionsUpdatedMarker'
import { RecalledMemoriesEvidence } from './RecalledMemoriesEvidence'
import { SkillEvidence, UserSkillBubble } from './SkillEvidence'
import { AiMessageBubble } from './AiMessageBubble'
import { AiWelcomeState } from './AiWelcomeState'
import { QueryReview } from './QueryReview'
import { HookNotice, ToolEvidence } from './ToolEvidence'
import { StreamingCursor } from './StreamingCursor'
import { StepsGroup } from './StepsGroup'
import { committedEntries, liveEntries, type TimelineEntry } from './chat-timeline'

const PHASE_LABELS: Record<WaitingPhase, string> = {
  investigating: 'Investigating…',
  finalAnswer: 'Writing the answer…',
  reviewingMemories: 'Reviewing memories…',
  summarising: 'Summarising earlier messages…',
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
  onLiveStatus?: (status: HTMLParagraphElement | null) => void
}

interface EntryContext {
  chatId: string
  onTriggerDiff?: (sql: string) => void
  onLiveStatus?: (status: HTMLParagraphElement | null) => void
}

type EntryRenderer = (entry: TimelineEntry, context: EntryContext) => ReactNode

const ENTRY_RENDERERS: Record<TimelineEntry['kind'], EntryRenderer> = {
  user: (entry) => {
    if (entry.kind !== 'user') return null
    if (entry.skill) return <UserSkillBubble name={entry.skill} text={entry.text} />
    return <AiMessageBubble role="user" content={entry.text} />
  },
  skillRun: (entry) => (entry.kind === 'skillRun' ? <SkillEvidence run={entry.run} /> : null),
  recalledMemories: (entry) =>
    entry.kind === 'recalledMemories' ? (
      <RecalledMemoriesEvidence memories={entry.memories} />
    ) : null,
  instructionsUpdate: (entry) =>
    entry.kind === 'instructionsUpdate' ? (
      <InstructionsUpdatedMarker scopes={entry.scopes} />
    ) : null,
  assistant: (entry, { onTriggerDiff }) =>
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
  steps: (entry, { chatId }) =>
    entry.kind === 'steps' ? <StepsGroup chatId={chatId} group={entry} /> : null,
  readSummary: (entry) =>
    entry.kind === 'readSummary' ? (
      <p className={ASSISTANT_SUBTLE_TEXT} data-testid="ai-read-summary">
        {readSummaryLabel(entry.summary)}
      </p>
    ) : null,
  notice: (entry) => (entry.kind === 'notice' ? <HookNotice text={entry.text} /> : null),
  compaction: (entry) =>
    entry.kind === 'compaction' ? (
      <CompactionMarker record={entry.record} summary={entry.summary} />
    ) : null,
  review: (entry) =>
    entry.kind === 'review' ? (
      <QueryReview
        approval={entry.approval}
        operation={entry.operation}
        finished={entry.finished}
        stateSince={entry.stateSince}
      />
    ) : null,
  waiting: (entry, { onLiveStatus }) =>
    entry.kind === 'waiting' ? (
      <p
        ref={onLiveStatus}
        tabIndex={-1}
        className={ASSISTANT_SUBTLE_TEXT}
        data-testid="ai-turn-waiting"
      >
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

const FOLLOW_INSTANTLY: StickToBottomOptions = { initial: 'instant', resize: 'instant' }

const JUMP_TO_LATEST: ScrollToBottomOptions = { animation: 'instant', ignoreEscapes: true }

function useFollowLatest({ chat: chatId, activeTurn }: ChatSnapshot) {
  const { scrollRef, contentRef, scrollToBottom } = useStickToBottom(FOLLOW_INSTANTLY)

  useLayoutEffect(() => {
    scrollToBottom(JUMP_TO_LATEST)
  }, [chatId, scrollToBottom])

  useLayoutEffect(() => {
    if (activeTurn === null) return
    scrollToBottom(JUMP_TO_LATEST)
  }, [activeTurn, scrollToBottom])

  return { scrollRef, contentRef }
}

interface TimelineRowProps extends EntryContext {
  entry: TimelineEntry
  committed: boolean
}

const TimelineRow = memo(function TimelineRow({
  entry,
  committed,
  chatId,
  onTriggerDiff,
  onLiveStatus,
}: TimelineRowProps) {
  return (
    <div className={committed ? 'flex flex-col ai-committed-item' : 'flex flex-col'}>
      {ENTRY_RENDERERS[entry.kind](entry, { chatId, onTriggerDiff, onLiveStatus })}
    </div>
  )
})

export const AiChatMessages = memo(function AiChatMessages({
  chat,
  onTriggerDiff,
  onSuggestionFill,
  onLiveStatus,
}: AiChatMessagesProps) {
  const { committed, live } = useTimeline(chat)
  const { scrollRef, contentRef } = useFollowLatest(chat)
  const isAnswering = chat.activeTurn !== null
  const isEmpty = committed.length === 0 && live.length === 0
  const rows = [...committed, ...live]
  return (
    <div
      ref={scrollRef}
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
        {rows.map((entry, index) => (
          <TimelineRow
            key={`${chat.chat}:${entry.key}`}
            entry={entry}
            chatId={chat.chat}
            committed={index < committed.length}
            onTriggerDiff={onTriggerDiff}
            onLiveStatus={onLiveStatus}
          />
        ))}
      </div>
    </div>
  )
})
