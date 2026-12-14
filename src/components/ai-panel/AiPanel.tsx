import { useCallback, useEffect } from 'react'
import { Sparkle } from '@phosphor-icons/react'
import type { ChatSnapshot, TurnOutcome } from '../../lib/ai-commands'
import { ASSISTANT_SURFACE } from '../../lib/class-names-assistant'
import { useConnectionStore } from '../../stores/connection-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import {
  askQuestion,
  dismissConnectionError,
  ensureConnectionChat,
  setDraft,
  useAssistantStore,
  type ChatOutcome,
} from '../../stores/ai-store/sessions'
import { attachmentDiffStatus, diffAvailability } from '../../stores/ai-store/attachments'
import { useQueryStore } from '../../stores/query-store'
import { useAiDiffTrigger } from '../query-editor/ai-diff-bridge-context'
import { Button } from '../common/Button'
import { InfoBar, type InfoBarSeverity } from '../common/InfoBar'
import { AiChatInput } from './AiChatInput'
import { AiChatMessages } from './AiChatMessages'
import { AiPanelHeader } from './AiPanelHeader'
import { AiSetupRequired } from './AiSetupRequired'
import { ChatAccess } from './ChatAccess'
import { ChatSelector } from './ChatSelector'

const TITLE_PREFIX = 'AI assistant'
const TITLE_SEPARATOR = ' · '

const OUTCOME_SEVERITIES: Record<Exclude<TurnOutcome, 'answered'>, InfoBarSeverity> = {
  stopped: 'info',
  failed: 'error',
  setupRequired: 'warning',
  roundLimit: 'warning',
  evidenceExhausted: 'warning',
}

const OUTCOME_FALLBACK_MESSAGES: Record<Exclude<TurnOutcome, 'answered'>, string> = {
  stopped: 'The answer was stopped.',
  failed: 'The assistant could not answer.',
  setupRequired: 'The selected model cannot be used by the assistant.',
  roundLimit: 'The assistant reached its step limit before finishing.',
  evidenceExhausted: 'The assistant ran out of room for more evidence.',
}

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
  const editorContent = useQueryStore((state) =>
    attachment ? state.tabs[attachment.tabId]?.content : undefined
  )
  const status = attachmentDiffStatus({
    attachment: attachment,
    editorContent: editorContent,
    activeTabId: activeTabId,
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
  return status === 'available' ? handleDiff : undefined
}

function OutcomeBar({
  outcome,
  onRetry,
}: {
  outcome: ChatOutcome
  onRetry: (() => void) | undefined
}) {
  if (outcome.outcome === 'answered') return null
  const showsSettings = outcome.outcome === 'setupRequired'
  return (
    <InfoBar
      severity={OUTCOME_SEVERITIES[outcome.outcome]}
      polite
      className="mx-3.5 mt-2 shrink-0"
      message={outcome.error ?? OUTCOME_FALLBACK_MESSAGES[outcome.outcome]}
      data-testid="ai-turn-outcome"
      actions={
        <div className="flex gap-2">
          {showsSettings && (
            <Button size="sm" onClick={() => useSettingsStore.getState().openDialog('ai')}>
              AI settings
            </Button>
          )}
          {onRetry && (
            <Button size="sm" onClick={onRetry} data-testid="ai-error-retry-button">
              Ask again
            </Button>
          )}
        </div>
      }
    />
  )
}

interface RetryContext {
  connectionId: string
  chat: ChatSnapshot | null
  outcome: ChatOutcome | undefined
}

function retryHandler({ connectionId, chat, outcome }: RetryContext): (() => void) | undefined {
  const question = outcome?.question
  if (!chat) return undefined
  if (!question) return undefined
  return () =>
    void askQuestion({ connectionId: connectionId, chatId: chat.chat, question: question })
}

function PanelNotices({ connectionId, chat }: { connectionId: string; chat: ChatSnapshot | null }) {
  const error = useAssistantStore((state) => state.connectionErrors[connectionId] ?? null)
  const outcome = useAssistantStore((state) => (chat ? state.outcomes[chat.chat] : undefined))
  const retry = retryHandler({ connectionId: connectionId, chat: chat, outcome: outcome })
  return (
    <>
      {error && (
        <InfoBar
          severity="error"
          className="mx-3.5 mt-2 shrink-0"
          message={error}
          data-testid="ai-error-banner"
          actions={
            <Button size="sm" onClick={() => dismissConnectionError(connectionId)}>
              Dismiss
            </Button>
          }
        />
      )}
      {outcome && <OutcomeBar outcome={outcome} onRetry={retry} />}
    </>
  )
}

const EMPTY_CHATS: ChatSnapshot[] = []

interface ChatAreaProps {
  connectionId: string
  chat: ChatSnapshot | null
}

function ChatArea({ connectionId, chat }: ChatAreaProps) {
  const chats = useAssistantStore(
    (state) => state.connections[connectionId]?.snapshot.chats ?? EMPTY_CHATS
  )
  const chatId = chat?.chat ?? null
  const onTriggerDiff = useDiffHandler(connectionId, chatId)
  return (
    <>
      <ChatSelector connectionId={connectionId} chats={chats} selectedChatId={chatId} />
      <PanelNotices connectionId={connectionId} chat={chat} />
      {chat && (
        <AiChatMessages
          chat={chat}
          onTriggerDiff={onTriggerDiff}
          onSuggestionFill={(text) => setDraft(connectionId, text)}
        />
      )}
      {chat?.access && (
        <ChatAccess
          connectionId={connectionId}
          chatId={chat.chat}
          access={chat.access}
          reasoning={chat.reasoning ?? null}
          isStreaming={Boolean(chat.activeTurn)}
        />
      )}
    </>
  )
}

export function AiPanel({ connectionId, onClose }: AiPanelProps) {
  const label = useConnectionLabel(connectionId)
  const isConfigured = useModelConfigured()
  const chat = useSelectedChat(connectionId)
  const title = `${TITLE_PREFIX}${TITLE_SEPARATOR}${label}`

  useEffect(() => {
    void ensureConnectionChat(connectionId)
  }, [connectionId])

  return (
    <section className={ASSISTANT_SURFACE} aria-label={title} data-testid="ai-panel">
      <AiPanelHeader
        icon={<Sparkle size={16} weight="regular" />}
        title={title}
        closeLabel="Close AI assistant"
        onClose={onClose}
      />
      {isConfigured ? <ChatArea connectionId={connectionId} chat={chat} /> : <AiSetupRequired />}
      <AiChatInput
        connectionId={connectionId}
        chatId={chat?.chat ?? null}
        connectionLabel={label}
        disabled={!isConfigured}
      />
    </section>
  )
}

export default AiPanel
