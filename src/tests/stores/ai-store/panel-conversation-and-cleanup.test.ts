import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import { FIRE_AND_FORGET_DELAY_MS } from './store.fixtures'
import {
  mockSendAiChat,
  mockCancelAiStream,
  getTab,
  requireTab,
  requireActiveStreamId,
  waitForChatPrompts,
  cleanUpAiStoreTest,
  setUpAiStoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpAiStoreTest()
})
afterEach(() => {
  cleanUpAiStoreTest()
})

describe('useAiStore', () => {
  describe('panel actions', () => {
    it('opens, closes and toggles the panel, creating tab state on first access', () => {
      expect(getTab(TEST_TAB_ID)).toBeUndefined()

      useAiStore.getState().openPanel(TEST_TAB_ID)
      expect(requireTab(TEST_TAB_ID).isPanelOpen).toBe(true)
      expect(requireTab(TEST_TAB_ID).messages).toEqual([])
      expect(requireTab(TEST_TAB_ID).isGenerating).toBe(false)

      useAiStore.getState().closePanel(TEST_TAB_ID)
      expect(requireTab(TEST_TAB_ID).isPanelOpen).toBe(false)

      useAiStore.getState().togglePanel(TEST_TAB_ID)
      expect(requireTab(TEST_TAB_ID).isPanelOpen).toBe(true)

      useAiStore.getState().togglePanel(TEST_TAB_ID)
      expect(requireTab(TEST_TAB_ID).isPanelOpen).toBe(false)
    })
  })

  describe('attached context', () => {
    it('stores the attached SQL context and clears it', () => {
      const context = {
        sql: 'SELECT * FROM users',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 },
      }

      useAiStore.getState().setAttachedContext(TEST_TAB_ID, context)
      expect(requireTab(TEST_TAB_ID).attachedContext).toEqual(context)

      useAiStore.getState().clearAttachedContext(TEST_TAB_ID)
      expect(requireTab(TEST_TAB_ID).attachedContext).toBeNull()
    })
  })

  describe('clearConversation', () => {
    it('clears messages but preserves panel state', () => {
      useAiStore.getState().openPanel(TEST_TAB_ID)
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().setError(TEST_TAB_ID, 'some error')
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_clear',
        transport: 'responses',
      })

      useAiStore.getState().clearConversation(TEST_TAB_ID)

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.messages).toEqual([])
      expect(tab.error).toBeNull()
      expect(tab.previousResponseId).toBeNull()
      expect(tab.isPanelOpen).toBe(true)
    })

    it('restores tab status and logs when active stream cancel fails', async () => {
      mockCancelAiStream.mockRejectedValueOnce(new Error('cancel failed'))
      useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
      useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'running')
      useAiStore.getState().setAiReviewing(TEST_TAB_ID)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().clearConversation(TEST_TAB_ID)
      await vi.waitFor(() => {
        expect(mockCancelAiStream).toHaveBeenCalledExactlyOnceWith(streamId)
        expect(
          ipc.payloads<Record<string, unknown>>('log_frontend').some((payload) => {
            return (
              payload.level === 'warn' &&
              String(payload.message ?? '').includes('AI cancel during clearConversation failed:')
            )
          })
        ).toBe(true)
      })

      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.tabStatus).toBe('running')
    })
  })

  describe('error management', () => {
    it('sets and clears the error string', () => {
      useAiStore.getState().setError(TEST_TAB_ID, 'Something went wrong')
      expect(requireTab(TEST_TAB_ID).error).toBe('Something went wrong')

      useAiStore.getState().clearError(TEST_TAB_ID)
      expect(requireTab(TEST_TAB_ID).error).toBeNull()
    })
  })

  describe('retryLastMessage', () => {
    it('re-sends the last user message', () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'World',
        settings: {},
      })

      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().onStreamError(TEST_TAB_ID, streamId, 'Failed')

      useAiStore.getState().retryLastMessage(TEST_TAB_ID, TEST_CONNECTION_ID, {})

      const tab = requireTab(TEST_TAB_ID)
      const userMessages = tab.messages.filter((message) => message.role === 'user')
      expect(userMessages[userMessages.length - 1].content).toBe('World')
      expect(tab.error).toBeNull()
    })

    it('does nothing if no user messages exist or the tab does not exist', () => {
      useAiStore.getState().togglePanel(TEST_TAB_ID)

      useAiStore.getState().retryLastMessage(TEST_TAB_ID, TEST_CONNECTION_ID, {})
      useAiStore.getState().retryLastMessage('nonexistent', TEST_CONNECTION_ID, {})

      expect(requireTab(TEST_TAB_ID).messages).toEqual([])
      expect(getTab('nonexistent')).toBeUndefined()
    })
  })

  describe('cleanupTab', () => {
    it('removes the tab, runs its unlisten function and cancels the in-flight request', async () => {
      const unlisten = vi.fn()
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)

      useAiStore.getState().cleanupTab(TEST_TAB_ID)

      expect(getTab(TEST_TAB_ID)).toBeUndefined()
      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      await vi.waitFor(() => {
        expect(mockCancelAiStream).toHaveBeenCalledExactlyOnceWith(streamId)
      })
    })

    it('cleans up without cancelling when there is no active stream, unlisten or tab', async () => {
      useAiStore.getState().openPanel(TEST_TAB_ID)

      useAiStore.getState().cleanupTab(TEST_TAB_ID)
      useAiStore.getState().cleanupTab('nonexistent')

      expect(getTab(TEST_TAB_ID)).toBeUndefined()
      expect(getTab('nonexistent')).toBeUndefined()
      expect(mockCancelAiStream).not.toHaveBeenCalled()
    })

    it('handles unlisten function that throws', () => {
      const unlisten = vi.fn(() => {
        throw new Error('unlisten failed')
      })
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)

      useAiStore.getState().cleanupTab(TEST_TAB_ID)

      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      expect(getTab(TEST_TAB_ID)).toBeUndefined()
    })

    it('handles cancelAiStream failure during cleanup gracefully', async () => {
      mockCancelAiStream.mockRejectedValueOnce(new Error('Cancel failed'))

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().cleanupTab(TEST_TAB_ID)

      await new Promise((resolve) => setTimeout(resolve, FIRE_AND_FORGET_DELAY_MS))

      expect(getTab(TEST_TAB_ID)).toBeUndefined()
    })
  })

  describe('attachedContext staleness after diff accept', () => {
    it('followup sendMessage uses updated SQL after setAttachedContext is called with new SQL', async () => {
      const originalRange = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, {
        sql: 'SELECT * FROM users',
        range: originalRange,
      })

      useAiStore.getState().setAttachedContext(TEST_TAB_ID, {
        sql: 'SELECT id, name FROM users WHERE active = 1',
        range: originalRange,
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Now add ORDER BY',
        settings: {},
      })

      await waitForChatPrompts(['Now add ORDER BY'])

      const params = mockSendAiChat.mock.calls[0][0]
      const contextMsg = requireDefined(
        params.messages.find(
          (message: { role: string; content: string }) =>
            message.role === 'user' &&
            message.content.includes('The following SQL statement is the context')
        ),
        'updated context message'
      )
      expect(contextMsg.content).toContain('SELECT id, name FROM users WHERE active = 1')
      expect(contextMsg.content).not.toContain('SELECT * FROM users')
    })

    it('reuses the same attached-context prompt prefix on follow-up messages until the context changes', async () => {
      const range = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, {
        sql: 'SELECT * FROM users',
        range: range,
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Explain this query',
        settings: {},
      })

      await waitForChatPrompts(['Explain this query'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages

      const firstStreamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, firstStreamId, { content: 'Sure', kind: 'content' })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, firstStreamId, {
        responseId: 'resp_attached',
        transport: 'responses',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Add an ORDER BY',
        settings: {},
      })

      await waitForChatPrompts(['Explain this query', 'Add an ORDER BY'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages
      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      const attachedContextMessages = secondMessages.filter(
        (message) =>
          message.role === 'user' &&
          message.content.includes('The following SQL statement is the context')
      )
      expect(attachedContextMessages).toEqual([
        expect.objectContaining({
          role: 'user',
          content: expect.stringContaining('SELECT * FROM users'),
        }),
      ])
    })
  })
})
