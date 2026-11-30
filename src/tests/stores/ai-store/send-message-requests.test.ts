import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import {
  AI_ENABLE_REASONING_KEY,
  AI_ENDPOINT_KEY,
  AI_MODEL_KEY,
  AI_PREFER_RESPONSES_API_KEY,
  DEFAULT_AI_ENDPOINT,
  DEFAULT_AI_MODEL,
  DEFAULT_MAX_TOKENS,
  DEFAULT_TEMPERATURE,
  EXPECTED_DEFAULT_EXPANDED_QUERIES,
  OVERRIDE_MAX_TOKENS,
  OVERRIDE_TEMPERATURE,
  PENDING_AI_ENDPOINT,
} from './store.fixtures'
import {
  mockSendAiChat,
  mockAiQueryExpand,
  mockSemanticSearch,
  aiStoreFakeState,
  requireTab,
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
  describe('sendMessage', () => {
    it('adds the user message, starts generating and clears a previous error', () => {
      useAiStore.getState().setError(TEST_TAB_ID, 'some error')

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello AI',
        settings: {},
      })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.messages).toEqual([
        expect.objectContaining({
          role: 'user',
          content: 'Hello AI',
          id: expect.any(String),
          timestamp: expect.any(Number),
        }),
      ])
      expect(tab.messages[0].id).toBeTruthy()
      expect(tab.messages[0].timestamp).toBeGreaterThan(0)
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBeTruthy()
      expect(tab.error).toBeNull()
    })

    it('replaces a trailing failed user message instead of duplicating it on resend', () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello AI',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamError(TEST_TAB_ID, streamId, 'Request failed')
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello AI',
        settings: {},
      })

      const userMessages = requireTab(TEST_TAB_ID).messages.filter(
        (message) => message.role === 'user'
      )
      expect(userMessages.map((message) => message.content)).toEqual(['Hello AI'])
    })

    it('calls listenToAiStream and sendAiChat', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(requireTab(TEST_TAB_ID)._unlisten).toEqual(expect.any(Function))
      })

      expect(mockSendAiChat).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          endpoint: DEFAULT_AI_ENDPOINT,
          model: DEFAULT_AI_MODEL,
          temperature: DEFAULT_TEMPERATURE,
          maxTokens: DEFAULT_MAX_TOKENS,
          preferResponsesApi: false,
          streamId: expect.any(String),
          messages: expect.arrayContaining([
            expect.objectContaining({ role: 'user', content: 'Hello' }),
          ]),
        })
      )
      expect(mockSendAiChat.mock.calls[0][0].streamId).toBeTruthy()
    })

    it('passes override settings when provided', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {
          model: 'gpt-4',
          temperature: OVERRIDE_TEMPERATURE,
          maxTokens: OVERRIDE_MAX_TOKENS,
        },
      })

      await waitForChatPrompts(['Hello'])

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.model).toBe('gpt-4')
      expect(params.temperature).toBe(OVERRIDE_TEMPERATURE)
      expect(params.maxTokens).toBe(OVERRIDE_MAX_TOKENS)
    })

    it('uses pending reasoning setting when building AI requests', async () => {
      aiStoreFakeState.settings[AI_ENABLE_REASONING_KEY] = 'true'
      aiStoreFakeState.pendingChanges[AI_ENABLE_REASONING_KEY] = 'false'

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.enableReasoning).toBe(false)
    })

    it('uses pending responses transport setting when building AI requests', async () => {
      aiStoreFakeState.settings[AI_PREFER_RESPONSES_API_KEY] = 'false'
      aiStoreFakeState.pendingChanges[AI_PREFER_RESPONSES_API_KEY] = 'true'

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.preferResponsesApi).toBe(true)
    })

    it('uses pending endpoint and model settings when building AI requests', async () => {
      aiStoreFakeState.pendingChanges[AI_ENDPOINT_KEY] = PENDING_AI_ENDPOINT
      aiStoreFakeState.pendingChanges[AI_MODEL_KEY] = 'gemma-pending'

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.endpoint).toBe(PENDING_AI_ENDPOINT)
      expect(params.model).toBe('gemma-pending')
    })

    it('calls aiQueryExpand for query expansion before semantic search', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show me all users',
        settings: {},
      })

      await waitForQueryExpandMessages(['Show me all users'])

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.userMessage).toContain('Show me all users')
      expect(expandCall.systemPrompt).toContain('SQL schema search assistant')
      expect(expandCall.systemPrompt).toContain('prefer database-qualified names')
    })

    it('calls semanticSearch with expanded queries including HyDE and entities', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show me all users',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['Show me all users'])

      const searchCall = mockSemanticSearch.mock.calls[0]
      expect(searchCall[0]).toBe(TEST_CONNECTION_ID)
      const queries = searchCall[1]
      expect(queries).toEqual(EXPECTED_DEFAULT_EXPANDED_QUERIES)
    })

    it('passes retrieval hints including editor tables when attached context is set', async () => {
      const attachedSqlEndColumn = 40
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, {
        sql: 'SELECT * FROM `ecommerce_db`.`orders`',
        range: {
          startLineNumber: 1,
          endLineNumber: 1,
          startColumn: 1,
          endColumn: attachedSqlEndColumn,
        },
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Explain this query',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['Explain this query'])

      const searchCall = mockSemanticSearch.mock.calls[0]
      const hints = requireDefined(searchCall[2], 'retrieval hints')
      expect(hints.editorTables).toBeDefined()
      expect(Array.isArray(hints.editorTables)).toBe(true)
      expect(
        hints.editorTables.some((table: { tableName: string }) => table.tableName === 'orders')
      ).toBe(true)
      expect(hints.recentTables).toBeDefined()
      expect(hints.acceptedTables).toBeDefined()
    })

    it('assembles recentTables hints from query store tab content', async () => {
      useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'idle')
      useQueryStore.setState((state) => ({
        tabs: {
          ...state.tabs,
          [TEST_TAB_ID]: {
            ...state.tabs[TEST_TAB_ID],
            content: 'SELECT * FROM `mydb`.`customers` WHERE active = 1',
          },
        },
      }))

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Query about customers',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['Query about customers'])

      const hints = requireDefined(mockSemanticSearch.mock.calls[0][2], 'retrieval hints')
      expect(
        hints.recentTables.some((table: { tableName: string }) => table.tableName === 'customers')
      ).toBe(true)
    })

    it('dedupes and trims expanded queries while preserving the original message', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({
        text: '{"queries":["  Show me all users  ","search query 1","search query 1","   "],"hypotheticalSql":"","entities":[],"joins":[],"metrics":[]}',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show me all users',
        settings: {},
      })

      await waitForSemanticSearchPrompts(['Show me all users'])

      const searchCall = mockSemanticSearch.mock.calls[0]
      expect(searchCall[1]).toEqual(['Show me all users', 'search query 1'])
    })
  })
})
