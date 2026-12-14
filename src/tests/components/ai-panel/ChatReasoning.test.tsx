import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatReasoning } from '../../../components/ai-panel/ChatReasoning'
import { applySnapshot, resetAssistantStore } from '../../../stores/ai-store/sessions'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { ipc } from '../../ipc-mock'
import { FIRST_CHAT, TEST_CONN, TEST_SESSION, TWO_CHAT_SESSION } from './assistant.fixtures'

beforeEach(() => {
  resetAssistantStore()
  resetSettingsStore(settingsWith({ 'ai.reasoningLevel': 'medium' }))
  applySnapshot({ connectionId: TEST_CONN, snapshot: TWO_CHAT_SESSION })
})

describe('ChatReasoning', () => {
  it('shows inherited default, lists choices, and dispatches chat reasoning overrides', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_set_chat_reasoning', () => 'high')

    const { rerender } = render(
      <ChatReasoning connectionId={TEST_CONN} chatId={FIRST_CHAT.chat} reasoning={null} />
    )

    const trigger = screen.getByTestId('ai-reasoning')
    expect(trigger).toHaveTextContent('Reasoning: Medium')
    expect(trigger).not.toBeDisabled()

    await user.click(trigger)
    expect(screen.getByRole('option', { name: 'Default (Medium)' })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'High' }))

    await waitFor(() => {
      expect(ipc.payloads('assistant_set_chat_reasoning')).toEqual([
        { session: TEST_SESSION, chat: FIRST_CHAT.chat, reasoning: 'high' },
      ])
    })

    ipc.override('assistant_set_chat_reasoning', () => null)
    rerender(<ChatReasoning connectionId={TEST_CONN} chatId={FIRST_CHAT.chat} reasoning="high" />)
    expect(screen.getByTestId('ai-reasoning')).toHaveTextContent('Reasoning: High')

    await user.click(screen.getByTestId('ai-reasoning'))
    await user.click(screen.getByRole('option', { name: 'Default (Medium)' }))

    await waitFor(() => {
      expect(ipc.payloads('assistant_set_chat_reasoning')).toEqual([
        { session: TEST_SESSION, chat: FIRST_CHAT.chat, reasoning: 'high' },
        { session: TEST_SESSION, chat: FIRST_CHAT.chat, reasoning: null },
      ])
    })
  })

  it('disables the reasoning picker while a turn is streaming', () => {
    render(
      <ChatReasoning connectionId={TEST_CONN} chatId={FIRST_CHAT.chat} reasoning={null} disabled />
    )

    expect(screen.getByTestId('ai-reasoning')).toBeDisabled()
  })
})
