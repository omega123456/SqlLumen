import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatHeader } from '../../../../components/ai-panel/header/ChatHeader'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../../stores/ai-store/sessions'
import { useSettingsStore } from '../../../../stores/settings-store'
import { ipc } from '../../../ipc-mock'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'
import {
  FIRST_CHAT,
  PENDING_APPROVAL,
  SECOND_CHAT,
  TEST_CONN,
  TEST_SESSION,
  TWO_CHAT_SESSION,
} from '../assistant.fixtures'

const NEWER_CHAT = { ...SECOND_CHAT, createdAt: '2026-12-15T10:00:00.000000+00:00' }
const WORKING_CHAT = { ...FIRST_CHAT, chat: 'chat-3', title: 'Slow report', activeTurn: 'turn-3' }

function renderHeader(isScrolled = false) {
  const onClose = vi.fn()
  render(
    <ChatHeader
      connectionId={TEST_CONN}
      chat={FIRST_CHAT}
      isScrolled={isScrolled}
      onClose={onClose}
    />
  )
  return { onClose: onClose, trigger: screen.getByTestId('ai-chat-selector-trigger') }
}

beforeEach(() => {
  resetSettingsStore({})
  resetAssistantStore()
  applySnapshot({
    connectionId: TEST_CONN,
    snapshot: { ...TWO_CHAT_SESSION, chats: [WORKING_CHAT, FIRST_CHAT, NEWER_CHAT] },
  })
})

describe('ChatHeader', () => {
  it('lists the newest chat first with its state, switches chats and closes on Escape', async () => {
    const user = userEvent.setup()
    act(() => useAssistantStore.setState({ approvals: { pending: PENDING_APPROVAL } }))
    const { trigger, onClose } = renderHeader()
    expect(trigger).toHaveTextContent('Assistant')
    expect(trigger).toHaveAccessibleName('Assistant, chat: Failed deliveries. Choose a chat')

    await user.click(trigger)
    const options = screen.getAllByTestId('ai-chat-option')
    expect(options[0]).toHaveTextContent(/^Order volume .* ago$/)
    expect(options[1]).toHaveTextContent('Slow report Working')
    expect(options[2]).toHaveTextContent('Failed deliveries Needs your decision')
    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('ai-chat-menu')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    await user.click(trigger)
    await user.click(within(screen.getAllByTestId('ai-chat-option')[0]).getAllByRole('button')[0])
    expect(useAssistantStore.getState().connections[TEST_CONN].selectedChatId).toBe(
      SECOND_CHAT.chat
    )
    expect(trigger).toHaveFocus()
    await user.click(screen.getByTestId('ai-close-button'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows the chat title after scrolling, creates chats, and opens AI settings from the menu', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_create_chat', () => TWO_CHAT_SESSION)
    const { trigger } = renderHeader(true)
    expect(trigger).toHaveTextContent(FIRST_CHAT.title)

    await user.click(screen.getByTestId('ai-new-chat'))
    await waitFor(() => {
      expect(ipc.payloads('assistant_create_chat')).toEqual([
        { session: TEST_SESSION, title: null },
      ])
    })
    await user.click(trigger)
    await user.click(screen.getByTestId('ai-settings-button'))
    expect(useSettingsStore.getState().dialogSection).toBe('ai')
    expect(screen.queryByTestId('ai-chat-menu')).not.toBeInTheDocument()
  })

  it('deletes a chat via IPC and returns keyboard focus to the selector trigger', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_delete_chat', () => ({ ...TWO_CHAT_SESSION, chats: [FIRST_CHAT] }))
    const { trigger } = renderHeader()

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
