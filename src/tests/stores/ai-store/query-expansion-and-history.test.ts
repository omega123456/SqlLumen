import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { AI_HYDE_ENABLED_KEY } from './store.fixtures'
import {
  mockAiQueryExpand,
  mockSemanticSearch,
  aiStoreFakeState,
  requireActiveStreamId,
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
  describe('query expansion — structured JSON parsing', () => {
    it('parses full structured response with HyDE, entities, joins, metrics', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({
        text: JSON.stringify({
          queries: ['q1', 'q2'],
          hypotheticalSql: 'SELECT u.* FROM users u JOIN orders o ON u.id = o.user_id',
          entities: ['users', 'orders'],
          joins: ['users → orders'],
          metrics: ['revenue'],
        }),
      })

      useAiStore.getState().sendMessage('tab-struct', {
        connectionId: TEST_CONNECTION_ID,
        message: 'revenue by user',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['revenue by user'])

      const queries = mockSemanticSearch.mock.calls[0][1]
      expect(queries[0]).toBe('revenue by user') // original always first
      expect(queries).toContain('q1')
      expect(queries).toContain('q2')
      expect(queries).toContain('SELECT u.* FROM users u JOIN orders o ON u.id = o.user_id')
      expect(
        queries.some((query: string) => query.includes('users') && query.includes('orders'))
      ).toBe(true)
      expect(queries.some((query: string) => query.includes('revenue'))).toBe(true)
    })

    it('parses flat queries-only response (no HyDE/entities)', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({
        text: '{"queries":["flat query 1","flat query 2"]}',
      })

      useAiStore.getState().sendMessage('tab-flat', {
        connectionId: TEST_CONNECTION_ID,
        message: 'test',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['test'])

      const queries = mockSemanticSearch.mock.calls[0][1]
      expect(queries[0]).toBe('test')
      expect(queries).toContain('flat query 1')
      expect(queries).toContain('flat query 2')
    })

    it('falls back to original message on malformed JSON', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({ text: '{broken json' })

      useAiStore.getState().sendMessage('tab-bad', {
        connectionId: TEST_CONNECTION_ID,
        message: 'my question',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['my question'])

      const queries = mockSemanticSearch.mock.calls[0][1]
      expect(queries).toEqual(['my question'])
    })

    it('re-parses cached expansion responses with the current HyDE setting on cache hit', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({
        text: JSON.stringify({
          queries: ['flat query 1'],
          hypotheticalSql: 'SELECT * FROM cached_hyde_table',
          entities: ['cached_hyde_table'],
          joins: [],
          metrics: [],
        }),
      })

      useAiStore.getState().sendMessage('tab-hyde-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'cacheable prompt',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['cacheable prompt'])

      expect(mockSemanticSearch.mock.calls[0][1]).toContain('SELECT * FROM cached_hyde_table')

      useAiStore
        .getState()
        .onStreamDone('tab-hyde-cache', requireActiveStreamId('tab-hyde-cache'), {
          transport: 'chat_completions',
        })
      useAiStore.getState().clearConversation('tab-hyde-cache')

      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()

      aiStoreFakeState.settings[AI_HYDE_ENABLED_KEY] = 'false'

      useAiStore.getState().sendMessage('tab-hyde-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'cacheable prompt',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['cacheable prompt'])

      expect(mockAiQueryExpand).not.toHaveBeenCalled()
      expect(mockSemanticSearch.mock.calls[0][1]).not.toContain('SELECT * FROM cached_hyde_table')
    })
  })

  describe('conversation history threading', () => {
    it('threads conversation context into expansion request', async () => {
      // First send to create a conversation
      useAiStore.getState().sendMessage('tab-ctx', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      await waitForQueryExpandMessages(['Hello'])

      // Simulate an assistant response
      const streamId = requireActiveStreamId('tab-ctx')
      useAiStore
        .getState()
        .onStreamChunk('tab-ctx', streamId, { content: 'Hi there!', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-ctx', streamId, {
        transport: 'chat_completions',
      })

      // Clear the mock and send a follow-up
      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()

      useAiStore.getState().sendMessage('tab-ctx', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Now show me orders',
        settings: {},
      })

      await waitForQueryExpandMessages(['Now show me orders'])

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.conversationContext).toBeDefined()
      expect(expandCall.conversationContext).toContain('Hello')
    })

    it('includes attached SQL in expansion request', async () => {
      useAiStore.getState().setAttachedContext('tab-sql', {
        sql: 'SELECT id FROM customers',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 26 },
      })

      useAiStore.getState().sendMessage('tab-sql', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Explain this',
        settings: {},
      })

      await waitForQueryExpandMessages(['Explain this'])

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.userMessage).toContain('SELECT id FROM customers')
    })
  })
})
