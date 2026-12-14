import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatAccess } from '../../../components/ai-panel/ChatAccess'
import { applySnapshot, resetAssistantStore } from '../../../stores/ai-store/sessions'
import { ipc } from '../../ipc-mock'
import {
  AUTO_READ_CHAT_ACCESS,
  DEFAULT_CHAT_ACCESS,
  FIRST_CHAT,
  SELECT_ON_CHAT_ACCESS,
  TEST_CONN,
  TEST_SESSION,
  TWO_CHAT_SESSION,
} from './assistant.fixtures'

beforeEach(() => {
  resetAssistantStore()
  applySnapshot({ connectionId: TEST_CONN, snapshot: TWO_CHAT_SESSION })
})

describe('ChatAccess', () => {
  it('names the current access mode and writes the overrides of the picked mode', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_set_chat_access', () => SELECT_ON_CHAT_ACCESS)

    const { rerender } = render(
      <ChatAccess connectionId={TEST_CONN} chatId={FIRST_CHAT.chat} access={DEFAULT_CHAT_ACCESS} />
    )

    const trigger = screen.getByRole('combobox', { name: 'Database access: No database reads' })
    expect(trigger).toHaveTextContent('Reads off')

    await user.click(trigger)
    expect(screen.getByRole('listbox')).toHaveTextContent(
      'Database access for this chat' +
        'No database readsThe assistant answers from the schema only and never runs a query.' +
        'Ask before each readEach SELECT waits for your approval in the chat.' +
        'Read without askingSELECT queries run straight away. Use on databases you trust.' +
        'New chats start from the default in AI settings.'
    )
    await user.click(screen.getByRole('option', { name: 'Ask before each read' }))

    await waitFor(() => {
      expect(ipc.payloads('assistant_set_chat_access')).toEqual([
        {
          session: TEST_SESSION,
          chat: FIRST_CHAT.chat,
          overrides: { allowSelect: 'on', requireApproval: 'on' },
        },
      ])
    })

    rerender(
      <ChatAccess
        connectionId={TEST_CONN}
        chatId={FIRST_CHAT.chat}
        access={AUTO_READ_CHAT_ACCESS}
      />
    )
    expect(
      screen.getByRole('combobox', { name: 'Database access: Read without asking' })
    ).toHaveTextContent('Auto-read')
  })
})
