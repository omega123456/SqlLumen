import { useRef, useCallback, type KeyboardEvent, type RefObject } from 'react'
import { ArrowUpIcon, CodeIcon, SquareIcon, XIcon } from '@phosphor-icons/react'
import { useSettingsStore } from '../../stores/settings-store'
import { useConnectionStore } from '../../stores/connection-store'
import { setDraft, stopChatTurn, useAssistantStore } from '../../stores/ai-store/sessions'
import { clearPendingAttachment } from '../../stores/ai-store/attachments'
import { Textarea } from '../common/Textarea'
import { Button } from '../common/Button'
import { joinClassNames } from '../../lib/class-names'
import {
  AI_COMPOSER_CARD,
  AI_COMPOSER_CONTEXT_ROW,
  AI_COMPOSER_FOOTER,
  AI_COMPOSER_FRAME,
  AI_COMPOSER_ROUND_SEND,
  AI_COMPOSER_ROUND_STOP,
  AI_COMPOSER_TEXTAREA,
} from '../../lib/class-names-ai'
import { FOCUS_RING } from '../../lib/focus-ring'
import { SlashCommandDropdown } from './SlashCommandDropdown'
import { MemoryScopePicker } from './MemoryScopePicker'
import { ChatAccess } from './ChatAccess'
import { ChatReasoning } from './ChatReasoning'
import { ContextMeter } from './ContextMeter'
import type { SlashCommand } from '../../lib/slash-commands'
import type { ChatSnapshot } from '../../lib/ai-commands'
import { isMemoryScope } from '../../lib/ai-memory-commands'
import { isPlainEnterKey } from '../../lib/input-events'
import { useChatSend, useRememberScopePrompt } from './ai-chat-input/use-chat-send'
import { useSlashCommandDropdown } from './ai-chat-input/use-slash-command-dropdown'
import { useTextareaAutoHeight } from './ai-chat-input/use-textarea-auto-height'
import { useComposerFocusRequest } from './ai-chat-input/use-composer-focus-request'

const SLASH_COMMAND_HINT = '(/ for commands)'
const PLACEHOLDER_HINT_GAP = '  '
const CONTEXT_ROW_LABEL = 'Selection'
const TEXTAREA_VISIBLE_ROWS = 2
const CONTEXT_ICON_SIZE = 14
const REMOVE_ICON_SIZE = 12
const SEND_ICON_SIZE = 15
const STOP_ICON_SIZE = 11
const SCOPE_PICKER_OWNED_KEYS = new Set(['Enter', 'Escape', 'ArrowUp', 'ArrowDown'])
const SLASH_COMMAND_LISTBOX_ID = 'slash-command-listbox'

interface PlaceholderInputs {
  externalPlaceholder: string | undefined
  readyPlaceholder: string
  aiEnabled: boolean
  isConfigured: boolean
}

function resolvePlaceholder(inputs: PlaceholderInputs): string {
  if (inputs.externalPlaceholder) return inputs.externalPlaceholder
  if (!inputs.aiEnabled) return 'AI is disabled — enable it in settings'
  if (!inputs.isConfigured) return 'Configure AI endpoint and model in settings'
  return inputs.readyPlaceholder
}

function slashCommandComboboxProps(
  showDropdown: boolean,
  highlightedCommand: SlashCommand | undefined
) {
  if (!showDropdown) return {}
  return {
    role: 'combobox',
    'aria-expanded': true,
    'aria-controls': SLASH_COMMAND_LISTBOX_ID,
    'aria-activedescendant': highlightedCommand
      ? `slash-cmd-${highlightedCommand.name}`
      : undefined,
  }
}

function useAiChatReadiness() {
  const aiEnabled = useSettingsStore(
    (state) =>
      (state.pendingChanges['ai.enabled'] ?? state.settings['ai.enabled'] ?? 'false') === 'true'
  )
  const hasEndpoint = useSettingsStore(
    (state) => !!(state.pendingChanges['ai.endpoint'] ?? state.settings['ai.endpoint'] ?? '')
  )
  const hasModel = useSettingsStore(
    (state) => !!(state.pendingChanges['ai.model'] ?? state.settings['ai.model'] ?? '')
  )
  const isConfigured = hasEndpoint && hasModel
  return { aiEnabled: aiEnabled, isConfigured: isConfigured, isReady: aiEnabled && isConfigured }
}

interface AttachedContextRowProps {
  sql: string
  onRemove: () => void
}

function AttachedContextRow({ sql, onRemove }: AttachedContextRowProps) {
  return (
    <div className={AI_COMPOSER_CONTEXT_ROW} data-testid="ai-context-chip">
      <CodeIcon
        size={CONTEXT_ICON_SIZE}
        aria-hidden
        className="shrink-0 text-light-primary dark:text-dark-primary"
      />
      <span className="shrink-0">{CONTEXT_ROW_LABEL}</span>
      <span
        className="min-w-0 flex-1 truncate font-mono text-light-on-surface dark:text-dark-on-surface"
        title={sql}
      >
        {sql}
      </span>
      <Button
        variant="bare"
        className={joinClassNames([
          'inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-control bg-transparent hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
        ])}
        onClick={onRemove}
        title="Remove context"
        aria-label="Remove attached SQL context"
        data-testid="ai-context-chip-remove"
      >
        <XIcon size={REMOVE_ICON_SIZE} />
      </Button>
    </div>
  )
}

interface SendOrStopButtonProps {
  isGenerating: boolean
  canSend: boolean
  onSend: () => void
  onStop: () => void
}

function SendOrStopButton({ isGenerating, canSend, onSend, onStop }: SendOrStopButtonProps) {
  if (isGenerating) {
    return (
      <Button
        variant="bare"
        className={joinClassNames([AI_COMPOSER_ROUND_STOP, FOCUS_RING])}
        onClick={onStop}
        title="Stop answering"
        aria-label="Stop answering"
        data-testid="ai-stop-button"
      >
        <SquareIcon size={STOP_ICON_SIZE} weight="fill" />
      </Button>
    )
  }
  return (
    <Button
      variant="bare"
      className={joinClassNames([AI_COMPOSER_ROUND_SEND, FOCUS_RING])}
      onClick={onSend}
      disabled={!canSend}
      title="Send (Enter)"
      aria-label="Send message"
      data-testid="ai-send-button"
    >
      <ArrowUpIcon size={SEND_ICON_SIZE} weight="bold" />
    </Button>
  )
}

interface ChatSettingsProps {
  connectionId: string
  chatId: string | null
}

function useComposerChat({ connectionId, chatId }: ChatSettingsProps): ChatSnapshot | null {
  return useAssistantStore((state) =>
    findChat(state.connections[connectionId]?.snapshot.chats, chatId)
  )
}

function ChatSettings({ connectionId, chatId }: ChatSettingsProps) {
  const chat = useComposerChat({ connectionId: connectionId, chatId: chatId })
  if (!chat) return null
  return (
    <>
      {chat.access && (
        <ChatAccess connectionId={connectionId} chatId={chat.chat} access={chat.access} />
      )}
      <ChatReasoning
        connectionId={connectionId}
        chatId={chat.chat}
        reasoning={chat.reasoning ?? null}
        disabled={Boolean(chat.activeTurn)}
      />
    </>
  )
}

function ChatContextMeter({ connectionId, chatId }: ChatSettingsProps) {
  const chat = useComposerChat({ connectionId: connectionId, chatId: chatId })
  if (!chat) return null
  return <ContextMeter connectionId={connectionId} context={chat.context} />
}

export interface AiChatInputProps {
  connectionId: string
  chatId: string | null
  connectionLabel: string
  disabled?: boolean
  placeholder?: string
}

function useStoredDraft(connectionId: string, textareaRef: RefObject<HTMLTextAreaElement | null>) {
  const value = useAssistantStore((state) => state.drafts[connectionId] ?? '')
  const resetHeight = useTextareaAutoHeight(textareaRef, value)
  const setValue = useCallback(
    (next: string | ((previous: string) => string)) => {
      const previous = useAssistantStore.getState().drafts[connectionId] ?? ''
      setDraft(connectionId, typeof next === 'function' ? next(previous) : next)
    },
    [connectionId]
  )
  const clearInput = useCallback(() => {
    setDraft(connectionId, '')
    resetHeight()
  }, [connectionId, resetHeight])
  return { value, setValue, clearInput }
}

function useHasConnectionGroup(connectionId: string | null): boolean {
  return useConnectionStore(
    (state) =>
      (connectionId ? (state.activeConnections[connectionId]?.profile?.groupId ?? null) : null) !==
      null
  )
}

function useDefaultRememberScope() {
  return useSettingsStore((state) => {
    const value = state.pendingChanges['ai.rememberScope'] ?? state.settings['ai.rememberScope']
    return isMemoryScope(value) ? value : undefined
  })
}

function useAiChatInputController(
  props: AiChatInputProps,
  textareaRef: RefObject<HTMLTextAreaElement | null>
) {
  const { connectionId, chatId } = props
  const draft = useStoredDraft(connectionId, textareaRef)
  useComposerFocusRequest(connectionId, textareaRef)
  const dropdown = useSlashCommandDropdown({ textareaRef: textareaRef, setValue: draft.setValue })
  const scopePrompt = useRememberScopePrompt({
    connectionId: connectionId,
    clearInput: draft.clearInput,
    textareaRef: textareaRef,
  })
  const isGenerating = useAssistantStore((state) =>
    isChatAnswering(state.connections[connectionId]?.snapshot.chats, chatId)
  )
  const readiness = useAiChatReadiness()
  const isInputLocked = Boolean(props.disabled) || isGenerating
  const hasDraft = draft.value.trim().length > 0
  const canSend = readiness.isReady && hasDraft && !isInputLocked
  const handleSend = useChatSend({
    connectionId: connectionId,
    chatId: chatId,
    canSend: canSend,
    draft: draft,
    askForRememberScope: scopePrompt.setPendingRememberContent,
  })

  return {
    draft,
    dropdown,
    scopePrompt,
    isGenerating,
    readiness,
    isInputLocked,
    canSend,
    handleSend,
  }
}

function findChat(chats: ChatSnapshot[] | undefined, chatId: string | null): ChatSnapshot | null {
  return chats?.find((candidate) => candidate.chat === chatId) ?? null
}

function isChatAnswering(chats: ChatSnapshot[] | undefined, chatId: string | null): boolean {
  return Boolean(findChat(chats, chatId)?.activeTurn)
}

type AiChatInputController = ReturnType<typeof useAiChatInputController>

function useChatInputKeyDown({ scopePrompt, dropdown, handleSend }: AiChatInputController) {
  const { pendingRememberContent } = scopePrompt
  const { handleDropdownKey } = dropdown
  return useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (pendingRememberContent !== null) {
        if (SCOPE_PICKER_OWNED_KEYS.has(event.key)) event.preventDefault()
        return
      }
      if (handleDropdownKey(event)) return
      if (isPlainEnterKey(event)) {
        event.preventDefault()
        handleSend()
      }
    },
    [pendingRememberContent, handleDropdownKey, handleSend]
  )
}

interface ChatInputPopupsProps {
  connectionId: string
  controller: AiChatInputController
}

function ChatInputPopups({ connectionId, controller }: ChatInputPopupsProps) {
  const { dropdown, scopePrompt } = controller
  const hasGroup = useHasConnectionGroup(connectionId)
  const defaultRememberScope = useDefaultRememberScope()
  return (
    <>
      {dropdown.showDropdown && (
        <SlashCommandDropdown
          commands={dropdown.filteredCommands}
          highlightedIndex={dropdown.highlightedIndex}
          onSelect={dropdown.selectCommand}
          onHighlightChange={dropdown.setHighlightedIndex}
        />
      )}
      {scopePrompt.pendingRememberContent !== null && (
        <MemoryScopePicker
          hasGroup={hasGroup}
          defaultScope={defaultRememberScope}
          onSelect={scopePrompt.handleScopePick}
          onCancel={scopePrompt.handleScopeCancel}
        />
      )}
    </>
  )
}

function AttachedContext({ connectionId }: { connectionId: string }) {
  const attachedContext = useAssistantStore(
    (state) => state.pendingAttachments[connectionId] ?? null
  )
  if (!attachedContext) return null
  return (
    <AttachedContextRow
      sql={attachedContext.sql}
      onRemove={() => clearPendingAttachment(connectionId)}
    />
  )
}

export function AiChatInput(props: AiChatInputProps) {
  const { connectionId, chatId, placeholder: externalPlaceholder } = props
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const controller = useAiChatInputController(props, textareaRef)
  const { draft, dropdown, readiness } = controller
  const handleKeyDown = useChatInputKeyDown(controller)
  const { setValue } = draft
  const { updateDropdown } = dropdown

  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = event.target.value
      setValue(newValue)
      updateDropdown(newValue)
    },
    [setValue, updateDropdown]
  )

  return (
    <div className={AI_COMPOSER_FRAME} data-testid="ai-chat-input">
      <div className={AI_COMPOSER_CARD}>
        <ChatInputPopups connectionId={connectionId} controller={controller} />
        <AttachedContext connectionId={connectionId} />
        <Textarea
          ref={textareaRef}
          variant="bare"
          className={AI_COMPOSER_TEXTAREA}
          value={draft.value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          {...slashCommandComboboxProps(
            dropdown.showDropdown,
            dropdown.filteredCommands[dropdown.highlightedIndex]
          )}
          placeholder={resolvePlaceholder({
            externalPlaceholder: externalPlaceholder,
            readyPlaceholder: `Ask about ${props.connectionLabel}…${PLACEHOLDER_HINT_GAP}${SLASH_COMMAND_HINT}`,
            aiEnabled: readiness.aiEnabled,
            isConfigured: readiness.isConfigured,
          })}
          disabled={controller.isInputLocked}
          rows={TEXTAREA_VISIBLE_ROWS}
          data-testid="ai-chat-textarea"
        />
        <div className={AI_COMPOSER_FOOTER}>
          {!props.disabled && <ChatSettings connectionId={connectionId} chatId={chatId} />}
          <span className="flex-1" />
          {!props.disabled && <ChatContextMeter connectionId={connectionId} chatId={chatId} />}
          <SendOrStopButton
            isGenerating={controller.isGenerating}
            canSend={controller.canSend}
            onSend={controller.handleSend}
            onStop={() => {
              if (chatId) void stopChatTurn(connectionId, chatId)
            }}
          />
        </div>
      </div>
    </div>
  )
}
