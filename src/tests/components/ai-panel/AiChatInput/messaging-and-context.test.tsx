import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import { requestComposerFocus } from '../../../../stores/ai-store/activity'
import { attachSelection } from '../../../../stores/ai-store/attachments'
import { setDraft, useAssistantStore } from '../../../../stores/ai-store/sessions'
import { ipc } from '../../../ipc-mock'
import { makeSessionSnapshot } from '../../../helpers/ai-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  resetAiChatInputState,
  seedAnsweringChat,
  EMPTY_TEXTAREA_HEIGHT,
  TEST_CHAT_ID,
  TEST_CONNECTION_LABEL,
  WRAPPED_PLACEHOLDER_SCROLL_HEIGHT_PX,
} from './test-helpers'
import { ATTACHED_USERS_CONTEXT, SINGLE_SELECT_ATTACHED_CONTEXT } from './AiChatInput.fixtures'

function renderInput(chatId: string | null = TEST_CHAT_ID) {
  return render(
    <AiChatInput
      connectionId={TEST_CONNECTION_ID}
      chatId={chatId}
      connectionLabel={TEST_CONNECTION_LABEL}
    />
  )
}

beforeEach(() => {
  resetAiChatInputState()
  ipc.override('assistant_send_turn', () => ({
    turn: 'turn-1',
    snapshot: makeSessionSnapshot({
      session: `session-${TEST_CONNECTION_ID}`,
      info: { connectionId: TEST_CONNECTION_ID, profileId: 'prof-1', label: TEST_CONNECTION_LABEL },
    }),
  }))
})

describe('AiChatInput messaging and context', () => {
  it('renders an editable textarea that takes a requested focus, sends on Enter and inserts newline on Shift+Enter', async () => {
    const user = userEvent.setup()
    requestComposerFocus(TEST_CONNECTION_ID)
    renderInput()

    expect(screen.getByTestId('ai-chat-textarea')).toHaveFocus()
    expect(useAssistantStore.getState().pane.composerFocusConnection).toBeNull()
    expect(screen.getByTestId('ai-chat-input')).toBeInTheDocument()
    expect(screen.getByTestId('ai-send-button')).toBeDisabled()
    expect(screen.queryByTestId('ai-stop-button')).not.toBeInTheDocument()

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, 'line 1')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    await user.type(textarea, 'line 2')

    expect(textarea.value).toBe('line 1\nline 2')
    expect(screen.getByTestId('ai-send-button')).not.toBeDisabled()

    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(ipc.payloads('assistant_send_turn')).toEqual([
        {
          session: `session-${TEST_CONNECTION_ID}`,
          chat: TEST_CHAT_ID,
          question: 'line 1\nline 2',
          attachment: null,
          skill: null,
        },
      ])
      expect(textarea.value).toBe('')
    })
  })

  it('keeps the empty textarea at one-row height when the placeholder would wrap', async () => {
    const originalScrollHeight = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'scrollHeight'
    )
    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get: () => WRAPPED_PLACEHOLDER_SCROLL_HEIGHT_PX,
    })

    try {
      renderInput()
      await waitFor(() => {
        const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
        expect(textarea.style.height).toBe(EMPTY_TEXTAREA_HEIGHT)
      })
    } finally {
      if (originalScrollHeight) {
        Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', originalScrollHeight)
      }
    }
  })

  it('keeps a draft without sending it and offers Stop while the selected chat is answering', async () => {
    const user = userEvent.setup()
    seedAnsweringChat()
    renderInput()

    const textarea = screen.getByPlaceholderText('Draft your next question')
    await user.type(textarea, 'Which carrier?{Enter}')
    expect(textarea).toHaveValue('Which carrier?')
    expect(ipc.payloads('assistant_send_turn')).toEqual([])
    expect(screen.queryByTestId('ai-send-button')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('ai-stop-button'))

    expect(ipc.payloads('assistant_stop_turn')).toEqual([
      { session: `session-${TEST_CONNECTION_ID}`, chat: TEST_CHAT_ID },
    ])
  })

  it('restores draft when sending fails and does not send without an active chat', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_send_turn', () => {
      throw new Error('Provider down')
    })

    const { rerender } = renderInput()
    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, 'SELECT * FROM users')
    await user.click(screen.getByTestId('ai-send-button'))

    await waitFor(() => {
      expect(textarea.value).toBe('SELECT * FROM users')
    })

    setDraft(TEST_CONNECTION_ID, '')
    rerender(
      <AiChatInput
        connectionId={TEST_CONNECTION_ID}
        chatId={null}
        connectionLabel={TEST_CONNECTION_LABEL}
      />
    )
    await user.type(textarea, 'Orphan message')
    await user.keyboard('{Enter}')
    expect(ipc.payloads('assistant_send_turn')).toEqual([
      {
        session: `session-${TEST_CONNECTION_ID}`,
        chat: TEST_CHAT_ID,
        question: 'SELECT * FROM users',
        attachment: null,
        skill: null,
      },
    ])
  })

  it('keeps newer typing when an earlier question fails to send', async () => {
    const user = userEvent.setup()
    let failSending = () => {}
    const sending = new Promise<never>((_resolve, reject) => {
      failSending = () => reject(new Error('Provider down'))
    })
    ipc.override('assistant_send_turn', () => sending)
    renderInput()
    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, 'First question{Enter}')
    await waitFor(() => expect(textarea).toHaveValue(''))
    await user.type(textarea, 'Newer draft')

    act(() => failSending())
    await waitFor(() =>
      expect(useAssistantStore.getState().connectionErrors[TEST_CONNECTION_ID]).toBe(
        'Provider down'
      )
    )
    expect(textarea).toHaveValue('Newer draft')
  })

  it('shows disabled and unconfigured placeholders accurately', () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'false' }))
    const { rerender } = renderInput()
    expect(screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea').placeholder).toContain(
      'AI is disabled'
    )

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': '', 'ai.model': '' }))
    rerender(
      <AiChatInput
        connectionId={TEST_CONNECTION_ID}
        chatId={TEST_CHAT_ID}
        connectionLabel={TEST_CONNECTION_LABEL}
      />
    )
    expect(screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea').placeholder).toContain(
      'Configure AI endpoint'
    )
  })

  it('shows and removes the pending attached SQL row', async () => {
    const user = userEvent.setup()
    const { rerender } = renderInput()
    expect(screen.queryByTestId('ai-context-chip')).not.toBeInTheDocument()

    attachSelection({ connectionId: TEST_CONNECTION_ID, selection: ATTACHED_USERS_CONTEXT })
    rerender(
      <AiChatInput
        connectionId={TEST_CONNECTION_ID}
        chatId={TEST_CHAT_ID}
        connectionLabel={TEST_CONNECTION_LABEL}
      />
    )
    expect(screen.getByTestId('ai-context-chip')).toHaveTextContent(
      `Selection${ATTACHED_USERS_CONTEXT.sql}`
    )
    expect(screen.getByTitle(ATTACHED_USERS_CONTEXT.sql)).toBeInTheDocument()

    attachSelection({ connectionId: TEST_CONNECTION_ID, selection: SINGLE_SELECT_ATTACHED_CONTEXT })
    await user.click(screen.getByTestId('ai-context-chip-remove'))
    expect(useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]).toBeUndefined()
  })
})
