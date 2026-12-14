import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import * as slashCommandsModule from '../../../../lib/slash-commands'
import { ipc } from '../../../ipc-mock'
import { makeSessionSnapshot } from '../../../helpers/ai-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { resetAiChatInputState, TEST_CHAT_ID, TEST_CONNECTION_LABEL } from './test-helpers'

function renderInput() {
  return render(
    <AiChatInput
      connectionId={TEST_CONNECTION_ID}
      chatId={TEST_CHAT_ID}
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

describe('AiChatInput slash commands', () => {
  it('opens, filters, navigates, selects and dismisses the slash command dropdown', async () => {
    const user = userEvent.setup()
    renderInput()

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/rem')

    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
      expect(screen.getByTestId('slash-command-item-remember')).toBeInTheDocument()
    })

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()
    })
    expect(textarea.value).toBe('/rem')

    await user.clear(textarea)
    await user.type(textarea, '/')
    await user.keyboard('{ArrowDown}')
    await waitFor(() => {
      expect(screen.getByTestId('slash-command-item-remember')).toHaveAttribute(
        'aria-selected',
        'true'
      )
    })

    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(textarea.value).toBe('/remember ')
      expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()
    })
  })

  it('executes /remember without sending a chat turn and ignores mid-sentence slashes', async () => {
    const user = userEvent.setup()
    const executeSpy = vi.fn().mockResolvedValue(undefined)
    const originalExecute = slashCommandsModule.SLASH_COMMANDS[0].execute
    slashCommandsModule.SLASH_COMMANDS[0].execute = executeSpy

    try {
      renderInput()
      const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')

      await user.type(textarea, 'hello /remember')
      expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()

      await user.clear(textarea)
      await user.type(textarea, '/remember orders_v2 holds data')
      await user.keyboard('{Enter}')

      await waitFor(() => {
        expect(executeSpy).toHaveBeenCalledWith('orders_v2 holds data', TEST_CONNECTION_ID)
      })
      expect(ipc.payloads('assistant_send_turn')).toEqual([])

      await user.type(textarea, '/remember')
      await user.keyboard('{Enter}')
      expect(ipc.payloads('assistant_send_turn')).toEqual([])
    } finally {
      slashCommandsModule.SLASH_COMMANDS[0].execute = originalExecute
    }
  })

  it('sends ordinary non-slash messages as assistant turns', async () => {
    const user = userEvent.setup()
    renderInput()

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, 'SELECT * FROM users')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(ipc.payloads('assistant_send_turn')).toEqual([
        {
          session: `session-${TEST_CONNECTION_ID}`,
          chat: TEST_CHAT_ID,
          question: 'SELECT * FROM users',
          attachment: null,
        },
      ])
    })
  })
})
