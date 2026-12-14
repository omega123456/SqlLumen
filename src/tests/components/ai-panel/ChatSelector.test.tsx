import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatSelector } from '../../../components/ai-panel/ChatSelector'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import { ipc } from '../../ipc-mock'
import {
  FIRST_CHAT,
  SECOND_CHAT,
  TEST_CONN,
  TEST_SESSION,
  TWO_CHAT_SESSION,
} from './assistant.fixtures'

beforeEach(() => {
  resetAssistantStore()
  applySnapshot({ connectionId: TEST_CONN, snapshot: TWO_CHAT_SESSION })
})

describe('ChatSelector', () => {
  it('opens the chat menu, switches chats, creates a new chat and closes on Escape', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_create_chat', () => ({
      ...TWO_CHAT_SESSION,
      chats: [...TWO_CHAT_SESSION.chats, { ...SECOND_CHAT, chat: 'chat-3', title: 'New chat' }],
    }))

    render(
      <ChatSelector
        connectionId={TEST_CONN}
        chats={TWO_CHAT_SESSION.chats}
        selectedChatId={FIRST_CHAT.chat}
      />
    )

    const trigger = screen.getByTestId('ai-chat-selector-trigger')
    expect(trigger).toHaveTextContent(FIRST_CHAT.title)

    await user.click(trigger)
    expect(screen.getByTestId('ai-chat-menu')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('ai-chat-menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: SECOND_CHAT.title }))
    expect(useAssistantStore.getState().connections[TEST_CONN].selectedChatId).toBe(
      SECOND_CHAT.chat
    )
    expect(trigger).toHaveFocus()

    await user.click(screen.getByTestId('ai-new-chat'))
    await waitFor(() => {
      expect(ipc.payloads('assistant_create_chat')).toEqual([
        { session: TEST_SESSION, title: null },
      ])
    })
  })

  it('deletes a chat via IPC and returns keyboard focus to the selector trigger', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_delete_chat', () => ({
      ...TWO_CHAT_SESSION,
      chats: [FIRST_CHAT],
    }))

    render(
      <ChatSelector
        connectionId={TEST_CONN}
        chats={TWO_CHAT_SESSION.chats}
        selectedChatId={SECOND_CHAT.chat}
      />
    )

    const trigger = screen.getByTestId('ai-chat-selector-trigger')
    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: `Delete chat ${SECOND_CHAT.title}` }))

    await waitFor(() => {
      expect(ipc.payloads('assistant_delete_chat')).toEqual([
        { session: TEST_SESSION, chat: SECOND_CHAT.chat },
      ])
    })
    expect(screen.queryByTestId('ai-chat-menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})
