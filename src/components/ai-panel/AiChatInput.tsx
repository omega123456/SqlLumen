import { useRef, useCallback, type KeyboardEvent, type RefObject } from 'react'
import { PaperPlaneRightIcon, StopIcon, XIcon } from '@phosphor-icons/react'
import { useSettingsStore } from '../../stores/settings-store'
import { useConnectionStore } from '../../stores/connection-store'
import { setDraft, stopChatTurn, useAssistantStore } from '../../stores/ai-store/sessions'
import { clearPendingAttachment } from '../../stores/ai-store/attachments'
import { Textarea } from '../common/Textarea'
import { Button } from '../common/Button'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import { FOCUS_RING } from '../../lib/focus-ring'
import { SlashCommandDropdown } from './SlashCommandDropdown'
import { MemoryScopePicker } from './MemoryScopePicker'
import type { SlashCommand } from '../../lib/slash-commands'
import type { ChatSnapshot } from '../../lib/ai-commands'
import { isMemoryScope } from '../../lib/ai-memory-commands'
import { isPlainEnterKey } from '../../lib/input-events'
import { useChatSend, useRememberScopePrompt } from './ai-chat-input/use-chat-send'
import { useSlashCommandDropdown } from './ai-chat-input/use-slash-command-dropdown'
import { useTextareaAutoHeight } from './ai-chat-input/use-textarea-auto-height'

const CONTEXT_CHIP_MAX_LENGTH = 60
const TRUNCATION_ELLIPSIS = '...'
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

function truncateContextSql(sql: string): string {
  if (sql.length <= CONTEXT_CHIP_MAX_LENGTH) return sql
  return sql.slice(0, CONTEXT_CHIP_MAX_LENGTH - TRUNCATION_ELLIPSIS.length) + TRUNCATION_ELLIPSIS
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

interface AttachedContextChipProps {
  sql: string
  onRemove: () => void
}

function AttachedContextChip({ sql, onRemove }: AttachedContextChipProps) {
  return (
    <div
      className="inline-flex h-6.5 max-w-full items-center gap-1.5 self-start rounded-control border border-light-stroke-card bg-light-fill-control pr-0.5 pl-2 dark:border-dark-stroke-card dark:bg-dark-fill-control"
      data-testid="ai-context-chip"
    >
      <span
        className="min-w-0 truncate font-mono text-size-caption text-light-on-surface-variant dark:text-dark-on-surface-variant"
        title={sql}
      >
        {truncateContextSql(sql)}
      </span>
      <Button
        variant="bare"
        className={joinClassNames([
          'inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-track bg-transparent p-0 text-light-on-surface-variant transition-color-and-bg duration-150 hover:bg-light-fill-subtle-hover hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:bg-dark-fill-subtle-hover dark:hover:text-dark-on-surface',
          FOCUS_RING,
        ])}
        onClick={onRemove}
        title="Remove context"
        aria-label="Remove attached SQL context"
        data-testid="ai-context-chip-remove"
      >
        <XIcon size={12} />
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
        variant="danger"
        iconOnly
        onClick={onStop}
        title="Stop answering"
        aria-label="Stop answering"
        data-testid="ai-stop-button"
      >
        <StopIcon size={16} weight="fill" />
      </Button>
    )
  }
  return (
    <Button
      variant="accent"
      iconOnly
      onClick={onSend}
      disabled={!canSend}
      title="Send message"
      aria-label="Send message"
      data-testid="ai-send-button"
    >
      <PaperPlaneRightIcon size={16} weight="regular" />
    </Button>
  )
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

function isChatAnswering(chats: ChatSnapshot[] | undefined, chatId: string | null): boolean {
  const chat = chats?.find((candidate) => candidate.chat === chatId)
  return Boolean(chat?.activeTurn)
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
  const attachedContext = useAssistantStore(
    (state) => state.pendingAttachments[connectionId] ?? null
  )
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
      {attachedContext && (
        <AttachedContextChip
          sql={attachedContext.sql}
          onRemove={() => clearPendingAttachment(connectionId)}
        />
      )}
    </>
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
    <div
      className="flex shrink-0 flex-row items-end gap-1.5 border-t border-light-stroke-divider bg-light-surface-container p-2.5 dark:border-dark-stroke-divider dark:bg-dark-surface-container"
      data-testid="ai-chat-input"
    >
      <div className="relative flex min-w-0 flex-1 flex-col gap-2">
        <ChatInputPopups connectionId={connectionId} controller={controller} />
        <Textarea
          ref={textareaRef}
          variant="fixedSize"
          className={joinClassNames(['max-h-35 min-h-control overflow-y-auto', SCROLLBAR])}
          value={draft.value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          {...slashCommandComboboxProps(
            dropdown.showDropdown,
            dropdown.filteredCommands[dropdown.highlightedIndex]
          )}
          placeholder={resolvePlaceholder({
            externalPlaceholder: externalPlaceholder,
            readyPlaceholder: `Ask about ${props.connectionLabel}…`,
            aiEnabled: readiness.aiEnabled,
            isConfigured: readiness.isConfigured,
          })}
          disabled={controller.isInputLocked}
          rows={1}
          data-testid="ai-chat-textarea"
        />
      </div>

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
