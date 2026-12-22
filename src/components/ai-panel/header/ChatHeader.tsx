import { useCallback, useRef, useState, type KeyboardEvent } from 'react'
import { CaretDownIcon, PlusIcon, XIcon } from '@phosphor-icons/react'
import type { ChatSnapshot } from '../../../lib/ai-commands'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_DIVIDER,
  ASSISTANT_INLINE_BUTTON,
  ASSISTANT_QUIET,
  ASSISTANT_STRONG,
} from '../../../lib/class-names-assistant'
import { useDismissOnOutsideClick } from '../../../hooks/use-dismiss-on-outside-click'
import { newChat, useAssistantStore } from '../../../stores/ai-store/sessions'
import { Button } from '../../common/Button'
import { IconButton } from '../../common/IconButton'
import { ChatMenu } from './ChatMenu'

const HEADER_ICON_SIZE = 16
const CARET_SIZE = 12
const PANEL_TITLE = 'Assistant'
const NO_CHATS: ChatSnapshot[] = []

const HEADER_EDGES: Record<'scrolled' | 'top', string> = {
  scrolled: ASSISTANT_DIVIDER,
  top: 'border-transparent',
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
  const closeOnEscape = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isOpen) return
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  return {
    isOpen: isOpen,
    triggerRef: triggerRef,
    menuRef: menuRef,
    toggle: () => setIsOpen((open) => !open),
    close: close,
    closeOnEscape: closeOnEscape,
  }
}

function menuLabel(chat: ChatSnapshot | null, isScrolled: boolean): string {
  if (!chat) return `${PANEL_TITLE}. Choose a chat`
  if (isScrolled) return `${chat.title}. Choose a chat`
  return `${PANEL_TITLE}, chat: ${chat.title}. Choose a chat`
}

type HeaderActionsProps = Pick<ChatHeaderProps, 'connectionId' | 'onClose'>

function HeaderActions({ connectionId, onClose }: HeaderActionsProps) {
  return (
    <>
      <IconButton
        title="New chat"
        aria-label="New chat"
        onClick={() => void newChat(connectionId)}
        data-testid="ai-new-chat"
      >
        <PlusIcon size={HEADER_ICON_SIZE} aria-hidden />
      </IconButton>
      <IconButton
        title="Close AI assistant"
        aria-label="Close AI assistant"
        onClick={onClose}
        data-testid="ai-close-button"
      >
        <XIcon size={HEADER_ICON_SIZE} aria-hidden />
      </IconButton>
    </>
  )
}

export interface ChatHeaderProps {
  connectionId: string
  chat: ChatSnapshot | null
  isScrolled: boolean
  onClose: () => void
}

export function ChatHeader({ connectionId, chat, isScrolled, onClose }: ChatHeaderProps) {
  const chats = useAssistantStore(
    (state) => state.connections[connectionId]?.snapshot.chats ?? NO_CHATS
  )
  const { isOpen, triggerRef, menuRef, toggle, close, closeOnEscape } = useChatMenu()
  const title = isScrolled ? (chat?.title ?? PANEL_TITLE) : PANEL_TITLE
  return (
    <div
      ref={menuRef}
      onKeyDown={closeOnEscape}
      className={joinClassNames([
        'relative flex h-command-bar shrink-0 items-center gap-1 border-b pr-2 pl-2.5',
        HEADER_EDGES[isScrolled ? 'scrolled' : 'top'],
      ])}
      data-testid="ai-panel-header"
    >
      <h2 className="flex min-w-0 flex-1">
        <Button
          ref={triggerRef}
          variant="bare"
          aria-haspopup="true"
          aria-expanded={isOpen}
          aria-label={menuLabel(chat, isScrolled)}
          onClick={toggle}
          className={joinClassNames([
            ASSISTANT_INLINE_BUTTON,
            'min-w-0 text-body font-semibold',
            ASSISTANT_STRONG,
          ])}
          data-testid="ai-chat-selector-trigger"
        >
          <span className="truncate">{title}</span>
          <CaretDownIcon
            size={CARET_SIZE}
            className={joinClassNames(['shrink-0', ASSISTANT_QUIET])}
            aria-hidden
          />
        </Button>
      </h2>
      <HeaderActions connectionId={connectionId} onClose={onClose} />
      {isOpen && (
        <ChatMenu
          connectionId={connectionId}
          chats={chats}
          selectedChatId={chat?.chat ?? null}
          onClose={close}
        />
      )}
    </div>
  )
}
