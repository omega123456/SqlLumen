import { memo, useCallback, useEffect, useState } from 'react'
import type { ChatSnapshot } from '../../lib/ai-commands'
import { ASSISTANT_SURFACE } from '../../lib/class-names-assistant'
import { useConnectionStore } from '../../stores/connection-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { ensureConnectionChat, useAssistantStore } from '../../stores/ai-store/sessions'
import { attachmentDiffStatus, diffAvailability } from '../../stores/ai-store/attachments'
import { useQueryStore } from '../../stores/query-store'
import { useAiDiffTrigger } from '../query-editor/ai-diff-bridge-context'
import { AiChatInput } from './AiChatInput'
import { AiChatMessages } from './AiChatMessages'
import { AiSetupRequired } from './AiSetupRequired'
import { AssistantDock } from './dock/AssistantDock'
import { useContinueAnswer } from './dock/use-continue-answer'
import { ChatHeader } from './header/ChatHeader'
import { NewChatHome } from './NewChatHome'

const TITLE_PREFIX = 'AI assistant'
const TITLE_SEPARATOR = ' · '
const TITLE_SCROLL_DISTANCE_PX = 28

export interface AiPanelProps {
  connectionId: string
  onClose: () => void
}

function useModelConfigured(): boolean {
  return useSettingsStore((state) => {
    const hasEndpoint = (state.settings['ai.endpoint'] ?? '').trim() !== ''
    const hasModel = (state.settings['ai.model'] ?? '').trim() !== ''
    return hasEndpoint && hasModel
  })
}

function useSelectedChat(connectionId: string): ChatSnapshot | null {
  return useAssistantStore((state) => {
    const connection = state.connections[connectionId]
    if (!connection) return null
    const chats = connection.snapshot.chats
    return chats.find((chat) => chat.chat === connection.selectedChatId) ?? null
  })
}

function useConnectionLabel(connectionId: string): string {
  const assistantLabel = useAssistantStore(
    (state) => state.connections[connectionId]?.snapshot.info.label
  )
  const profileName = useConnectionStore(
    (state) => state.activeConnections[connectionId]?.profile.name
  )
  return assistantLabel ?? profileName ?? ''
}

function useDiffHandler(connectionId: string, chatId: string | null) {
  const triggerDiff = useAiDiffTrigger()
  const activeTabId = useWorkspaceStore(
    (state) => state.activeTabByConnection[connectionId] ?? null
  )
  const attachment = useAssistantStore((state) =>
    chatId ? state.chatAttachments[chatId] : undefined
  )
  const canDiff = useQueryStore((state) => {
    const editorContent = attachment ? state.tabs[attachment.tabId]?.content : undefined
    const status = attachmentDiffStatus({
      attachment: attachment,
      editorContent: editorContent,
      activeTabId: activeTabId,
    })
    return status === 'available'
  })
  const handleDiff = useCallback(
    (sql: string) => {
      if (!chatId) return
      const recheck = diffAvailability(useAssistantStore.getState(), {
        chatId: chatId,
        activeTabId: activeTabId,
      })
      if (recheck !== 'available') return
      if (!attachment) return
      triggerDiff(attachment.tabId, sql, attachment.range)
    },
    [chatId, activeTabId, attachment, triggerDiff]
  )
  return canDiff ? handleDiff : undefined
}

interface ChatAreaProps {
  connectionId: string
  connectionLabel: string
  chat: ChatSnapshot | null
  onScrollTop: (scrollTop: number) => void
}

const ChatArea = memo(function ChatArea({
  connectionId,
  connectionLabel,
  chat,
  onScrollTop,
}: ChatAreaProps) {
  const chatId = chat?.chat ?? null
  const onTriggerDiff = useDiffHandler(connectionId, chatId)
  const { continueAnswer, focusLiveStatus } = useContinueAnswer(connectionId, chatId)
  return (
    <>
      {chat && (
        <AiChatMessages
          key={chat.chat}
          chat={chat}
          home={<NewChatHome connectionId={connectionId} connectionLabel={connectionLabel} />}
          onTriggerDiff={onTriggerDiff}
          onLiveStatus={focusLiveStatus}
          onScrollTop={onScrollTop}
        />
      )}
      {!chat && <div className="flex-1" />}
      <AssistantDock
        target={{ connectionId: connectionId, chatId: chatId }}
        onContinue={() => void continueAnswer()}
      >
        <AiChatInput
          connectionId={connectionId}
          chatId={chatId}
          connectionLabel={connectionLabel}
        />
      </AssistantDock>
    </>
  )
})

function useScrolledHeader(chatId: string | null) {
  const [scrolledChatId, setScrolledChatId] = useState<string | null>(null)
  const trackScroll = useCallback(
    (scrollTop: number) => {
      const isScrolled = scrollTop > TITLE_SCROLL_DISTANCE_PX
      setScrolledChatId(isScrolled ? chatId : null)
    },
    [chatId]
  )
  const isScrolled = chatId !== null && scrolledChatId === chatId
  return { isScrolled: isScrolled, trackScroll: trackScroll }
}

export const AiPanel = memo(function AiPanel({ connectionId, onClose }: AiPanelProps) {
  const label = useConnectionLabel(connectionId)
  const isConfigured = useModelConfigured()
  const chat = useSelectedChat(connectionId)
  const { isScrolled, trackScroll } = useScrolledHeader(chat?.chat ?? null)
  const title = `${TITLE_PREFIX}${TITLE_SEPARATOR}${label}`

  useEffect(() => {
    void ensureConnectionChat(connectionId)
  }, [connectionId])

  return (
    <section className={ASSISTANT_SURFACE} aria-label={title} data-testid="ai-panel">
      <ChatHeader
        connectionId={connectionId}
        chat={chat}
        isScrolled={isConfigured && isScrolled}
        onClose={onClose}
      />
      {isConfigured && (
        <ChatArea
          connectionId={connectionId}
          connectionLabel={label}
          chat={chat}
          onScrollTop={trackScroll}
        />
      )}
      {!isConfigured && <AiSetupRequired />}
    </section>
  )
})

export default AiPanel
