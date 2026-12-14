import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatAccess } from '../../../components/ai-panel/ChatAccess'
import { applySnapshot, resetAssistantStore } from '../../../stores/ai-store/sessions'
import { ipc } from '../../ipc-mock'
import {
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
  it('shows inherited SELECT and Approval dropdowns and dispatches independent chat overrides', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_set_chat_access', () => SELECT_ON_CHAT_ACCESS)

    render(
      <ChatAccess connectionId={TEST_CONN} chatId={FIRST_CHAT.chat} access={DEFAULT_CHAT_ACCESS} />
    )

    expect(screen.getByTestId('ai-access-allowSelect')).toHaveTextContent('SELECT: Off · inherited')
    expect(screen.getByTestId('ai-access-requireApproval')).toHaveTextContent(
      'Approval: On · inherited'
    )

    await user.click(screen.getByTestId('ai-access-allowSelect'))
    await user.click(screen.getByRole('option', { name: 'On' }))

    await waitFor(() => {
      expect(ipc.payloads('assistant_set_chat_access')).toEqual([
        {
          session: TEST_SESSION,
          chat: FIRST_CHAT.chat,
          overrides: { allowSelect: 'on', requireApproval: 'inherit' },
        },
      ])
    })
  })

  it('expands the access details card and toggles switches to chat-specific overrides', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_set_chat_access', () => SELECT_ON_CHAT_ACCESS)

    render(
      <ChatAccess connectionId={TEST_CONN} chatId={FIRST_CHAT.chat} access={DEFAULT_CHAT_ACCESS} />
    )

    expect(screen.queryByTestId('ai-access-card')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('ai-access-toggle'))
    expect(screen.getByTestId('ai-access-card')).toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: 'Allow SELECT' }))
    await waitFor(() => {
      expect(ipc.payloads('assistant_set_chat_access')).toEqual([
        {
          session: TEST_SESSION,
          chat: FIRST_CHAT.chat,
          overrides: { allowSelect: 'on', requireApproval: 'inherit' },
        },
      ])
    })
  })
})
