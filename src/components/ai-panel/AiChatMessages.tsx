import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  type ReactNode,
  type RefObject,
  type UIEvent,
} from 'react'
import {
  useStickToBottom,
  type ScrollToBottomOptions,
  type StickToBottomOptions,
  type StickToBottomState,
} from 'use-stick-to-bottom'
import { useShallow } from 'zustand/react/shallow'
import type { ChatSnapshot, RecordedResult } from '../../lib/ai-commands'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import { useAssistantStore, type LiveTurn } from '../../stores/ai-store/sessions'
import { committedEntries, liveEntries } from './chat-timeline'
import { ConversationTurn } from './conversation/ConversationTurn'
import {
  conversationTurns,
  withUnsavedQuestion,
  type ConversationTurn as Turn,
} from './conversation/conversation-turns'
import type { LiveStatusListener } from './conversation/WorkSummary'
import { useChatOperations } from './use-chat-operations'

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

interface Conversation {
  committed: Turn[]
  live: Turn[]
  isActive: boolean
}

function isTurnActive(chat: ChatSnapshot, liveTurn: LiveTurn | undefined): boolean {
  if (liveTurn) return !liveTurn.finished
  return chat.activeTurn !== null
}

function useConversation(chat: ChatSnapshot): Conversation {
  const chatId = chat.chat
  const evidence = useAssistantStore(
    useShallow((state) => selectChatEvidence(state.evidence, chatId))
  )
  const liveTurn = useAssistantStore((state) => state.liveTurns[chatId])
  const outcome = useAssistantStore((state) => state.outcomes[chatId])
  const operations = useChatOperations(chatId)

  const saved = useMemo(() => conversationTurns(committedEntries(chat, evidence)), [chat, evidence])
  const live = useMemo(
    () => conversationTurns(liveEntries({ ...operations, liveTurn: liveTurn })),
    [operations, liveTurn]
  )
  const committed = useMemo(
    () => (live.length > 0 ? saved : withUnsavedQuestion(saved, outcome)),
    [saved, live, outcome]
  )
  return { committed: committed, live: live, isActive: isTurnActive(chat, liveTurn) }
}

const FOLLOW_INSTANTLY: StickToBottomOptions = { initial: 'instant', resize: 'instant' }

const JUMP_TO_LATEST: ScrollToBottomOptions = { animation: 'instant', ignoreEscapes: true }

function useKeepLatestAboveDock(
  logRef: RefObject<HTMLElement | null>,
  followState: StickToBottomState
) {
  useEffect(() => {
    const log = logRef.current
    if (!log) return
    const observer = new ResizeObserver(() => {
      if (followState.isAtBottom) log.scrollTop = log.scrollHeight
    })
    observer.observe(log)
    return () => observer.disconnect()
  }, [logRef, followState])
}

function useFollowLatest({ chat: chatId, activeTurn }: ChatSnapshot) {
  const { scrollRef, contentRef, scrollToBottom, state } = useStickToBottom(FOLLOW_INSTANTLY)

  useLayoutEffect(() => {
    scrollToBottom(JUMP_TO_LATEST)
  }, [chatId, scrollToBottom])

  useLayoutEffect(() => {
    if (activeTurn === null) return
    scrollToBottom(JUMP_TO_LATEST)
  }, [activeTurn, scrollToBottom])

  useKeepLatestAboveDock(scrollRef, state)

  return { scrollRef, contentRef }
}

export interface AiChatMessagesProps {
  chat: ChatSnapshot
  home: ReactNode
  onTriggerDiff?: (sql: string) => void
  onLiveStatus?: LiveStatusListener
  onScrollTop?: (scrollTop: number) => void
}

export const AiChatMessages = memo(function AiChatMessages({
  chat,
  home,
  onTriggerDiff,
  onLiveStatus,
  onScrollTop,
}: AiChatMessagesProps) {
  const { committed, live, isActive } = useConversation(chat)
  const { scrollRef, contentRef } = useFollowLatest(chat)
  const turns = [...committed, ...live]
  const reportScroll = (event: UIEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    onScrollTop?.(event.currentTarget.scrollTop)
  }
  return (
    <div
      ref={scrollRef}
      className={joinClassNames([
        'flex-1 overflow-y-auto pb-5 select-text contain-layout contain-style',
        SCROLLBAR,
      ])}
      role="log"
      aria-live="polite"
      aria-busy={chat.activeTurn !== null}
      aria-label={`Conversation: ${chat.title}`}
      onScroll={reportScroll}
      data-testid="ai-chat-messages"
    >
      <div ref={contentRef} className="flex flex-col">
        {turns.length === 0 && home}
        {turns.map((turn, index) => {
          const isCommitted = index < committed.length
          return (
            <ConversationTurn
              key={index}
              chatId={chat.chat}
              turn={turn}
              isActive={isActive && !isCommitted}
              isCommitted={isCommitted}
              onTriggerDiff={onTriggerDiff}
              onLiveStatus={onLiveStatus}
            />
          )
        })}
      </div>
    </div>
  )
})
