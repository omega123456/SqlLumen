import { useCallback, useRef, useState, type KeyboardEvent } from 'react'
import { CaretDown, ChatCircleText, Plus, Trash } from '@phosphor-icons/react'
import type { ChatSnapshot } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import { ASSISTANT_CONTEXT_ROW } from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import { useDismissOnOutsideClick } from '../../hooks/use-dismiss-on-outside-click'
import { newChat, removeChat, selectChat } from '../../stores/ai-store/sessions'
import { Button } from '../common/Button'
import { ElevatedSurface } from '../common/ElevatedSurface'
import { IconButton } from '../common/IconButton'

const CONTEXT_TRIGGER =
  'flex min-w-0 cursor-pointer items-center gap-1.75 rounded-control bg-transparent px-1 py-0.5 text-meta text-light-on-surface-variant hover:bg-light-fill-subtle-hover hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:bg-dark-fill-subtle-hover dark:hover:text-dark-on-surface'

const CHAT_OPTION_STATES: Record<'selected' | 'idle', string> = {
  selected: 'font-semibold text-light-primary dark:text-dark-primary',
  idle: 'text-light-on-surface dark:text-dark-on-surface',
}

const NO_CHAT_TITLE = 'No chat'

export interface ChatSelectorProps {
  connectionId: string
  chats: ChatSnapshot[]
  selectedChatId: string | null
}

interface ChatOptionProps {
  chat: ChatSnapshot
  isSelected: boolean
  onSelect: () => void
  onDelete: () => void
}

function ChatOption({ chat, isSelected, onSelect, onDelete }: ChatOptionProps) {
  return (
    <li className="flex items-center gap-1" data-testid="ai-chat-option">
      <Button
        variant="bare"
        className={joinClassNames([
          'flex min-w-0 flex-1 cursor-pointer items-center truncate rounded-control px-2 py-1.5 text-left text-body hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
          CHAT_OPTION_STATES[isSelected ? 'selected' : 'idle'],
        ])}
        aria-current={isSelected ? 'true' : undefined}
        onClick={onSelect}
      >
        {chat.title}
      </Button>
      <IconButton
        size="sm"
        title={`Delete chat ${chat.title}`}
        aria-label={`Delete chat ${chat.title}`}
        onClick={onDelete}
        data-testid="ai-chat-delete"
      >
        <Trash size={14} />
      </IconButton>
    </li>
  )
}

function useChatMenu() {
  const [isOpen, setIsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => {
    setIsOpen(false)
    triggerRef.current?.focus()
  }, [])
  useDismissOnOutsideClick({ ref: menuRef, active: isOpen, onDismiss: () => setIsOpen(false) })
  return { isOpen, setIsOpen, triggerRef, menuRef, close }
}

interface ChatMenuProps extends ChatSelectorProps {
  onClose: () => void
}

function ChatMenu({ connectionId, chats, selectedChatId, onClose }: ChatMenuProps) {
  const deleteChat = async (chatId: string) => {
    await removeChat(connectionId, chatId)
    onClose()
  }
  return (
    <ElevatedSurface
      className="absolute top-popover-offset left-0 z-20 w-64 max-w-viewport-cap p-1"
      data-testid="ai-chat-menu"
    >
      <ul aria-label="Chats in this connection" className="flex flex-col">
        {chats.map((chat) => (
          <ChatOption
            key={chat.chat}
            chat={chat}
            isSelected={chat.chat === selectedChatId}
            onSelect={() => {
              selectChat(connectionId, chat.chat)
              onClose()
            }}
            onDelete={() => void deleteChat(chat.chat)}
          />
        ))}
      </ul>
    </ElevatedSurface>
  )
}

export function ChatSelector(props: ChatSelectorProps) {
  const { connectionId, chats, selectedChatId } = props
  const { isOpen, setIsOpen, triggerRef, menuRef, close } = useChatMenu()
  const selected = chats.find((chat) => chat.chat === selectedChatId) ?? null
  const title = selected?.title ?? NO_CHAT_TITLE

  const handleWrapperKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isOpen) return
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }

  return (
    <div className={ASSISTANT_CONTEXT_ROW} data-testid="ai-chat-selector">
      <div className="relative min-w-0" ref={menuRef} onKeyDown={handleWrapperKeyDown}>
        <Button
          ref={triggerRef}
          variant="bare"
          className={joinClassNames([CONTEXT_TRIGGER, FOCUS_RING])}
          aria-haspopup="true"
          aria-expanded={isOpen}
          aria-label={`Chat: ${title}. Choose a chat`}
          onClick={() => setIsOpen((open) => !open)}
          data-testid="ai-chat-selector-trigger"
        >
          <ChatCircleText size={14} aria-hidden />
          <span className="truncate">{title}</span>
          <CaretDown size={12} aria-hidden />
        </Button>
        {isOpen && <ChatMenu {...props} onClose={close} />}
      </div>
      <Button
        variant="bare"
        className={joinClassNames([CONTEXT_TRIGGER, FOCUS_RING])}
        onClick={() => void newChat(connectionId)}
        data-testid="ai-new-chat"
      >
        <Plus size={14} aria-hidden />
        New chat
      </Button>
    </div>
  )
}
