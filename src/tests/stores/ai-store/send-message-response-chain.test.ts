import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import {
  AI_ENDPOINT_KEY,
  ALT_AI_ENDPOINT,
  ORDERS_SEMANTIC_CHUNK,
  READY_FIXED_INDEX_STATUS,
} from './store.fixtures'
import {
  mockSendAiChat,
  mockSemanticSearch,
  aiStoreFakeState,
  SCHEMA_SESSION_ID,
  setSchemaIndexStatus,
  requireTab,
  requireActiveStreamId,
  waitForChatPrompts,
  expectSemanticSearchPrompts,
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
    it('passes previousResponseId on follow-up messages after a responses-api completion', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstStreamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, firstStreamId, { content: 'Hello back', kind: 'content' })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, firstStreamId, {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBe('resp_abc')

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Follow up'])

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBe('resp_abc')
    })

    it('reuses previousResponseId when new schema context is appended (cumulative model)', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      const highRelevanceScore = 0.95
      mockSemanticSearch.mockResolvedValueOnce([
        { ...ORDERS_SEMANTIC_CHUNK, score: highRelevanceScore },
      ])

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show me orders',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Show me orders'])

      expectSemanticSearchPrompts(['Hello', 'Show me orders'])
      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBe('resp_abc')
    })

    it('does not reuse previousResponseId when the model changes', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: { model: 'different-model' },
      })

      await waitForChatPrompts(['Hello', 'Follow up'])

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('does not reuse previousResponseId when the endpoint changes', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      aiStoreFakeState.settings[AI_ENDPOINT_KEY] = ALT_AI_ENDPOINT

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Follow up'])

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('clears previousResponseId when a new conversation is started', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_conversation',
        transport: 'responses',
      })

      useAiStore.getState().clearConversation(TEST_TAB_ID)
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Fresh start',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Fresh start'])

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('sends system prompt without schema when semantic search returns empty', async () => {
      mockSemanticSearch.mockResolvedValueOnce([])

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await vi.waitFor(() => {
        const tab = requireTab(TEST_TAB_ID)
        expect(tab.messages.map((message) => message.role)).toEqual(['system', 'user'])
      })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.messages[0].role).toBe('system')
      const baseSystemMessage = requireDefined(
        tab.messages.find((message) => message.role === 'system' && !message.kind),
        'baseSystemMessage'
      )
      expect(baseSystemMessage.content).toContain(
        'You are an expert SQL assistant integrated into a database client'
      )
      expect(baseSystemMessage.content).not.toContain('Database schema:')
      expect(tab.messages[1].role).toBe('user')
    })

    it('preserves old schema context and reuses response chain when follow-up retrieval returns empty', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstStreamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, firstStreamId, { content: 'Hello back', kind: 'content' })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, firstStreamId, {
        responseId: 'resp_schema_clear',
        transport: 'responses',
      })

      mockSemanticSearch.mockResolvedValueOnce([])

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Unrelated follow up',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Unrelated follow up'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages

      expect(
        secondMessages.some((message) => message.content.includes('CREATE TABLE `testdb`.`users`'))
      ).toBe(true)
      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBe('resp_schema_clear')
    })
  })
})
