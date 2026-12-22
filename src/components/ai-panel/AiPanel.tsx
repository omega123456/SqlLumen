import { memo, useCallback, useEffect, useRef } from 'react'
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
  type QuestionSubmission,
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
import { ChatSelector } from './ChatSelector'

const TITLE_PREFIX = 'AI assistant'
const TITLE_SEPARATOR = ' · '
export const CONTINUE_QUESTION = 'Continue from where you stopped.'

const OUTCOME_SEVERITIES: Record<Exclude<TurnOutcome, 'answered'>, InfoBarSeverity> = {
  stopped: 'info',
  failed: 'error',
  setupRequired: 'warning',
  roundLimit: 'warning',
  evidenceExhausted: 'warning',
  outputLimit: 'warning',
}

const OUTCOME_FALLBACK_MESSAGES: Record<VisibleOutcome, (outcome: ChatOutcome) => string> = {
  stopped: () => 'The answer was stopped.',
  failed: () => 'The assistant could not answer.',
  setupRequired: () => 'The selected model cannot be used by the assistant.',
  roundLimit: ({ roundLimit }) =>
    `The assistant used all ${roundLimit} steps before it could finish.`,
  evidenceExhausted: () => 'The assistant ran out of room for more evidence.',
  outputLimit: () => 'The answer was cut off.',
}

type VisibleOutcome = Exclude<TurnOutcome, 'answered'>
type OutcomeAction = 'settings' | 'retry' | 'continue'

const OUTCOME_ACTIONS: Record<VisibleOutcome, OutcomeAction[]> = {
  stopped: ['retry'],
  failed: ['retry'],
  setupRequired: ['settings', 'retry'],
  roundLimit: ['settings', 'continue'],
  evidenceExhausted: ['retry'],
  outputLimit: ['continue'],
}

function canContinue(outcome: ChatOutcome | undefined): boolean {
  if (!outcome) return false
  if (outcome.outcome === 'answered') return false
  return OUTCOME_ACTIONS[outcome.outcome].includes('continue')
}

const ACTION_BUTTONS = {
  settings: { label: 'AI settings', variant: 'default' },
  retry: { label: 'Ask again', variant: 'default', testId: 'ai-error-retry-button' },
  continue: { label: 'Continue', variant: 'accent' },
} as const satisfies Record<
  OutcomeAction,
  {
    label: string
    variant: 'default' | 'accent'
    testId?: string
  }
>

function openAiSettings(): void {
  useSettingsStore.getState().openDialog('ai')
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

type OutcomeHandlers = Record<OutcomeAction, (() => void) | undefined>

function OutcomeActionButton({ action, onClick }: { action: OutcomeAction; onClick?: () => void }) {
  if (!onClick) return null
  const button = ACTION_BUTTONS[action]
  return (
    <Button
      size="sm"
      variant={button.variant}
      onClick={onClick}
      data-testid={'testId' in button ? button.testId : undefined}
    >
      {button.label}
    </Button>
  )
}

function OutcomeBar({ outcome, handlers }: { outcome: ChatOutcome; handlers: OutcomeHandlers }) {
  if (outcome.outcome === 'answered') return null
  const message = outcome.error ?? OUTCOME_FALLBACK_MESSAGES[outcome.outcome](outcome)
  return (
    <InfoBar
      severity={OUTCOME_SEVERITIES[outcome.outcome]}
      polite
      className="mx-3.5 mt-2 shrink-0"
      message={message}
      data-testid="ai-turn-outcome"
      actions={
        <div className="flex gap-2">
          {OUTCOME_ACTIONS[outcome.outcome].map((action) => (
            <OutcomeActionButton key={action} action={action} onClick={handlers[action]} />
          ))}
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
  if (!chat) return undefined
  if (!outcome?.question) return undefined
  const submission: QuestionSubmission = {
    connectionId: connectionId,
    chatId: chat.chat,
    question: outcome.question,
    skill: outcome.skill ?? undefined,
  }
  return () => void askQuestion(submission)
}

function PanelNotices({
  connectionId,
  chat,
  onContinue,
}: ChatAreaProps & { onContinue: () => void }) {
  const error = useAssistantStore((state) => state.connectionErrors[connectionId] ?? null)
  const outcome = useAssistantStore((state) => (chat ? state.outcomes[chat.chat] : undefined))
  const handlers = {
    settings: openAiSettings,
    retry: retryHandler({ connectionId: connectionId, chat: chat, outcome: outcome }),
    continue: onContinue,
  }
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
      {outcome && <OutcomeBar outcome={outcome} handlers={handlers} />}
    </>
  )
}

const EMPTY_CHATS: ChatSnapshot[] = []

interface ChatAreaProps {
  connectionId: string
  chat: ChatSnapshot | null
}

function useContinueAnswer(connectionId: string, chatId: string | null) {
  const pendingFocus = useRef<string | null>(null)
  const continueAnswer = async () => {
    if (!chatId) return
    if (!canContinue(useAssistantStore.getState().outcomes[chatId])) return
    pendingFocus.current = chatId
    const started = await askQuestion({
      connectionId: connectionId,
      chatId: chatId,
      question: CONTINUE_QUESTION,
    })
    if (!started) pendingFocus.current = null
  }
  const focusLiveStatus = useCallback(
    (status: HTMLParagraphElement | null) => {
      const pendingForChat = pendingFocus.current === chatId
      if (!status) return
      if (!pendingForChat) return
      pendingFocus.current = null
      status.focus()
    },
    [chatId]
  )
  return { continueAnswer, focusLiveStatus }
}

const ChatArea = memo(function ChatArea({ connectionId, chat }: ChatAreaProps) {
  const chats = useAssistantStore(
    (state) => state.connections[connectionId]?.snapshot.chats ?? EMPTY_CHATS
  )
  const chatId = chat?.chat ?? null
  const onTriggerDiff = useDiffHandler(connectionId, chatId)
  const { continueAnswer, focusLiveStatus } = useContinueAnswer(connectionId, chatId)
  const handleSuggestionFill = useCallback(
    (text: string) => setDraft(connectionId, text),
    [connectionId]
  )
  return (
    <>
      <ChatSelector connectionId={connectionId} chats={chats} selectedChatId={chatId} />
      <PanelNotices connectionId={connectionId} chat={chat} onContinue={continueAnswer} />
      {chat && (
        <AiChatMessages
          chat={chat}
          onTriggerDiff={onTriggerDiff}
          onSuggestionFill={handleSuggestionFill}
          onLiveStatus={focusLiveStatus}
        />
      )}
    </>
  )
})

export const AiPanel = memo(function AiPanel({ connectionId, onClose }: AiPanelProps) {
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
})

export default AiPanel
