import { TrashIcon } from '@phosphor-icons/react'
import type { ChatSnapshot } from '../../../lib/ai-commands'
import { joinClassNames, SCROLLBAR } from '../../../lib/class-names'
import { ASSISTANT_DIVIDER, ASSISTANT_QUIET } from '../../../lib/class-names-assistant'
import { removeChat, selectChat } from '../../../stores/ai-store/sessions'
import { useSettingsStore } from '../../../stores/settings-store'
import { Button } from '../../common/Button'
import { IconButton } from '../../common/IconButton'
import { newestFirst } from './chat-list-model'
import { ChatRow } from './ChatRow'

const DELETE_ICON_SIZE = 14

const MENU_SURFACE =
  'absolute inset-x-2 top-10 z-20 flex animate-fade-in flex-col rounded-overlay border border-light-stroke-flyout bg-light-surface-container-high shadow-light-flyout window-blurred:animate-fade-in-paused dark:border-dark-stroke-flyout dark:bg-dark-surface-container-high dark:shadow-dark-flyout'

export interface ChatMenuProps {
  connectionId: string
  chats: ChatSnapshot[]
  selectedChatId: string | null
  onClose: () => void
}

function MenuFooter({ onClose }: Pick<ChatMenuProps, 'onClose'>) {
  const openSettings = () => {
    onClose()
    useSettingsStore.getState().openDialog('ai')
  }
  return (
    <div
      className={joinClassNames([
        'flex items-center justify-between border-t py-1.5 pr-1.5 pl-3.5',
        ASSISTANT_DIVIDER,
      ])}
    >
      <span className={joinClassNames(['text-meta', ASSISTANT_QUIET])}>
        Chats last until you disconnect
      </span>
      <Button variant="subtle" size="sm" onClick={openSettings} data-testid="ai-settings-button">
        AI settings
      </Button>
    </div>
  )
}

export function ChatMenu({ connectionId, chats, selectedChatId, onClose }: ChatMenuProps) {
  const openChat = (chatId: string) => {
    selectChat(connectionId, chatId)
    onClose()
  }
  const deleteChat = async (chatId: string) => {
    await removeChat(connectionId, chatId)
    onClose()
  }
  return (
    <div className={MENU_SURFACE} data-testid="ai-chat-menu">
      <ul
        className={joinClassNames(['flex max-h-100 flex-col overflow-y-auto p-1.5', SCROLLBAR])}
        aria-label="Chats in this connection"
      >
        {newestFirst(chats).map((chat) => (
          <ChatRow
            key={chat.chat}
            chat={chat}
            variant="titleOnly"
            isCurrent={chat.chat === selectedChatId}
            onOpen={() => openChat(chat.chat)}
          >
            <IconButton
              size="sm"
              tone="mutedAccentOnHover"
              title={`Delete chat ${chat.title}`}
              aria-label={`Delete chat ${chat.title}`}
              onClick={() => void deleteChat(chat.chat)}
              data-testid="ai-chat-delete"
            >
              <TrashIcon size={DELETE_ICON_SIZE} aria-hidden />
            </IconButton>
          </ChatRow>
        ))}
      </ul>
      <MenuFooter onClose={onClose} />
    </div>
  )
}
