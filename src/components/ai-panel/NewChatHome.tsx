import { ArrowRightIcon } from '@phosphor-icons/react'
import { useMemo } from 'react'
import type { ChatSnapshot } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  ASSISTANT_ACCENT,
  ASSISTANT_QUIET,
  ASSISTANT_ROW_BUTTON,
  ASSISTANT_STRONG,
} from '../../lib/class-names-assistant'
import { requestComposerFocus } from '../../stores/ai-store/activity'
import { selectChat, useAssistantStore } from '../../stores/ai-store/sessions'
import { useQueryStore } from '../../stores/query-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { Button } from '../common/Button'
import { ChatRow } from './header/ChatRow'
import { hasMessages, newestFirst } from './header/chat-list-model'
import { applySuggestion, homeSuggestions, type OpenQuery } from './home-suggestions'

const ARROW_SIZE = 14
const NO_CHATS: ChatSnapshot[] = []

function useOpenQuery(connectionId: string): OpenQuery | null {
  const tabId = useWorkspaceStore((state) => state.activeTabByConnection[connectionId] ?? null)
  const label = useWorkspaceStore(
    (state) => state.tabsByConnection[connectionId]?.find((tab) => tab.id === tabId)?.label
  )
  const sql = useQueryStore((state) => (tabId ? state.tabs[tabId]?.content : undefined))
  return useMemo(() => {
    if (!tabId) return null
    if (!label) return null
    if (!sql?.trim()) return null
    return { tabId: tabId, label: label, sql: sql }
  }, [tabId, label, sql])
}

function Suggestions({ connectionId }: { connectionId: string }) {
  const openQuery = useOpenQuery(connectionId)
  return (
    <ul className="-mx-2 flex flex-col">
      {homeSuggestions(openQuery).map((suggestion) => (
        <li key={suggestion}>
          <Button
            variant="bare"
            onClick={() =>
              applySuggestion({
                connectionId: connectionId,
                suggestion: suggestion,
                openQuery: openQuery,
              })
            }
            className={joinClassNames([ASSISTANT_ROW_BUTTON, 'h-9 gap-2 px-2'])}
            data-testid="ai-suggestion-chip"
          >
            <span className={joinClassNames(['flex-1 truncate text-body', ASSISTANT_ACCENT])}>
              {suggestion}
            </span>
            <ArrowRightIcon size={ARROW_SIZE} className={ASSISTANT_QUIET} aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  )
}

function EarlierChats({ connectionId }: { connectionId: string }) {
  const chats = useAssistantStore(
    (state) => state.connections[connectionId]?.snapshot.chats ?? NO_CHATS
  )
  const earlierChats = newestFirst(chats.filter(hasMessages))
  const openChat = (chatId: string) => {
    selectChat(connectionId, chatId)
    requestComposerFocus(connectionId)
  }
  if (earlierChats.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      <h4 className={joinClassNames(['text-row font-semibold', ASSISTANT_QUIET])}>Earlier chats</h4>
      <ul className="-mx-2 flex flex-col">
        {earlierChats.map((chat) => (
          <ChatRow
            key={chat.chat}
            chat={chat}
            variant="withAnswer"
            onOpen={() => openChat(chat.chat)}
          />
        ))}
      </ul>
    </div>
  )
}

export interface NewChatHomeProps {
  connectionId: string
  connectionLabel: string
}

export function NewChatHome({ connectionId, connectionLabel }: NewChatHomeProps) {
  return (
    <div className="flex flex-col gap-7 px-4 pt-2" data-testid="ai-welcome-state">
      <div className="flex flex-col gap-3">
        <h3
          className={joinClassNames([
            'font-headline text-subtitle font-semibold wrap-break-word',
            ASSISTANT_STRONG,
          ])}
        >
          What do you want to know about {connectionLabel}?
        </h3>
        <Suggestions connectionId={connectionId} />
      </div>
      <EarlierChats connectionId={connectionId} />
    </div>
  )
}
