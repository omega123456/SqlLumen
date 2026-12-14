import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import { useSettingsStore } from '../../../../stores/settings-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { ipc } from '../../../ipc-mock'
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
  it('shows the scope picker, respects group availability, saves picked scope and handles Escape', async () => {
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

    renderInput()
    const textarea = screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea')
    await user.type(textarea, '/remember use UTC')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('memory-scope-picker')).toBeInTheDocument()
      expect(screen.getByTestId('memory-scope-option-group')).toHaveAttribute(
        'aria-disabled',
        'true'
      )
    })
    expect(saveSpy).not.toHaveBeenCalled()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByTestId('memory-scope-picker')).not.toBeInTheDocument()
    })
    expect(textarea.value).toBe('/remember use UTC')

    setActiveConnectionGroup('group-9')
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.getByTestId('memory-scope-option-group')).not.toHaveAttribute('aria-disabled')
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
      expect(textarea.value).toBe('')
    })
  })

  it('saves immediately at the resolved scope when default is concrete', async () => {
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

    renderInput()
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
