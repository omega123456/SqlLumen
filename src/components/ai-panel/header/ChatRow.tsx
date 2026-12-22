import type { ReactNode } from 'react'
import type { ChatSnapshot } from '../../../lib/ai-commands'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_QUIET,
  ASSISTANT_ROW_BUTTON,
  ASSISTANT_STRONG,
  QUERY_TONE_CLASSES,
} from '../../../lib/class-names-assistant'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { Button } from '../../common/Button'
import { answerPreview, chatState } from './chat-list-model'

export type ChatRowVariant = 'titleOnly' | 'withAnswer'

const ROW_HEIGHTS: Record<ChatRowVariant, string> = { titleOnly: 'h-8', withAnswer: 'py-2' }

const STATE_POSITIONS: Record<ChatRowVariant, string> = {
  titleOnly: 'self-center',
  withAnswer: 'self-start pt-0.5',
}

function useAwaitsDecision(chatId: string): boolean {
  return useAssistantStore((state) =>
    Object.values(state.approvals).some((approval) => approval.request.identity.chat === chatId)
  )
}

export interface ChatRowProps {
  chat: ChatSnapshot
  variant: ChatRowVariant
  isCurrent?: boolean
  onOpen: () => void
  children?: ReactNode
}

export function ChatRow({ chat, variant, isCurrent = false, onOpen, children }: ChatRowProps) {
  const state = chatState(chat, useAwaitsDecision(chat.chat))
  const preview = variant === 'withAnswer' ? answerPreview(chat) : ''
  return (
    <li className="flex items-center gap-1" data-testid="ai-chat-option">
      <Button
        variant="bare"
        aria-current={isCurrent ? 'true' : undefined}
        onClick={onOpen}
        className={joinClassNames([
          ASSISTANT_ROW_BUTTON,
          'min-w-0 flex-1 gap-3 px-2',
          ROW_HEIGHTS[variant],
        ])}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={joinClassNames([
              'truncate text-body',
              isCurrent ? 'font-semibold' : '',
              ASSISTANT_STRONG,
            ])}
          >
            {chat.title}
          </span>
          {preview && (
            <span className={joinClassNames(['truncate text-row', ASSISTANT_QUIET])}>
              {preview}
            </span>
          )}
        </span>{' '}
        <span
          className={joinClassNames([
            'shrink-0 text-meta',
            STATE_POSITIONS[variant],
            QUERY_TONE_CLASSES[state.needsAttention ? 'attention' : 'neutral'],
          ])}
        >
          {state.text}
        </span>
      </Button>
      {children}
    </li>
  )
}
