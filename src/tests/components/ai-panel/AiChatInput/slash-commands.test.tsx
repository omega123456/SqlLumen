import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import { useAiStore } from '../../../../stores/ai-store'
import * as slashCommandsModule from '../../../../lib/slash-commands'
import { dispatchWorkspaceTabDeactivated } from '../../../../lib/workspace-tab-activity-events'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { resetAiChatInputState } from './test-helpers'

beforeEach(() => {
  resetAiChatInputState()
})

describe('AiChatInput slash commands', () => {
  it('typing "/" shows the slash command dropdown', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/')

    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
    })
  })

  it('typing "/rem" filters to /remember', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/rem')

    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
      expect(screen.getByTestId('slash-command-item-remember')).toBeInTheDocument()
    })
  })

  it('ArrowDown highlights first item in dropdown', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/')
    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
    })

    await user.keyboard('{ArrowDown}')

    await waitFor(() => {
      const item = screen.getByTestId('slash-command-item-remember')
      expect(item.getAttribute('aria-selected')).toBe('true')
    })
  })

  it('Enter with highlighted item selects command (fills input)', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/')
    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
    })

    await user.keyboard('{ArrowDown}')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(textarea.value).toBe('/remember ')
      expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()
    })
  })

  it('Escape dismisses dropdown but keeps "/" in input', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/')
    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
    })

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()
    })
    expect(textarea.value).toBe('/')
  })

  it('dismisses slash command dropdown when its workspace tab deactivates', async () => {
    const user = userEvent.setup()
    render(
      <AiChatInput
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        workspaceTabId="workspace-tab-1"
      />
    )

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/')
    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
    })

    act(() => {
      dispatchWorkspaceTabDeactivated('workspace-tab-1', TEST_CONNECTION_ID)
    })

    await waitFor(() => {
      expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()
    })
    expect(textarea.value).toBe('/')
  })

  it('keeps slash command dropdown open when another workspace tab deactivates', async () => {
    const user = userEvent.setup()
    render(
      <AiChatInput
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        workspaceTabId="workspace-tab-1"
      />
    )

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/')
    await waitFor(() => {
      expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
    })

    act(() => {
      dispatchWorkspaceTabDeactivated('workspace-tab-2', TEST_CONNECTION_ID)
    })

    expect(screen.getByTestId('slash-command-dropdown')).toBeInTheDocument()
  })

  it('submitting "/remember some text" calls execute, not sendMessage', async () => {
    const user = userEvent.setup()
    const sendMessageSpy = vi.fn()
    const originalSendMessage = useAiStore.getState().sendMessage
    useAiStore.setState({ sendMessage: sendMessageSpy })

    const executeSpy = vi.fn().mockResolvedValue(undefined)
    const originalExecute = slashCommandsModule.SLASH_COMMANDS[0].execute
    slashCommandsModule.SLASH_COMMANDS[0].execute = executeSpy

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/remember orders_v2 holds data')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(executeSpy).toHaveBeenCalledWith('orders_v2 holds data', TEST_CONNECTION_ID)
    })
    expect(sendMessageSpy).not.toHaveBeenCalled()

    slashCommandsModule.SLASH_COMMANDS[0].execute = originalExecute
    useAiStore.setState({ sendMessage: originalSendMessage })
  })

  it('regular messages still send normally', async () => {
    const user = userEvent.setup()
    const sendMessageSpy = vi.fn()
    const originalSendMessage = useAiStore.getState().sendMessage
    useAiStore.setState({ sendMessage: sendMessageSpy })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, 'SELECT * FROM users')
    await user.keyboard('{Enter}')

    expect(sendMessageSpy).toHaveBeenCalledWith(TEST_TAB_ID, {
      connectionId: TEST_CONNECTION_ID,
      message: 'SELECT * FROM users',
      settings: {},
    })

    useAiStore.setState({ sendMessage: originalSendMessage })
  })

  it('dropdown does not appear for "/" typed mid-sentence', async () => {
    const user = userEvent.setup()
    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, 'hello /remember')

    expect(screen.queryByTestId('slash-command-dropdown')).not.toBeInTheDocument()
  })

  it('/remember with empty args shows error via execute', async () => {
    const user = userEvent.setup()
    const sendMessageSpy = vi.fn()
    const originalSendMessage = useAiStore.getState().sendMessage
    useAiStore.setState({ sendMessage: sendMessageSpy })

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/remember')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(sendMessageSpy).not.toHaveBeenCalled()
    })

    useAiStore.setState({ sendMessage: originalSendMessage })
  })
})
