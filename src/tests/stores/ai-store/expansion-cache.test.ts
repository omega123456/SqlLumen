import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { AI_ENDPOINT_KEY, ALT_AI_ENDPOINT } from './store.fixtures'
import {
  mockSendAiChat,
  mockAiQueryExpand,
  mockSemanticSearch,
  aiStoreFakeState,
  requireActiveStreamId,
  waitForChatPrompts,
  waitForSemanticSearchPrompts,
  waitForQueryExpandMessages,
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
  describe('expansion cache', () => {
    it('cache hit skips the IPC call on second identical message with same context', async () => {
      // First call — should invoke aiQueryExpand
      useAiStore.getState().sendMessage('tab-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'cache test',
        settings: {},
      })
      await waitForQueryExpandMessages(['cache test'])

      // Wait for stream setup
      await waitForChatPrompts(['cache test'])

      // Simulate stream done
      const streamId = requireActiveStreamId('tab-cache')
      useAiStore.getState().onStreamDone('tab-cache', streamId, {
        transport: 'chat_completions',
      })

      // Clear conversation so context is the same on second call
      useAiStore.getState().clearConversation('tab-cache')

      // Reset mocks
      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()
      mockSendAiChat.mockClear()

      // Second call with same message and same (empty) context — should skip aiQueryExpand (cache hit)
      useAiStore.getState().sendMessage('tab-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'cache test',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['cache test'])

      // aiQueryExpand should NOT have been called (cache hit)
      expect(mockAiQueryExpand).not.toHaveBeenCalled()
    })

    it('cache is cleared on cleanupTab', async () => {
      useAiStore.getState().sendMessage('tab-cleanup-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'test',
        settings: {},
      })
      await waitForQueryExpandMessages(['test'])

      useAiStore.getState().cleanupTab('tab-cleanup-cache')

      // Re-create the tab and send same message — should call aiQueryExpand again
      mockAiQueryExpand.mockClear()
      useAiStore.getState().sendMessage('tab-cleanup-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'test',
        settings: {},
      })
      await waitForQueryExpandMessages(['test'])
    })

    it('does not cache malformed expansion fallbacks and retries expansion on the next identical prompt', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({ text: '{broken json' })

      useAiStore.getState().sendMessage('tab-bad-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'same prompt',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['same prompt'])

      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt'])

      useAiStore.getState().onStreamDone('tab-bad-cache', requireActiveStreamId('tab-bad-cache'), {
        transport: 'chat_completions',
      })
      useAiStore.getState().clearConversation('tab-bad-cache')

      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()

      mockAiQueryExpand.mockResolvedValueOnce({
        text: JSON.stringify({
          queries: ['better expansion'],
          hypotheticalSql: '',
          entities: [],
          joins: [],
          metrics: [],
        }),
      })

      useAiStore.getState().sendMessage('tab-bad-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'same prompt',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['same prompt'])

      await waitForQueryExpandMessages(['same prompt'])
      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt', 'better expansion'])
    })

    it('does not cache JSON-valid but invalid-shaped expansion responses', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({ text: '{}' })

      useAiStore.getState().sendMessage('tab-invalid-shape-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'same prompt',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['same prompt'])

      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt'])

      useAiStore
        .getState()
        .onStreamDone('tab-invalid-shape-cache', requireActiveStreamId('tab-invalid-shape-cache'), {
          transport: 'chat_completions',
        })
      useAiStore.getState().clearConversation('tab-invalid-shape-cache')

      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()

      mockAiQueryExpand.mockResolvedValueOnce({
        text: JSON.stringify({
          queries: ['recovered expansion'],
          hypotheticalSql: '',
          entities: [],
          joins: [],
          metrics: [],
        }),
      })

      useAiStore.getState().sendMessage('tab-invalid-shape-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'same prompt',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['same prompt'])

      await waitForQueryExpandMessages(['same prompt'])
      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt', 'recovered expansion'])
    })

    it('treats endpoint changes as a cache miss', async () => {
      useAiStore.getState().sendMessage('tab-endpoint-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'cache test',
        settings: {},
      })

      await waitForQueryExpandMessages(['cache test'])

      useAiStore
        .getState()
        .onStreamDone('tab-endpoint-cache', requireActiveStreamId('tab-endpoint-cache'), {
          transport: 'chat_completions',
        })
      useAiStore.getState().clearConversation('tab-endpoint-cache')

      aiStoreFakeState.settings[AI_ENDPOINT_KEY] = ALT_AI_ENDPOINT

      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()

      useAiStore.getState().sendMessage('tab-endpoint-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'cache test',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['cache test'])
      await waitForQueryExpandMessages(['cache test'])
    })
  })
})
