import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import * as slashCommandsModule from '../../../../lib/slash-commands'
import { useConnectionStore } from '../../../../stores/connection-store'
import { ipc } from '../../../ipc-mock'
import { makeSessionSnapshot } from '../../../helpers/ai-test-utils'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  COMMERCE_PREVIEW,
  COMMERCE_SKILLS,
  SKILLS_PROFILE_ID,
} from '../../../helpers/ai-instructions-fixtures'
import { resetAiChatInputState, TEST_CHAT_ID, TEST_CONNECTION_LABEL } from './test-helpers'

const SESSION = `session-${TEST_CONNECTION_ID}`

function renderInput() {
  return render(
    <AiChatInput
      connectionId={TEST_CONNECTION_ID}
      chatId={TEST_CHAT_ID}
      connectionLabel={TEST_CONNECTION_LABEL}
    />
  )
}

function connectWithSkills() {
  ipc.override('list_effective_skills', () => COMMERCE_SKILLS)
  ipc.override('preview_ai_instructions', () => COMMERCE_PREVIEW)
  act(() => {
    useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: makeActiveConnection({
          profile: makeSavedConnection({ id: SKILLS_PROFILE_ID }),
        }),
      },
    })
  })
}

function sent(question: string, skill: string | null) {
  return {
    session: SESSION,
    chat: TEST_CHAT_ID,
    question: question,
    attachment: null,
    skill: skill,
  }
}

beforeEach(() => {
  resetAiChatInputState()
  ipc.override('assistant_send_turn', () => ({
    turn: 'turn-1',
    snapshot: makeSessionSnapshot({
      session: SESSION,
      info: { connectionId: TEST_CONNECTION_ID, profileId: 'prof-1', label: TEST_CONNECTION_LABEL },
    }),
  }))
})

describe('AiChatInput slash commands', () => {
  it('opens on the first row, wraps the arrows, closes on Escape and turns a pick into a chip', async () => {
    const user = userEvent.setup()
    connectWithSkills()
    renderInput()
    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await waitFor(() => expect(screen.getByTestId('ai-instructions-button')).toHaveTextContent('2'))

    await user.type(textarea, '/')
    expect(textarea).toHaveAttribute('aria-activedescendant', 'slash-cmd-remember')
    await user.keyboard('{ArrowUp}')
    expect(textarea).toHaveAttribute('aria-activedescendant', 'slash-cmd-monthly-revenue')
    await user.keyboard('{ArrowDown}')
    expect(textarea).toHaveAttribute('aria-activedescendant', 'slash-cmd-remember')
    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()
    expect(textarea.value).toBe('/')

    await user.type(textarea, 'na')
    expect(textarea).toHaveAttribute('aria-activedescendant', 'slash-cmd-check-naming')
    await user.keyboard('{Tab}')
    expect(screen.getByTestId('ai-command-chip')).toHaveTextContent(
      '/check-namingCommerce·Check tables against our naming rules.'
    )
    expect(textarea.value).toBe('')
    expect(textarea).toHaveAttribute('placeholder', 'Add table or schema, or press Enter to run')

    await user.type(textarea, 'x{Backspace}{Backspace}')
    expect(screen.queryByTestId('ai-command-chip')).not.toBeInTheDocument()

    await user.type(textarea, '/m')
    expect(textarea).toHaveAttribute('aria-activedescendant', 'slash-cmd-remember')
    await user.keyboard('{ArrowDown}')
    expect(textarea).toHaveAttribute('aria-activedescendant', 'slash-cmd-monthly-revenue')
  })

  it('runs skill chips and typed skills, restoring the chip when sending fails', async () => {
    const user = userEvent.setup()
    connectWithSkills()
    renderInput()
    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')

    await user.type(textarea, '/check')
    await user.click(await screen.findByTestId('slash-command-item-check-naming'))
    await user.type(textarea, 'orders{Enter}')
    await waitFor(() => expect(screen.queryByTestId('ai-command-chip')).not.toBeInTheDocument())
    await user.type(textarea, '/explain-slow-query monthly tab{Enter}')

    ipc.override('assistant_send_turn', () => {
      throw new Error('Provider down')
    })
    await user.type(textarea, '/mon')
    await user.keyboard('{Enter}')
    expect(textarea).toHaveAttribute('placeholder', 'Add details, or press Enter to run')
    expect(screen.getByTestId('ai-send-button')).not.toBeDisabled()
    await user.keyboard('{Enter}')

    await waitFor(() => expect(screen.getByTestId('ai-command-chip')).toBeInTheDocument())
    expect(ipc.payloads('assistant_send_turn')).toEqual([
      sent('orders', 'check-naming'),
      sent('monthly tab', 'explain-slow-query'),
      sent('', 'monthly-revenue'),
    ])
  })

  it('runs /remember from a chip or typed text without sending a chat turn', async () => {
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
      await user.type(textarea, '/rem{Enter}')
      await user.type(textarea, 'orders_v2 holds data{Enter}')
      await waitFor(() => expect(screen.queryByTestId('ai-command-chip')).not.toBeInTheDocument())
      await user.type(textarea, '/remember use UTC{Enter}')

      await waitFor(() => {
        expect(executeSpy.mock.calls).toEqual([
          ['orders_v2 holds data', TEST_CONNECTION_ID],
          ['use UTC', TEST_CONNECTION_ID],
        ])
      })
      expect(ipc.payloads('assistant_send_turn')).toEqual([])
    } finally {
      slashCommandsModule.SLASH_COMMANDS[0].execute = originalExecute
    }
  })

  it('sends ordinary non-slash messages and unmatched slash text as assistant turns', async () => {
    const user = userEvent.setup()
    renderInput()

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/zzz')
    expect(screen.getByTestId('slash-no-match')).toBeInTheDocument()
    await user.keyboard('{Enter}')
    await user.type(textarea, 'SELECT * FROM users{Enter}')

    await waitFor(() => {
      expect(ipc.payloads('assistant_send_turn')).toEqual([
        sent('/zzz', null),
        sent('SELECT * FROM users', null),
      ])
    })
  })
})
