import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import { useSettingsStore } from '../../../../stores/settings-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { ipc } from '../../../ipc-mock'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { resetAiChatInputState } from './test-helpers'

function setActiveConnectionGroup(groupId: string | null) {
  act(() => {
    useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: makeActiveConnection({
          profile: makeSavedConnection({ id: 'profile-1', groupId: groupId }),
        }),
      },
    })
  })
}

function setRememberScope(scope: string) {
  act(() => {
    useSettingsStore.setState((state) => ({
      settings: { ...state.settings, 'ai.rememberScope': scope },
    }))
  })
}

beforeEach(() => {
  resetAiChatInputState()
})

describe('AiChatInput /remember Always Ask flow', () => {
  it('shows the scope picker (does not save) when default scope is "ask"', async () => {
    const user = userEvent.setup()
    setRememberScope('ask')
    setActiveConnectionGroup(null)
    const saveSpy = vi.fn().mockResolvedValue({
      id: 1,
      scope: 'connection',
      connectionId: TEST_CONNECTION_ID,
      groupId: null,
      content: 'x',
      createdAt: 0,
      source: 'manual',
    })
    ipc.overridePayload('save_memory', saveSpy)

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/remember use UTC')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('memory-scope-picker')).toBeInTheDocument()
    })
    expect(saveSpy).not.toHaveBeenCalled()
  })

  it('disables the Group option in the picker when the connection has no group', async () => {
    const user = userEvent.setup()
    setRememberScope('ask')
    setActiveConnectionGroup(null)

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/remember use UTC')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('memory-scope-option-group')).toHaveAttribute(
        'aria-disabled',
        'true'
      )
    })
  })

  it('enables the Group option when the connection belongs to a group', async () => {
    const user = userEvent.setup()
    setRememberScope('ask')
    setActiveConnectionGroup('group-9')

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId('ai-chat-textarea')
    await user.type(textarea, '/remember use UTC')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('memory-scope-option-group')).not.toHaveAttribute('aria-disabled')
    })
  })

  it('picking a scope calls save_memory with that scope and clears the input', async () => {
    const user = userEvent.setup()
    setRememberScope('ask')
    setActiveConnectionGroup(null)
    const saveSpy = vi.fn().mockResolvedValue({
      id: 1,
      scope: 'global',
      connectionId: null,
      groupId: null,
      content: 'use UTC',
      createdAt: 0,
      source: 'manual',
    })
    ipc.overridePayload('save_memory', saveSpy)

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/remember use UTC')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('memory-scope-picker')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('memory-scope-option-global'))

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: TEST_CONNECTION_ID,
          content: 'use UTC',
          scope: 'global',
        }),
        'save_memory'
      )
    })
    await waitFor(() => {
      expect(textarea.value).toBe('')
      expect(screen.queryByTestId('memory-scope-picker')).not.toBeInTheDocument()
    })
  })

  it('Escape cancels the picker and keeps the typed input', async () => {
    const user = userEvent.setup()
    setRememberScope('ask')
    setActiveConnectionGroup(null)

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/remember use UTC')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('memory-scope-picker')).toBeInTheDocument()
    })

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(screen.queryByTestId('memory-scope-picker')).not.toBeInTheDocument()
    })
    expect(textarea.value).toBe('/remember use UTC')
  })

  it('saves immediately at the resolved scope (no picker) for a concrete default', async () => {
    const user = userEvent.setup()
    setRememberScope('connection')
    setActiveConnectionGroup(null)
    const saveSpy = vi.fn().mockResolvedValue({
      id: 1,
      scope: 'connection',
      connectionId: TEST_CONNECTION_ID,
      groupId: null,
      content: 'use UTC',
      createdAt: 0,
      source: 'manual',
    })
    ipc.overridePayload('save_memory', saveSpy)

    render(<AiChatInput tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/remember use UTC')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(
        expect.objectContaining({ scope: 'connection', content: 'use UTC' }),
        'save_memory'
      )
    })
    expect(screen.queryByTestId('memory-scope-picker')).not.toBeInTheDocument()
  })
})
