import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import {
  CANCEL_SETTLE_DELAY_MS,
  INDEX_READY_DELAY_MS,
  SLOW_SEARCH_DELAY_MS,
} from './store.fixtures'
import {
  mockSendAiChat,
  mockSemanticSearch,
  SCHEMA_SESSION_ID,
  setSchemaIndexStatus,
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
  describe('sendMessage', () => {
    it('sets error state when sendAiChat fails', async () => {
      mockSendAiChat.mockRejectedValueOnce(new Error('Network error'))

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await vi.waitFor(() => {
        const tab = requireTab(TEST_TAB_ID)
        expect(tab.error).toBe('Network error')
      })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
    })

    it('calls unlisten and clears it when sendAiChat fails', async () => {
      mockSendAiChat.mockRejectedValueOnce(new Error('Network error'))

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      // Wait for the error state to be set (async path completes)
      await vi.waitFor(() => {
        const tab = requireTab(TEST_TAB_ID)
        expect(tab.error).toBe('Network error')
      })

      // _unlisten should be cleared
      expect(requireTab(TEST_TAB_ID)._unlisten).toBeNull()
    })

    it('stream listeners call store onStreamChunk/onDone/onError', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      await vi.waitFor(() => {
        expect(requireTab(TEST_TAB_ID)._unlisten).toEqual(expect.any(Function))
      })

      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Hello ', kind: 'content' })
      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'world!', kind: 'content' })

      const tabBeforeDone = requireTab(TEST_TAB_ID)
      const assistantMessage = requireDefined(
        tabBeforeDone.messages.find((message) => message.role === 'assistant'),
        'assistantMessage'
      )
      expect(assistantMessage.content).toBe('Hello world!')
      expect(tabBeforeDone.isGenerating).toBe(true)

      await ipc.emit('ai-stream-done', { streamId: streamId, transport: 'chat_completions' })
      const tabAfterDone = requireTab(TEST_TAB_ID)
      expect(tabAfterDone.isGenerating).toBe(false)
    })

    it('stream listeners continue to accumulate tokens when no UI is subscribed (store ownership)', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      await vi.waitFor(() => {
        expect(requireTab(TEST_TAB_ID)._unlisten).toEqual(expect.any(Function))
      })

      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Token1 ', kind: 'content' })
      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Token2 ', kind: 'content' })
      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Token3', kind: 'content' })

      // Read state directly (no React subscriber needed)
      const tab = requireTab(TEST_TAB_ID)
      const assistantMsg = requireDefined(
        tab.messages.find((message) => message.role === 'assistant'),
        'assistantMsg'
      )
      expect(assistantMsg.content).toBe('Token1 Token2 Token3')
    })

    it('includes attached context SQL in the IPC messages', async () => {
      const context = {
        sql: 'SELECT * FROM users WHERE id = 1',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 34 },
      }
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, context)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Explain this query',
        settings: {},
      })

      await waitForChatPrompts(['Explain this query'])

      const params = mockSendAiChat.mock.calls[0][0]
      const systemMessages = params.messages.filter(
        (message: { role: string; content: string }) => message.role === 'system'
      )
      expect(systemMessages).toEqual([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('You are an expert SQL assistant'),
        }),
      ])

      const contextMsg = requireDefined(
        params.messages.find(
          (message: { role: string; content: string }) =>
            message.role === 'user' && message.content.includes('SELECT * FROM users WHERE id = 1')
        ),
        'attached context message'
      )
      expect(contextMsg.content).toContain('The following SQL statement is the context')
      expect(contextMsg.content).toContain('```sql')
    })

    it('preserves attached context after sending a message (not cleared prematurely)', () => {
      const context = {
        sql: 'SELECT 1',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 8 },
      }
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, context)
      expect(requireTab(TEST_TAB_ID).attachedContext).not.toBeNull()

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Explain',
        settings: {},
      })
      expect(requireTab(TEST_TAB_ID).attachedContext).toEqual(context)
    })

    it('clearing attached context removes hidden attached-context prompt messages and resets reuse', async () => {
      const context = {
        sql: 'SELECT * FROM users',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 },
      }
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, context)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Explain this query',
        settings: {},
      })

      await waitForChatPrompts(['Explain this query'])

      const firstStreamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, firstStreamId, { content: 'Sure', kind: 'content' })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, firstStreamId, {
        responseId: 'resp_attached_clear',
        transport: 'responses',
      })

      useAiStore.getState().clearAttachedContext(TEST_TAB_ID)
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })

      await waitForChatPrompts(['Explain this query', 'Follow up'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages

      expect(
        secondMessages.some((message) =>
          message.content.includes('The following SQL statement is the context')
        )
      ).toBe(false)
      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('does not inject context message when no context is attached', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'General question',
        settings: {},
      })

      await waitForChatPrompts(['General question'])

      const params = mockSendAiChat.mock.calls[0][0]
      const contextMsg = params.messages.find(
        (message: { role: string; content: string }) =>
          message.role === 'user' &&
          message.content.includes('The following SQL statement is the context')
      )
      expect(contextMsg).toBeUndefined()
    })

    it('aborts stream setup if cancelled during schema retrieval', async () => {
      mockSemanticSearch.mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(() => resolve([]), SLOW_SEARCH_DELAY_MS))
      )

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      useAiStore.getState().cancelStream(TEST_TAB_ID)

      await new Promise((resolve) => setTimeout(resolve, CANCEL_SETTLE_DELAY_MS))

      expect(mockSendAiChat).not.toHaveBeenCalled()
    })

    it('waits for schema index when status is building then proceeds', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'building',
        tablesDone: 0,
        tablesTotal: 5,
        lastBuildTimestamp: 0,
      })

      setTimeout(() => {
        setSchemaIndexStatus(SCHEMA_SESSION_ID, {
          status: 'ready',
          tablesDone: 5,
          tablesTotal: 5,
          lastBuildTimestamp: Date.now(),
        })
      }, INDEX_READY_DELAY_MS)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(requireTab(TEST_TAB_ID).isWaitingForIndex).toBe(true)
      })

      await vi.waitFor(
        () => {
          expect(mockSendAiChat).toHaveBeenCalled()
        },
        { timeout: 5000 }
      )

      expect(requireTab(TEST_TAB_ID).isWaitingForIndex).toBe(false)
    })

    it('handles schema retrieval error gracefully', async () => {
      mockSemanticSearch.mockRejectedValueOnce(new Error('Search engine unavailable'))

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const tab = requireTab(TEST_TAB_ID)
      const systemMsg = requireDefined(
        tab.messages.find((message) => message.role === 'system'),
        'systemMsg'
      )
      expect(systemMsg.content).not.toContain('Database schema:')
      expect(tab.messages.find((message) => message.kind === 'schema-context')).toBeUndefined()
    })
  })
})
