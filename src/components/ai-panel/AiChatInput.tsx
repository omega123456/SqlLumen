import { useRef, useCallback, type KeyboardEvent, type RefObject } from 'react'
import { useSettingsStore } from '../../stores/settings-store'
import { useConnectionStore } from '../../stores/connection-store'
import { setDraft, stopChatTurn, useAssistantStore } from '../../stores/ai-store/sessions'
import { Textarea } from '../common/Textarea'
import {
  AI_COMPOSER_CARD,
  AI_COMPOSER_FOOTER,
  AI_COMPOSER_FRAME,
  AI_COMPOSER_TEXTAREA,
} from '../../lib/class-names-ai'
import { SlashCommandDropdown } from './SlashCommandDropdown'
import { SLASH_LISTBOX_ID, slashOptionId } from './slash-menu-model'
import {
  AttachedContext,
  ChatInstructions,
  SendOrStopButton,
} from './ai-chat-input/ComposerControls'
import { resolvePlaceholder } from './ai-chat-input/composer-placeholder'
import { ComposerCommandChip } from './ai-chat-input/ComposerCommandChip'
import { useComposerCommand, useComposerSlashItems } from './ai-chat-input/use-composer-command'
import { MemoryScopePicker } from './MemoryScopePicker'
import { ChatAccess } from './ChatAccess'
import { ChatReasoning } from './ChatReasoning'
import { ContextMeter } from './ContextMeter'
import type { SlashMenuItem } from '../../lib/slash-commands'
import type { ChatSnapshot } from '../../lib/ai-commands'
import { isMemoryScope } from '../../lib/ai-memory-commands'
import { isPlainEnterKey } from '../../lib/input-events'
import { useChatSend, useRememberScopePrompt } from './ai-chat-input/use-chat-send'
import { useSlashCommandDropdown } from './ai-chat-input/use-slash-command-dropdown'
import { useTextareaAutoHeight } from './ai-chat-input/use-textarea-auto-height'
import { useComposerFocusRequest } from './ai-chat-input/use-composer-focus-request'

const SKILLS_SECTION = 'ai-skills'
const TEXTAREA_VISIBLE_ROWS = 2
const SCOPE_PICKER_OWNED_KEYS = new Set(['Enter', 'Escape', 'ArrowUp', 'ArrowDown'])

function slashCommandComboboxProps(
  showDropdown: boolean,
  highlightedItem: SlashMenuItem | undefined
) {
  if (!showDropdown) return {}
  return {
    role: 'combobox',
    'aria-expanded': true,
    'aria-controls': SLASH_LISTBOX_ID,
    'aria-activedescendant': highlightedItem ? slashOptionId(highlightedItem) : undefined,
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
  const storedDraft = useStoredDraft(connectionId, textareaRef)
  useComposerFocusRequest(connectionId, textareaRef)
  const composerCommand = useComposerCommand(connectionId, textareaRef)
  const items = useComposerSlashItems(connectionId)
  const dropdown = useSlashCommandDropdown({ items: items, onPick: composerCommand.pick })
  const { clearInput: clearText } = storedDraft
  const { clear: clearCommand } = composerCommand
  const clearComposer = useCallback(() => {
    clearText()
    clearCommand()
  }, [clearText, clearCommand])
  const draft = { ...storedDraft, clearInput: clearComposer }
  const scopePrompt = useRememberScopePrompt({
    connectionId: connectionId,
    clearInput: clearComposer,
    textareaRef: textareaRef,
  })
  const isGenerating = useAssistantStore((state) =>
    isChatAnswering(state.connections[connectionId]?.snapshot.chats, chatId)
  )
  const readiness = useAiChatReadiness()
  const isInputLocked = Boolean(props.disabled) || isGenerating
  const hasDraft = draft.value.trim().length > 0
  const hasCommand = composerCommand.command !== null
  const hasInput = hasDraft || hasCommand
  const canSend = readiness.isReady && hasInput && !isInputLocked
  const handleSend = useChatSend({
    connectionId: connectionId,
    chatId: chatId,
    canSend: canSend,
    draft: draft,
    askForRememberScope: scopePrompt.setPendingRememberContent,
    command: composerCommand.command,
    items: items,
  })

  return {
    draft,
    dropdown,
    composerCommand,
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

function removesCommand(
  event: KeyboardEvent<HTMLTextAreaElement>,
  controller: AiChatInputController
): boolean {
  const isBackspace = event.key === 'Backspace'
  const isEmpty = controller.draft.value === ''
  return isBackspace && isEmpty && controller.composerCommand.command !== null
}

function useChatInputKeyDown(controller: AiChatInputController) {
  const { scopePrompt, dropdown, handleSend } = controller
  const { pendingRememberContent } = scopePrompt
  const { handleDropdownKey } = dropdown
  return useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (pendingRememberContent !== null) {
        if (SCOPE_PICKER_OWNED_KEYS.has(event.key)) event.preventDefault()
        return
      }
      if (removesCommand(event, controller)) {
        event.preventDefault()
        controller.composerCommand.clear()
        return
      }
      if (handleDropdownKey(event)) return
      if (isPlainEnterKey(event)) {
        event.preventDefault()
        handleSend()
      }
    },
    [pendingRememberContent, handleDropdownKey, handleSend, controller]
  )
}

interface ChatInputPopupsProps {
  connectionId: string
  connectionLabel: string
  controller: AiChatInputController
}

function ChatInputPopups({ connectionId, connectionLabel, controller }: ChatInputPopupsProps) {
  const { dropdown, scopePrompt } = controller
  const hasGroup = useHasConnectionGroup(connectionId)
  const defaultRememberScope = useDefaultRememberScope()
  return (
    <>
      {showsSlashMenu(controller) && (
        <SlashCommandDropdown
          query={dropdown.query}
          matches={dropdown.matches}
          highlightedIndex={dropdown.highlightedIndex}
          connectionLabel={connectionLabel}
          onSelect={dropdown.selectCommand}
          onHighlightChange={dropdown.setHighlightedIndex}
          onManageSkills={() => useSettingsStore.getState().openDialog(SKILLS_SECTION)}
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

function showsSlashMenu(controller: AiChatInputController): boolean {
  const noCommandChosen = controller.composerCommand.command === null
  return controller.dropdown.showDropdown && noCommandChosen
}

function ComposerCommandRow({ controller }: { controller: AiChatInputController }) {
  const { command, clear } = controller.composerCommand
  if (!command) return null
  return <ComposerCommandChip command={command} onRemove={clear} />
}

interface ComposerFooterProps {
  props: AiChatInputProps
  controller: AiChatInputController
}

function ComposerFooter({ props, controller }: ComposerFooterProps) {
  const { connectionId, chatId } = props
  const showsChatControls = !props.disabled
  return (
    <div className={AI_COMPOSER_FOOTER}>
      {showsChatControls && <ChatSettings connectionId={connectionId} chatId={chatId} />}
      <span className="flex-1" />
      {showsChatControls && <ChatInstructions connectionId={connectionId} />}
      {showsChatControls && <ChatContextMeter connectionId={connectionId} chatId={chatId} />}
      <SendOrStopButton
        isGenerating={controller.isGenerating}
        canSend={controller.canSend}
        onSend={controller.handleSend}
        onStop={() => {
          if (chatId) void stopChatTurn(connectionId, chatId)
        }}
      />
    </div>
  )
}

export function AiChatInput(props: AiChatInputProps) {
  const { connectionId, placeholder: externalPlaceholder } = props
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const controller = useAiChatInputController(props, textareaRef)
  const { draft, dropdown, readiness, composerCommand } = controller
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
        <ChatInputPopups
          connectionId={connectionId}
          connectionLabel={props.connectionLabel}
          controller={controller}
        />
        <AttachedContext connectionId={connectionId} />
        <ComposerCommandRow controller={controller} />
        <Textarea
          ref={textareaRef}
          variant="bare"
          className={AI_COMPOSER_TEXTAREA}
          value={draft.value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          {...slashCommandComboboxProps(showsSlashMenu(controller), dropdown.highlightedItem)}
          placeholder={resolvePlaceholder({
            command: composerCommand.command,
            externalPlaceholder: externalPlaceholder,
            connectionLabel: props.connectionLabel,
            aiEnabled: readiness.aiEnabled,
            isConfigured: readiness.isConfigured,
          })}
          disabled={controller.isInputLocked}
          rows={TEXTAREA_VISIBLE_ROWS}
          data-testid="ai-chat-textarea"
        />
        <ComposerFooter props={props} controller={controller} />
      </div>
    </div>
  )
}
