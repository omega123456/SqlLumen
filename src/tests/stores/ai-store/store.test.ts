import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'
import type { AiChatRequest, AiMessage } from '../../../lib/ai-commands'
import type { RetrievalHints, SchemaIndexStatus } from '../../../lib/schema-index-commands'
import { useAiStore } from '../../../stores/ai-store'
import type { TabAiState } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import type { TabStatus } from '../../../stores/query-store'
import { useAiFeedbackStore } from '../../../stores/ai-feedback-store'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import {
  AI_ENABLE_REASONING_KEY,
  AI_ENDPOINT_KEY,
  AI_HYDE_ENABLED_KEY,
  AI_MODEL_KEY,
  AI_PREFER_RESPONSES_API_KEY,
  ALT_AI_ENDPOINT,
  CANCEL_SETTLE_DELAY_MS,
  COMPOSITE_DEDUP_MEMORIES,
  DEDUP_MEMORIES,
  DEFAULT_AI_ENDPOINT,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_SETTINGS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_QUERY_EXPANSION,
  DEFAULT_SCHEMA_TOKEN_BUDGET,
  DEDUP_MEMORY_IDS,
  DEFAULT_SEMANTIC_CHUNKS,
  DEFAULT_TEMPERATURE,
  EXPECTED_DEFAULT_EXPANDED_QUERIES,
  FIRE_AND_FORGET_DELAY_MS,
  HEADER_TEST_SEMANTIC_CHUNKS,
  INDEX_READY_DELAY_MS,
  LARGE_DDL_LENGTH,
  MEDIUM_DDL_LENGTH,
  MEMORY_SEARCH_LIMIT,
  MULTI_SCOPE_MEMORIES,
  NOVEL_DEDUP_MEMORY,
  NOVEL_DEDUP_MEMORY_IDS,
  ORDERS_SEMANTIC_CHUNK,
  OVERRIDE_MAX_TOKENS,
  OVERRIDE_TEMPERATURE,
  PENDING_AI_ENDPOINT,
  READY_FIXED_INDEX_STATUS,
  SLOW_SEARCH_DELAY_MS,
  SORT_ORDER_SEMANTIC_CHUNKS,
} from './store.fixtures'

interface MockIndexStatus {
  status: SchemaIndexStatus['status']
  tablesDone: number
  tablesTotal: number
  lastBuildTimestamp: number
}

interface QueryExpandRequestArg {
  userMessage: string
  conversationContext?: string
  [key: string]: unknown
}

function defaultIndexStatus(): MockIndexStatus {
  return {
    status: 'ready',
    tablesDone: 0,
    tablesTotal: 0,
    lastBuildTimestamp: Date.now(),
  }
}

let mockSettings: Record<string, string> = { ...DEFAULT_AI_SETTINGS }
let mockPendingChanges: Record<string, string> = {}

const mockSendAiChat = vi
  .fn<(request: AiChatRequest) => Promise<void>>()
  .mockResolvedValue(undefined)
const mockCancelAiStream = vi.fn<(streamId: string) => Promise<void>>().mockResolvedValue(undefined)
const mockAiQueryExpand = vi
  .fn<(request: QueryExpandRequestArg) => Promise<typeof DEFAULT_QUERY_EXPANSION>>()
  .mockResolvedValue(DEFAULT_QUERY_EXPANSION)
const mockSemanticSearch = vi
  .fn<
    (
      sessionId: string,
      queries: string[],
      hints?: RetrievalHints
    ) => Promise<typeof DEFAULT_SEMANTIC_CHUNKS>
  >()
  .mockResolvedValue(DEFAULT_SEMANTIC_CHUNKS)
const mockSearchMemories = vi
  .fn<(payload: Record<string, unknown>) => Promise<unknown[]>>()
  .mockResolvedValue([])

let mockIndexStatus: MockIndexStatus = defaultIndexStatus()

const SCHEMA_SESSION_ID = TEST_CONNECTION_ID

function setSchemaIndexStatus(sessionId: string, status: MockIndexStatus): void {
  mockIndexStatus = status
  useSchemaIndexStore.setState({
    connections: {
      [sessionId]: {
        status: status.status,
        phase: status.status === 'building' ? 'embedding' : null,
        tablesDone: status.tablesDone,
        tablesTotal: status.tablesTotal,
        lastBuildTimestamp: status.lastBuildTimestamp,
      },
    },
    profileToSessions: { 'profile-1': [sessionId] },
    sessionToProfile: { [sessionId]: 'profile-1' },
  })
}

function resetStores(): void {
  useAiStore.setState(useAiStore.getInitialState(), true)
  useAiFeedbackStore.setState(useAiFeedbackStore.getInitialState(), true)
  useQueryStore.setState(useQueryStore.getInitialState(), true)
  useSchemaIndexStore.setState(useSchemaIndexStore.getInitialState(), true)
  resetSettingsStore(mockSettings)
  useSettingsStore.setState({ pendingChanges: mockPendingChanges })
  useToastStore.setState({ toasts: [] })
  _resetToastTimeoutsForTests()
}

function systemMessagesOf(messages: AiMessage[]): AiMessage[] {
  return messages.filter((message) => message.role === 'system')
}

function getTab(tabId: string): TabAiState | undefined {
  return useAiStore.getState().tabs[tabId]
}

function requireTab(tabId: string): TabAiState {
  return requireDefined(useAiStore.getState().tabs[tabId], `AI tab ${tabId}`)
}

function requireActiveStreamId(tabId: string): string {
  return requireDefined(requireTab(tabId).activeStreamId, `activeStreamId for ${tabId}`)
}

async function waitForChatPrompts(expectedLastUserPrompts: string[]): Promise<void> {
  await vi.waitFor(() => {
    const lastUserPrompts = mockSendAiChat.mock.calls.map((call) => {
      const messages = call[0].messages
      return messages[messages.length - 1]?.content
    })
    expect(lastUserPrompts).toEqual(expectedLastUserPrompts)
  })
}

function expectSemanticSearchPrompts(expectedPrimaryQueries: string[]): void {
  const actual = mockSemanticSearch.mock.calls.map((call) => ({
    sessionId: call[0],
    primaryQuery: call[1][0],
  }))
  expect(actual).toEqual(
    expectedPrimaryQueries.map((primaryQuery) => ({
      sessionId: TEST_CONNECTION_ID,
      primaryQuery: primaryQuery,
    }))
  )
}

async function waitForSemanticSearchPrompts(expectedPrimaryQueries: string[]): Promise<void> {
  await vi.waitFor(() => {
    expectSemanticSearchPrompts(expectedPrimaryQueries)
  })
}

async function waitForQueryExpandMessages(expectedSubstrings: string[]): Promise<void> {
  await vi.waitFor(() => {
    const calls = mockAiQueryExpand.mock.calls.map((call) => call[0])
    expect(calls).toEqual(
      expectedSubstrings.map((substring) =>
        expect.objectContaining({ userMessage: expect.stringContaining(substring) })
      )
    )
  })
}

beforeEach(() => {
  mockSettings = { ...DEFAULT_AI_SETTINGS }
  mockPendingChanges = {}
  resetStores()
  vi.clearAllMocks()
  mockSendAiChat.mockResolvedValue(undefined)
  mockCancelAiStream.mockResolvedValue(undefined)
  mockAiQueryExpand.mockResolvedValue(DEFAULT_QUERY_EXPANSION)
  mockSemanticSearch.mockResolvedValue(DEFAULT_SEMANTIC_CHUNKS)
  mockIndexStatus = defaultIndexStatus()
  mockSearchMemories.mockResolvedValue([])
  ipc.overrideArgs<{ request: AiChatRequest }>('ai_chat', (args) => mockSendAiChat(args.request))
  ipc.overrideArgs<{ streamId: string }>('ai_cancel', (args) => mockCancelAiStream(args.streamId))
  ipc.overrideArgs<{ req: QueryExpandRequestArg }>('ai_query_expand', (args) =>
    mockAiQueryExpand(args.req)
  )
  ipc.overridePayload<{ sessionId: string; queries: string[]; hints?: RetrievalHints }>(
    'semantic_search',
    (payload) => mockSemanticSearch(payload.sessionId, payload.queries, payload.hints)
  )
  ipc.overridePayload('search_memories', (payload) => mockSearchMemories(payload))
  ipc.override('get_all_settings', () => ({ ...mockSettings }))
  ipc.override('get_setting', (args) => {
    const key = String(args?.key ?? '')
    return mockSettings[key] ?? null
  })
  ipc.override('get_index_status', () => ({ status: mockIndexStatus.status }))
  setSchemaIndexStatus(SCHEMA_SESSION_ID, mockIndexStatus)
})

afterEach(() => {
  vi.restoreAllMocks()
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
      mockSettings[AI_ENABLE_REASONING_KEY] = 'true'
      mockPendingChanges[AI_ENABLE_REASONING_KEY] = 'false'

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
      mockSettings[AI_PREFER_RESPONSES_API_KEY] = 'false'
      mockPendingChanges[AI_PREFER_RESPONSES_API_KEY] = 'true'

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
      mockPendingChanges[AI_ENDPOINT_KEY] = PENDING_AI_ENDPOINT
      mockPendingChanges[AI_MODEL_KEY] = 'gemma-pending'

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
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, {
        sql: 'SELECT * FROM `ecommerce_db`.`orders`',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 40 },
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

    it('injects system message with retrieved DDL from semantic search', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await vi.waitFor(() => {
        const tab = requireTab(TEST_TAB_ID)
        expect(tab.messages.map((message) => ({ role: message.role, kind: message.kind }))).toEqual(
          [
            { role: 'system', kind: undefined },
            { role: 'user', kind: 'schema-context' },
            { role: 'user', kind: undefined },
          ]
        )
      })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.messages[0].role).toBe('system')
      const baseSystemMessage = requireDefined(
        tab.messages.find((message) => message.role === 'system' && !message.kind),
        'baseSystemMessage'
      )
      const schemaContextMessage = requireDefined(
        tab.messages.find((message) => message.kind === 'schema-context'),
        'schemaContextMessage'
      )

      expect(baseSystemMessage.content).toContain(
        'You are an expert SQL assistant integrated into a database client'
      )
      expect(baseSystemMessage.content).toContain(
        'additional context messages containing relevant schema, SQL, or user-note context'
      )
      expect(baseSystemMessage.content).toContain('database-qualified name')
      expect(schemaContextMessage.role).toBe('user')
      expect(schemaContextMessage.content).toContain('CREATE TABLE `testdb`.`users`')
      const userMessages = tab.messages.filter((message) => message.role === 'user')
      expect(userMessages).toEqual([
        expect.objectContaining({
          kind: 'schema-context',
          content: expect.stringContaining('CREATE TABLE `testdb`.`users`'),
        }),
        expect.objectContaining({ content: 'First message' }),
      ])
    })

    it('includes dbName in semantic search debug logging payload', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await waitForChatPrompts(['First message'])

      expect(
        ipc.payloads<Record<string, unknown>>('log_frontend').some((payload) => {
          return (
            payload.level === 'debug' && String(payload.message ?? '').includes('"dbName":"testdb"')
          )
        })
      ).toBe(true)
    })

    it('updates providedChunkKeys on the tab after retrieval', async () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await vi.waitFor(() => {
        const tab = requireTab(TEST_TAB_ID)
        expect(tab.providedChunkKeys).toEqual({ 'testdb.users:table': true })
      })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.cumulativeSchemaTokens).toBeGreaterThan(0)
    })

    it('deduplicates schema context on second turn with same chunk keys', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await waitForChatPrompts(['First message'])
      expectSemanticSearchPrompts(['First message'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        transport: 'chat_completions',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await waitForChatPrompts(['First message', 'First message'])

      expectSemanticSearchPrompts(['First message', 'First message'])
      const schemaContextMessages = requireTab(TEST_TAB_ID).messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages.map((message) => message.content)).toEqual([
        expect.stringContaining('CREATE TABLE `testdb`.`users`'),
      ])
    })

    it('appends a new schema-context message when second turn retrieves different tables', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await waitForChatPrompts(['First message'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        transport: 'chat_completions',
      })

      mockSemanticSearch.mockResolvedValueOnce([ORDERS_SEMANTIC_CHUNK])

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show me orders',
        settings: {},
      })

      await waitForChatPrompts(['First message', 'Show me orders'])

      expectSemanticSearchPrompts(['First message', 'Show me orders'])
      const schemaContextMessages = requireTab(TEST_TAB_ID).messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages.map((message) => message.content)).toEqual([
        expect.stringContaining('CREATE TABLE `testdb`.`users`'),
        expect.stringContaining('CREATE TABLE `testdb`.`orders`'),
      ])
    })

    it('appends schema-context when retrieval hints change for the same prompt', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await waitForChatPrompts(['First message'])
      expectSemanticSearchPrompts(['First message'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        transport: 'chat_completions',
      })

      useAiFeedbackStore
        .getState()
        .recordAccepted(TEST_CONNECTION_ID, [{ dbName: TEST_DATABASE, tableName: 'orders' }])

      mockSemanticSearch.mockResolvedValueOnce([{ ...ORDERS_SEMANTIC_CHUNK, score: 0.99 }])

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await waitForChatPrompts(['First message', 'First message'])

      expectSemanticSearchPrompts(['First message', 'First message'])
      const schemaContextMessages = requireTab(TEST_TAB_ID).messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages.map((message) => message.content)).toEqual([
        expect.stringContaining('CREATE TABLE `testdb`.`users`'),
        expect.stringContaining('CREATE TABLE `testdb`.`orders`'),
      ])
    })

    it('always runs semantic search on each turn even across tabs', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'First message',
        settings: {},
      })

      await waitForChatPrompts(['First message'])
      expectSemanticSearchPrompts(['First message'])

      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        transport: 'chat_completions',
      })

      useAiStore.getState().sendMessage('tab-2', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Different request',
        settings: {},
      })

      await waitForChatPrompts(['First message', 'Different request'])

      expectSemanticSearchPrompts(['First message', 'Different request'])
    })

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

      mockSemanticSearch.mockResolvedValueOnce([{ ...ORDERS_SEMANTIC_CHUNK, score: 0.95 }])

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

      mockSettings[AI_ENDPOINT_KEY] = ALT_AI_ENDPOINT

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

  describe('cancelStream', () => {
    it('stops generating, cancels the active stream over IPC and runs the unlisten function', async () => {
      const unlisten = vi.fn()
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)

      useAiStore.getState().cancelStream(TEST_TAB_ID)

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      expect(tab._unlisten).toBeNull()
      await vi.waitFor(() => {
        expect(mockCancelAiStream).toHaveBeenCalledExactlyOnceWith(streamId)
      })
    })

    it('clears previousResponseId when cancelling an in-flight stream', () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Response',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_keep',
        transport: 'responses',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })
      useAiStore.getState().cancelStream(TEST_TAB_ID)

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
    })

    it('does nothing when no active stream exists', async () => {
      useAiStore.getState().openPanel(TEST_TAB_ID)
      useAiStore.getState().cancelStream(TEST_TAB_ID)

      await new Promise((resolve) => setTimeout(resolve, FIRE_AND_FORGET_DELAY_MS))
      expect(mockCancelAiStream).not.toHaveBeenCalled()
    })

    it('handles cancelAiStream IPC failure gracefully', async () => {
      mockCancelAiStream.mockRejectedValueOnce(new Error('Cancel failed'))

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().cancelStream(TEST_TAB_ID)

      await new Promise((resolve) => setTimeout(resolve, FIRE_AND_FORGET_DELAY_MS))

      expect(requireTab(TEST_TAB_ID).isGenerating).toBe(false)
    })
  })

  describe('onStreamChunk', () => {
    it('creates a new assistant message when no assistant message exists', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'Hello', kind: 'content' })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMsg = requireDefined(
        tab.messages.find((message) => message.role === 'assistant'),
        'assistantMsg'
      )
      expect(assistantMsg.content).toBe('Hello')
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
    })

    it('appends to existing assistant message', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'Hello', kind: 'content' })
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: ' world', kind: 'content' })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMessages = tab.messages.filter((message) => message.role === 'assistant')
      expect(assistantMessages).toEqual([
        {
          id: expect.any(String),
          role: 'assistant',
          content: 'Hello world',
          timestamp: expect.any(Number),
        },
      ])
    })

    it('ignores chunks with a stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      useAiStore.getState().onStreamChunk(TEST_TAB_ID, 'stale-stream-id', {
        content: 'Should be ignored',
        kind: 'content',
      })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMsg = tab.messages.find((message) => message.role === 'assistant')
      expect(assistantMsg).toBeUndefined()
    })

    it('appends thinking chunks to thinkingContent without affecting content', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'think1', kind: 'thinking' })
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'think2', kind: 'thinking' })
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'visible', kind: 'content' })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMsg = requireDefined(
        tab.messages.find((message) => message.role === 'assistant'),
        'assistantMsg'
      )
      expect(assistantMsg.thinkingContent).toBe('think1think2')
      expect(assistantMsg.content).toBe('visible')
    })
  })

  describe('onStreamDone', () => {
    it('stops generating and runs the unlisten function when the stream is done', () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'chunk', kind: 'content' })

      useAiStore.getState().onStreamDone(TEST_TAB_ID, streamId, { transport: 'chat_completions' })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      expect(tab._unlisten).toBeNull()
    })

    it('does not store previousResponseId for a responses completion without assistant output', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamDone(TEST_TAB_ID, streamId, {
        responseId: 'resp_empty',
        transport: 'responses',
      })

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
      expect(requireTab(TEST_TAB_ID).lastCompletedSystemPrompt).toBe('')
      expect(requireTab(TEST_TAB_ID).lastCompletedEndpoint).toBe('')
      expect(requireTab(TEST_TAB_ID).lastCompletedModel).toBe('')
    })

    it('clears previousResponseId after a non-responses completion', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const firstStreamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, firstStreamId, { content: 'Answer', kind: 'content' })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, firstStreamId, {
        responseId: 'resp_999',
        transport: 'responses',
      })
      expect(requireTab(TEST_TAB_ID).previousResponseId).toBe('resp_999')

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Second turn',
        settings: {},
      })
      const secondStreamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamDone(TEST_TAB_ID, secondStreamId, {
        transport: 'chat_completions',
      })

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
      expect(requireTab(TEST_TAB_ID).lastCompletedTransport).toBe('chat_completions')
    })

    it('ignores done event with stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamDone(TEST_TAB_ID, 'stale-stream-id', {
        transport: 'chat_completions',
      })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
    })
  })

  describe('onStreamError', () => {
    it('stops generating, records the error and runs the unlisten function on stream error', () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'chunk', kind: 'content' })

      useAiStore.getState().onStreamError(TEST_TAB_ID, streamId, 'Connection failed')

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(false)
      expect(tab.error).toBe('Connection failed')
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      expect(tab._unlisten).toBeNull()
    })

    it('clears previousResponseId on stream error', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_previous',
        transport: 'responses',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Second turn',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().onStreamError(TEST_TAB_ID, streamId, 'Connection failed')

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
    })

    it('ignores error event with stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamError(TEST_TAB_ID, 'stale-stream-id', 'Should be ignored')

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
      expect(tab.error).toBeNull()
    })
  })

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

  // -------------------------------------------------------------------------
  // Editor lock — AI status management
  // -------------------------------------------------------------------------

  describe('editor lock — AI status management', () => {
    function ensureQueryTab(tabId: string, initialTabStatus: TabStatus = 'idle') {
      useQueryStore.getState().setContent(tabId, 'SELECT 1')
      if (initialTabStatus !== 'idle') {
        useQueryStore.getState().setTabStatus(tabId, initialTabStatus)
      }
    }

    it('locks the editor with ai-pending on send and remembers the previous status', () => {
      ensureQueryTab('tab-lock')
      ensureQueryTab('tab-lock-success', 'success')

      useAiStore.getState().sendMessage('tab-lock', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().sendMessage('tab-lock-success', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      expect(requireTab('tab-lock').connectionId).toBe(TEST_CONNECTION_ID)
      const idleQueryTab = useQueryStore.getState().getTabState('tab-lock')
      expect(idleQueryTab.tabStatus).toBe('ai-pending')
      expect(idleQueryTab.prevTabStatus).toBe('idle')
      const successQueryTab = useQueryStore.getState().getTabState('tab-lock-success')
      expect(successQueryTab.tabStatus).toBe('ai-pending')
      expect(successQueryTab.prevTabStatus).toBe('success')
    })

    it('restores the editor status when the stream is done, fails or is cancelled', () => {
      const tabIds = ['tab-done', 'tab-err', 'tab-cancel']
      tabIds.forEach((tabId) => {
        ensureQueryTab(tabId)
        useAiStore
          .getState()
          .sendMessage(tabId, { connectionId: TEST_CONNECTION_ID, message: 'Hello', settings: {} })
        expect(useQueryStore.getState().getTabState(tabId).tabStatus).toBe('ai-pending')
      })

      useAiStore.getState().onStreamDone('tab-done', requireActiveStreamId('tab-done'), {
        transport: 'chat_completions',
      })
      useAiStore
        .getState()
        .onStreamError('tab-err', requireActiveStreamId('tab-err'), 'Network error')
      useAiStore.getState().cancelStream('tab-cancel')

      tabIds.forEach((tabId) => {
        expect(useQueryStore.getState().getTabState(tabId).tabStatus).toBe('idle')
      })
    })

    it('locks the editor while reviewing and only restores a tab that is in an AI state', () => {
      ensureQueryTab('tab-review', 'success')
      ensureQueryTab('tab-noop', 'success')

      useAiStore.getState().setAiReviewing('tab-review')
      const reviewingQueryTab = useQueryStore.getState().getTabState('tab-review')
      expect(reviewingQueryTab.tabStatus).toBe('ai-reviewing')
      expect(reviewingQueryTab.prevTabStatus).toBe('success')

      useAiStore.getState().restoreTabStatus('tab-review')
      useAiStore.getState().restoreTabStatus('tab-noop')
      useAiStore.getState().restoreTabStatus('nonexistent')

      expect(useQueryStore.getState().getTabState('tab-review').tabStatus).toBe('success')
      expect(useQueryStore.getState().getTabState('tab-noop').tabStatus).toBe('success')
    })

    it('sendAiChat failure restores editor status', async () => {
      ensureQueryTab('tab-fail')
      mockSendAiChat.mockRejectedValueOnce(new Error('Network error'))

      useAiStore.getState().sendMessage('tab-fail', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      expect(useQueryStore.getState().getTabState('tab-fail').tabStatus).toBe('ai-pending')

      await vi.waitFor(() => {
        expect(requireTab('tab-fail').error).toBe('Network error')
      })

      expect(useQueryStore.getState().getTabState('tab-fail').tabStatus).toBe('idle')
    })
  })

  describe('context assembly — headers and token budget', () => {
    it('formats DDL as raw DDL without per-chunk headers or scores', async () => {
      mockSemanticSearch.mockResolvedValueOnce(HEADER_TEST_SEMANTIC_CHUNKS)

      useAiStore.getState().sendMessage('tab-hdr', {
        connectionId: TEST_CONNECTION_ID,
        message: 'show tables',
        settings: {},
      })

      await vi.waitFor(() => {
        const schemaMsg = getTab('tab-hdr')?.messages.find(
          (message) => message.kind === 'schema-context'
        )
        expect(schemaMsg).toBeDefined()
      })

      const schemaMsg = requireDefined(
        requireTab('tab-hdr').messages.find((message) => message.kind === 'schema-context'),
        'schemaMsg'
      )
      // Raw DDL only — no headers, no scores, no "Database schema:" wrapper
      expect(schemaMsg.content).not.toContain('## Table')
      expect(schemaMsg.content).not.toContain('## View')
      expect(schemaMsg.content).not.toContain('score:')
      expect(schemaMsg.content).not.toContain('Database schema:')
      expect(schemaMsg.content).toContain('CREATE TABLE `testdb`.`users` (id INT);')
      expect(schemaMsg.content).toContain('CREATE VIEW orders_view AS SELECT 1;')
    })

    it('enforces token budget — all chunks fit under default budget', async () => {
      const bigDdl = 'X'.repeat(MEDIUM_DDL_LENGTH)
      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 1,
          chunkKey: 'db.a:table',
          dbName: 'db',
          tableName: 'a',
          chunkType: 'table',
          ddlText: bigDdl,
          refDbName: null,
          refTableName: null,
          score: 0.9,
        },
        {
          chunkId: 2,
          chunkKey: 'db.b:table',
          dbName: 'db',
          tableName: 'b',
          chunkType: 'table',
          ddlText: bigDdl,
          refDbName: null,
          refTableName: null,
          score: 0.8,
        },
      ])

      useAiStore.getState().sendMessage('tab-budget', {
        connectionId: TEST_CONNECTION_ID,
        message: 'show all',
        settings: {},
      })

      await vi.waitFor(() => {
        const schemaMsg = getTab('tab-budget')?.messages.find(
          (message) => message.kind === 'schema-context'
        )
        expect(schemaMsg).toBeDefined()
      })

      const ddl = requireDefined(
        requireTab('tab-budget').messages.find((message) => message.kind === 'schema-context'),
        'schemaMsg'
      ).content
      expect(ddl).toContain('X')
      expect(ddl.split('\n\n')).toEqual([bigDdl, bigDdl])
    })

    it('sorts results: tables first, then views, then routines', async () => {
      mockSemanticSearch.mockResolvedValueOnce(SORT_ORDER_SEMANTIC_CHUNKS)

      useAiStore.getState().sendMessage('tab-sort', {
        connectionId: TEST_CONNECTION_ID,
        message: 'show',
        settings: {},
      })

      await vi.waitFor(() => {
        const schemaMsg = getTab('tab-sort')?.messages.find(
          (message) => message.kind === 'schema-context'
        )
        expect(schemaMsg).toBeDefined()
      })

      const ddl = requireDefined(
        requireTab('tab-sort').messages.find((message) => message.kind === 'schema-context'),
        'schemaMsg'
      ).content
      const tableIdx = ddl.indexOf('TABLE users')
      const viewIdx = ddl.indexOf('VIEW vw')
      const procIdx = ddl.indexOf('PROCEDURE proc1')

      expect(tableIdx).toBeLessThan(viewIdx)
      expect(viewIdx).toBeLessThan(procIdx)
    })
  })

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

      mockSettings[AI_HYDE_ENABLED_KEY] = 'false'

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

      mockSettings[AI_ENDPOINT_KEY] = ALT_AI_ENDPOINT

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

  describe('memory retrieval integration', () => {
    it('calls searchMemories before query expansion', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: TEST_CONNECTION_ID,
          content: 'Users table has email column',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSearchMemories).toHaveBeenCalledExactlyOnceWith({
          sessionId: TEST_CONNECTION_ID,
          query: 'Show users',
          limit: MEMORY_SEARCH_LIMIT,
        })
      })

      await waitForQueryExpandMessages(['Show users'])

      // Memory should be called before expansion
      const memoryCallOrder = mockSearchMemories.mock.invocationCallOrder[0]
      const expandCallOrder = mockAiQueryExpand.mock.invocationCallOrder[0]
      expect(memoryCallOrder).toBeLessThan(expandCallOrder)
    })

    it('includes memory content in a separate memory-context message', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: TEST_CONNECTION_ID,
          content: 'The users table stores customer data',
          createdAt: 1000,
          source: 'manual',
        },
        {
          id: 2,
          connectionId: TEST_CONNECTION_ID,
          content: 'Orders use soft deletes',
          createdAt: 2000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-prompt', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })

      await waitForChatPrompts(['Show users'])

      const tab = requireTab('tab-mem-prompt')
      const memMsg = requireDefined(
        tab.messages.find((message) => message.kind === 'memory-context'),
        'memMsg'
      )
      expect(memMsg.role).toBe('user')
      expect(memMsg.content).toContain('## User Notes (from memory)')
      expect(memMsg.content).toContain('- The users table stores customer data')
      expect(memMsg.content).toContain('- Orders use soft deletes')
      // Base system prompt should NOT contain memory
      const baseSystem = requireDefined(
        tab.messages.find((message) => message.role === 'system' && !message.kind),
        'baseSystem'
      )
      expect(baseSystem.content).not.toContain('User Notes')
    })

    it('schema-context appears before memory-context in message list', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: TEST_CONNECTION_ID,
          content: 'Note about users',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-order', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })

      await waitForChatPrompts(['Show users'])

      const tab = requireTab('tab-mem-order')
      const schemaContext = requireDefined(
        tab.messages.find((message) => message.kind === 'schema-context'),
        'schemaContext'
      )
      const memContext = requireDefined(
        tab.messages.find((message) => message.kind === 'memory-context'),
        'memContext'
      )
      expect(schemaContext.content).toContain('CREATE TABLE')
      expect(memContext.content).toContain('User Notes')
      expect(tab.messages.indexOf(schemaContext)).toBeLessThan(tab.messages.indexOf(memContext))
    })

    it('failed memory retrieval does not prevent message sending', async () => {
      mockSearchMemories.mockRejectedValueOnce(new Error('Memory search failed'))

      useAiStore.getState().sendMessage('tab-mem-fail', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })

      await waitForChatPrompts(['Show users'])

      // Should still work, just without memory-context
      const tab = requireTab('tab-mem-fail')
      const memMsg = tab.messages.find((message) => message.kind === 'memory-context')
      expect(memMsg).toBeUndefined()
    })

    it('no memory-context message when no memories exist', async () => {
      mockSearchMemories.mockResolvedValueOnce([])

      useAiStore.getState().sendMessage('tab-mem-empty', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })

      await waitForChatPrompts(['Show users'])

      const tab = requireTab('tab-mem-empty')
      const memMsg = tab.messages.find((message) => message.kind === 'memory-context')
      expect(memMsg).toBeUndefined()
    })

    it('memory content is in memory-context message, not in schema-context', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: TEST_CONNECTION_ID,
          content: 'Important note',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-cache', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })

      await waitForChatPrompts(['Show users'])

      const tab = requireTab('tab-mem-cache')
      const schemaMsg = tab.messages.find((message) => message.kind === 'schema-context')
      if (schemaMsg) {
        expect(schemaMsg.content).not.toContain('User Notes')
        expect(schemaMsg.content).not.toContain('Important note')
      }
      const memMsg = requireDefined(
        tab.messages.find((message) => message.kind === 'memory-context'),
        'memMsg'
      )
      expect(memMsg.content).toContain('Important note')
    })

    it('augments query expansion context with memory content', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: TEST_CONNECTION_ID,
          content: 'Customers are in the crm database',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-expand', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show customers',
        settings: {},
      })

      await waitForQueryExpandMessages(['Show customers'])

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.conversationContext).toContain('User notes:')
      expect(expandCall.conversationContext).toContain('Customers are in the crm database')
    })
  })

  describe('cross-turn cumulative token budget enforcement', () => {
    it('stops appending schema-context once cumulative budget is exhausted across turns', async () => {
      const largeDdl = 'X'.repeat(LARGE_DDL_LENGTH)

      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 1,
          chunkKey: 'db.a:table',
          dbName: 'db',
          tableName: 'a',
          chunkType: 'table',
          ddlText: largeDdl,
          refDbName: null,
          refTableName: null,
          score: 0.9,
        },
      ])

      useAiStore.getState().sendMessage('tab-cum', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 1',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1'])

      const tab1 = requireTab('tab-cum')
      expect(tab1.cumulativeSchemaTokens).toBeGreaterThan(0)
      expect(tab1.messages.filter((message) => message.kind === 'schema-context')).toEqual([
        expect.objectContaining({ content: largeDdl }),
      ])

      const firstStreamId = requireActiveStreamId('tab-cum')
      useAiStore
        .getState()
        .onStreamChunk('tab-cum', firstStreamId, { content: 'Answer', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-cum', firstStreamId, {
        transport: 'chat_completions',
      })

      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 2,
          chunkKey: 'db.b:table',
          dbName: 'db',
          tableName: 'b',
          chunkType: 'table',
          ddlText: largeDdl,
          refDbName: null,
          refTableName: null,
          score: 0.85,
        },
      ])

      useAiStore.getState().sendMessage('tab-cum', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 2',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1', 'Turn 2'])

      useAiStore.getState().onStreamChunk('tab-cum', requireActiveStreamId('tab-cum'), {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-cum', requireActiveStreamId('tab-cum'), {
        transport: 'chat_completions',
      })

      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 3,
          chunkKey: 'db.c:table',
          dbName: 'db',
          tableName: 'c',
          chunkType: 'table',
          ddlText: largeDdl,
          refDbName: null,
          refTableName: null,
          score: 0.8,
        },
      ])

      useAiStore.getState().sendMessage('tab-cum', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 3',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1', 'Turn 2', 'Turn 3'])

      const tabFinal = requireTab('tab-cum')
      const allSchemaContexts = tabFinal.messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(allSchemaContexts).toEqual([
        expect.objectContaining({ content: largeDdl }),
        expect.objectContaining({ content: largeDdl }),
      ])
      expect(tabFinal.cumulativeSchemaTokens).toBeLessThanOrEqual(DEFAULT_SCHEMA_TOKEN_BUDGET)
    })
  })

  describe('clearConversation resets all dedup indices', () => {
    it('resets providedChunkKeys, providedMemoryIds, and cumulativeSchemaTokens', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: TEST_CONNECTION_ID,
          content: 'A memory',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-clr', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      await waitForChatPrompts(['Hello'])

      const tabBefore = requireTab('tab-clr')
      expect(tabBefore.providedChunkKeys).toEqual({ [DEFAULT_SEMANTIC_CHUNKS[0].chunkKey]: true })
      expect(tabBefore.cumulativeSchemaTokens).toBeGreaterThan(0)
      expect(tabBefore.providedMemoryIds).toEqual({ 'connection-1': true })

      useAiStore.getState().clearConversation('tab-clr')

      const tabAfter = requireTab('tab-clr')
      expect(tabAfter.providedChunkKeys).toEqual({})
      expect(tabAfter.providedMemoryIds).toEqual({})
      expect(tabAfter.cumulativeSchemaTokens).toBe(0)
    })
  })

  describe('retryLastMessage removes contiguous context and adjusts dedup indices', () => {
    it('removes turn 2 context and preserves turn 1 indices', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: TEST_CONNECTION_ID,
          content: 'Memory turn 1',
          createdAt: 1000,
          source: 'manual',
        },
      ])
      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 1,
          chunkKey: 'db.t1:table',
          dbName: 'db',
          tableName: 't1',
          chunkType: 'table',
          ddlText: 'CREATE TABLE t1 (id INT);',
          refDbName: null,
          refTableName: null,
          score: 0.9,
        },
      ])

      useAiStore.getState().sendMessage('tab-retry2', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 1',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1'])

      useAiStore.getState().onStreamChunk('tab-retry2', requireActiveStreamId('tab-retry2'), {
        content: 'A1',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-retry2', requireActiveStreamId('tab-retry2'), {
        transport: 'chat_completions',
      })

      const tokenAfterTurn1 = requireTab('tab-retry2').cumulativeSchemaTokens
      expect(tokenAfterTurn1).toBeGreaterThan(0)

      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 2,
          connectionId: TEST_CONNECTION_ID,
          content: 'Memory turn 2',
          createdAt: 2000,
          source: 'manual',
        },
      ])
      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 2,
          chunkKey: 'db.t2:table',
          dbName: 'db',
          tableName: 't2',
          chunkType: 'table',
          ddlText: 'CREATE TABLE t2 (id INT);',
          refDbName: null,
          refTableName: null,
          score: 0.85,
        },
      ])

      useAiStore.getState().sendMessage('tab-retry2', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 2',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1', 'Turn 2'])

      const tabBefore = requireTab('tab-retry2')
      expect(tabBefore.providedChunkKeys['db.t2:table']).toBe(true)
      expect(tabBefore.providedMemoryIds['connection-2']).toBe(true)
      const tokenAfterTurn2 = tabBefore.cumulativeSchemaTokens
      expect(tokenAfterTurn2).toBeGreaterThan(tokenAfterTurn1)

      // Mock empty results for the retry's sendMessage call so no new context is added
      mockSemanticSearch.mockResolvedValueOnce([])
      mockSearchMemories.mockResolvedValueOnce([])

      useAiStore.getState().retryLastMessage('tab-retry2', TEST_CONNECTION_ID, {})
      await waitForChatPrompts(['Turn 1', 'Turn 2', 'Turn 2'])

      const tabAfter = requireTab('tab-retry2')

      // === Turn-1 keys/IDs still present ===
      expect(tabAfter.providedChunkKeys['db.t1:table']).toBe(true)
      expect(tabAfter.providedMemoryIds['connection-1']).toBe(true)

      // === Turn-2 chunk keys ABSENT from providedChunkKeys ===
      expect(tabAfter.providedChunkKeys['db.t2:table']).toBeUndefined()

      // === Turn-2 memory IDs ABSENT from providedMemoryIds ===
      expect(tabAfter.providedMemoryIds['connection-2']).toBeUndefined()

      // Verify via the messages sent to sendAiChat on call 3 (the retry)
      const retryParams = mockSendAiChat.mock.calls[2][0]
      const retryMessages = retryParams.messages

      // Messages before the retry's user message should not contain turn-2 context
      const lastUserIdx = retryMessages.map((message) => message.role).lastIndexOf('user')
      const historyBeforeRetryUser = retryMessages.slice(0, lastUserIdx)

      // === Turn-2 schema-context message ABSENT ===
      const turn2SchemaInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('CREATE TABLE t2')
      )
      expect(turn2SchemaInHistory).toEqual([])

      // === Turn-2 memory-context message ABSENT ===
      const turn2MemoryInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('Memory turn 2')
      )
      expect(turn2MemoryInHistory).toEqual([])

      // === Turn-1 context still present in history ===
      const turn1SchemaInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('CREATE TABLE t1')
      )
      expect(turn1SchemaInHistory).toEqual([
        expect.objectContaining({ content: expect.stringContaining('CREATE TABLE t1') }),
      ])

      const turn1MemoryInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('Memory turn 1')
      )
      expect(turn1MemoryInHistory).toEqual([
        expect.objectContaining({ content: expect.stringContaining('Memory turn 1') }),
      ])

      // === cumulativeSchemaTokens dropped from turn-2 level ===
      // After rollback (before retry re-adds), tokens should equal turn-1 level.
      // === cumulativeSchemaTokens dropped after rollback ===
      // With empty semantic search results for the retry, no new schema tokens are added,
      // so cumulativeSchemaTokens should be back to turn-1 level (less than after turn 2).
      expect(tabAfter.cumulativeSchemaTokens).toBeLessThan(tokenAfterTurn2)
    })
  })

  describe('memory-context append-only with ID-based dedup', () => {
    it('deduplicates memories by ID across turns and only appends novel ones', async () => {
      const memories = DEDUP_MEMORIES

      mockSearchMemories.mockResolvedValueOnce(memories)
      useAiStore.getState().sendMessage('tab-md', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 1',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1'])

      useAiStore.getState().onStreamChunk('tab-md', requireActiveStreamId('tab-md'), {
        content: 'A1',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-md', requireActiveStreamId('tab-md'), {
        transport: 'chat_completions',
      })

      const mc1 = requireTab('tab-md').messages.filter(
        (message) => message.kind === 'memory-context'
      )
      expect(mc1).toEqual([expect.objectContaining({ memoryIds: DEDUP_MEMORY_IDS })])

      // Turn 2: same IDs — no new memory-context
      mockSearchMemories.mockResolvedValueOnce(memories)
      useAiStore.getState().sendMessage('tab-md', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 2',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1', 'Turn 2'])

      expect(
        requireTab('tab-md').messages.filter((message) => message.kind === 'memory-context')
      ).toEqual(mc1)

      useAiStore.getState().onStreamChunk('tab-md', requireActiveStreamId('tab-md'), {
        content: 'A2',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-md', requireActiveStreamId('tab-md'), {
        transport: 'chat_completions',
      })

      // Turn 3: novel ID 4
      mockSearchMemories.mockResolvedValueOnce([...memories, NOVEL_DEDUP_MEMORY])
      useAiStore.getState().sendMessage('tab-md', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 3',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1', 'Turn 2', 'Turn 3'])

      const mc3 = requireTab('tab-md').messages.filter(
        (message) => message.kind === 'memory-context'
      )
      expect(mc3).toEqual([
        expect.objectContaining({ memoryIds: DEDUP_MEMORY_IDS }),
        expect.objectContaining({ memoryIds: NOVEL_DEDUP_MEMORY_IDS }),
      ])
    })
  })

  describe('multi-level memory scope ordering and dedup', () => {
    it('orders injected memories Global → Group → Connection', async () => {
      // Backend returns in distance order (connection first) — store must reorder.
      mockSearchMemories.mockResolvedValueOnce(MULTI_SCOPE_MEMORIES)

      useAiStore.getState().sendMessage('tab-order', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })
      await waitForChatPrompts(['Show users'])

      const memMsg = requireDefined(
        requireTab('tab-order').messages.find((message) => message.kind === 'memory-context'),
        'memMsg'
      )
      const globalIdx = memMsg.content.indexOf('Global note')
      const groupIdx = memMsg.content.indexOf('Group note')
      const connIdx = memMsg.content.indexOf('Connection note')
      expect(globalIdx).toBeGreaterThanOrEqual(0)
      expect(globalIdx).toBeLessThan(groupIdx)
      expect(groupIdx).toBeLessThan(connIdx)
      expect(memMsg.memoryIds).toEqual(['global-2', 'group-3', 'connection-1'])
    })

    it('dedups by composite scope+id so same id at different scopes are both included', async () => {
      mockSearchMemories.mockResolvedValueOnce(COMPOSITE_DEDUP_MEMORIES)

      useAiStore.getState().sendMessage('tab-dedup', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show users',
        settings: {},
      })
      await waitForChatPrompts(['Show users'])

      const memMsg = requireDefined(
        requireTab('tab-dedup').messages.find((message) => message.kind === 'memory-context'),
        'memMsg'
      )
      expect(memMsg.content).toContain('Global one')
      expect(memMsg.content).toContain('Connection one')
      expect(memMsg.memoryIds).toEqual(['global-1', 'connection-1'])
      const tab = requireTab('tab-dedup')
      expect(tab.providedMemoryIds['global-1']).toBe(true)
      expect(tab.providedMemoryIds['connection-1']).toBe(true)
    })
  })

  describe('chat-completions prompt prefix stability', () => {
    /**
     * Helper: complete the current stream for a tab using chat_completions transport.
     */
    function completeCurrentStream(
      tabId: string,
      content = 'Answer',
      transport: 'chat_completions' | 'responses' = 'chat_completions'
    ): void {
      const streamId = requireActiveStreamId(tabId)
      useAiStore.getState().onStreamChunk(tabId, streamId, { content: content, kind: 'content' })
      useAiStore.getState().onStreamDone(tabId, streamId, { transport })
    }

    it('preserves first request as exact prefix when second turn has unchanged retrieval', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      // ── Turn 1 ──
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages
      expect(systemMessagesOf(firstMessages)).toEqual([firstMessages[0]])

      completeCurrentStream(TEST_TAB_ID, 'First answer')

      // ── Turn 2: same chunk key returned by semantic search ──
      // Default mock already returns testdb.users:table (same as turn 1)
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Follow up'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages
      expect(systemMessagesOf(secondMessages)).toEqual([firstMessages[0]])

      // The first request's messages must be an exact prefix of the second request
      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      // No new schema-context message should be added (dedup — same chunk key)
      const schemaContextMessages = requireTab(TEST_TAB_ID).messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages).toEqual([
        expect.objectContaining({ content: DEFAULT_SEMANTIC_CHUNKS[0].ddlText }),
      ])

      // After the prefix: assistant message, then new user message
      expect(secondMessages[firstMessages.length]).toEqual({
        role: 'assistant',
        content: 'First answer',
      })
      expect(secondMessages[secondMessages.length - 1]).toEqual({
        role: 'user',
        content: 'Follow up',
      })
    })

    it('preserves first request as exact prefix when second turn retrieves a new schema chunk', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      // ── Turn 1 ──
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages

      completeCurrentStream(TEST_TAB_ID, 'First answer')

      // ── Turn 2: different chunk key ──
      mockSemanticSearch.mockResolvedValueOnce([ORDERS_SEMANTIC_CHUNK])

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Show me orders',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Show me orders'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages
      expect(systemMessagesOf(firstMessages)).toEqual([firstMessages[0]])
      expect(systemMessagesOf(secondMessages)).toEqual([firstMessages[0]])

      // First request messages must be an exact prefix of the second request
      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      // After the prefix: assistant message at index firstMessages.length
      expect(secondMessages[firstMessages.length]).toEqual({
        role: 'assistant',
        content: 'First answer',
      })

      // New orders schema-context message appears after the assistant and before the second user message
      const afterPrefix = secondMessages.slice(firstMessages.length)
      const ordersContextIdx = afterPrefix.findIndex(
        (message) =>
          message.role === 'user' && message.content.includes('CREATE TABLE `testdb`.`orders`')
      )
      expect(ordersContextIdx).toBeGreaterThan(0) // after assistant

      // The final message is the second user message
      expect(secondMessages[secondMessages.length - 1]).toEqual({
        role: 'user',
        content: 'Show me orders',
      })

      // The old users schema-context content is still present and unchanged
      expect(
        secondMessages.some((message) => message.content.includes('CREATE TABLE `testdb`.`users`'))
      ).toBe(true)
    })

    it('preserves first request as exact prefix when second turn appends novel memory context', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      // ── Turn 1: no memories ──
      mockSearchMemories.mockResolvedValueOnce([])
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages

      completeCurrentStream(TEST_TAB_ID, 'First answer')

      // ── Turn 2: novel memory returned ──
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 99,
          connectionId: TEST_CONNECTION_ID,
          content: 'The users table stores customer data',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Follow up'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages
      expect(systemMessagesOf(firstMessages)).toEqual([firstMessages[0]])
      expect(systemMessagesOf(secondMessages)).toEqual([firstMessages[0]])

      // First request messages must be an exact prefix of the second request
      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      // Memory-context message appears after the assistant ('First answer') and before the second user message
      const afterPrefix = secondMessages.slice(firstMessages.length)
      const assistantIdx = afterPrefix.findIndex(
        (message) => message.role === 'assistant' && message.content === 'First answer'
      )
      const memoryIdx = afterPrefix.findIndex(
        (message) => message.role === 'user' && message.content.includes('User Notes')
      )
      const userIdx = afterPrefix.findIndex(
        (message) => message.role === 'user' && message.content === 'Follow up'
      )

      expect(assistantIdx).toBeGreaterThanOrEqual(0)
      expect(memoryIdx).toBeGreaterThan(assistantIdx)
      expect(userIdx).toBeGreaterThan(memoryIdx)
    })

    it('keeps only the base prompt as system-role when schema, memory, and attached context coexist across turns', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 7,
          connectionId: TEST_CONNECTION_ID,
          content: 'Prefer active users only',
          createdAt: 1000,
          source: 'manual',
        },
      ])
      useAiStore.getState().setAttachedContext('tab-vllm', {
        sql: 'SELECT id, name FROM users WHERE active = 1',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 38 },
      })

      useAiStore.getState().sendMessage('tab-vllm', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Explain this query',
        settings: {},
      })

      await waitForChatPrompts(['Explain this query'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages

      expect(systemMessagesOf(firstMessages)).toEqual([firstMessages[0]])
      expect(firstMessages[0].role).toBe('system')
      expect(firstMessages[0].content).toContain(
        'additional context messages containing relevant schema, SQL, or user-note context'
      )

      const schemaContext = requireDefined(
        firstMessages.find((message) => message.content.includes('CREATE TABLE `testdb`.`users`')),
        'schemaContext'
      )
      const memoryContext = requireDefined(
        firstMessages.find((message) => message.content.includes('## User Notes (from memory)')),
        'memoryContext'
      )
      const attachedContext = requireDefined(
        firstMessages.find((message) =>
          message.content.includes('The following SQL statement is the context')
        ),
        'attachedContext'
      )

      expect(schemaContext.role).toBe('user')
      expect(memoryContext.role).toBe('user')
      expect(attachedContext.role).toBe('user')
      expect(firstMessages[firstMessages.length - 1]).toEqual({
        role: 'user',
        content: 'Explain this query',
      })

      completeCurrentStream('tab-vllm', 'Here is what the query does')

      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 7,
          connectionId: TEST_CONNECTION_ID,
          content: 'Prefer active users only',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-vllm', {
        connectionId: TEST_CONNECTION_ID,
        message: 'How should I optimize it?',
        settings: {},
      })

      await waitForChatPrompts(['Explain this query', 'How should I optimize it?'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages

      expect(systemMessagesOf(secondMessages)).toEqual([firstMessages[0]])
      expect(secondMessages[0]).toEqual(firstMessages[0])

      const secondSchemaContext = requireDefined(
        secondMessages.find((message) => message.content.includes('CREATE TABLE `testdb`.`users`')),
        'secondSchemaContext'
      )
      const secondMemoryContext = requireDefined(
        secondMessages.find((message) => message.content.includes('## User Notes (from memory)')),
        'secondMemoryContext'
      )
      const secondAttachedContext = requireDefined(
        secondMessages.find((message) =>
          message.content.includes('The following SQL statement is the context')
        ),
        'secondAttachedContext'
      )

      expect(secondSchemaContext.role).toBe('user')
      expect(secondMemoryContext.role).toBe('user')
      expect(secondAttachedContext.role).toBe('user')
      expect(secondMessages[secondMessages.length - 1]).toEqual({
        role: 'user',
        content: 'How should I optimize it?',
      })
    })
  })

  describe('system prompt immutability across turns', () => {
    it('system prompt is byte-for-byte identical and never duplicated across 3 turns', async () => {
      useAiStore.getState().sendMessage('tab-spi', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 1',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1'])

      const sysContent = requireTab('tab-spi').messages.filter(
        (message) => message.role === 'system' && !message.kind
      )
      expect(sysContent).toEqual([expect.objectContaining({ role: 'system' })])

      useAiStore.getState().onStreamChunk('tab-spi', requireActiveStreamId('tab-spi'), {
        content: 'A',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-spi', requireActiveStreamId('tab-spi'), {
        transport: 'chat_completions',
      })

      useAiStore.getState().sendMessage('tab-spi', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 2',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1', 'Turn 2'])

      const sys2 = requireTab('tab-spi').messages.filter(
        (message) => message.role === 'system' && !message.kind
      )
      expect(sys2).toEqual(sysContent)

      useAiStore.getState().onStreamChunk('tab-spi', requireActiveStreamId('tab-spi'), {
        content: 'B',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-spi', requireActiveStreamId('tab-spi'), {
        transport: 'chat_completions',
      })

      useAiStore.getState().sendMessage('tab-spi', {
        connectionId: TEST_CONNECTION_ID,
        message: 'Turn 3',
        settings: {},
      })
      await waitForChatPrompts(['Turn 1', 'Turn 2', 'Turn 3'])

      const sys3 = requireTab('tab-spi').messages.filter(
        (message) => message.role === 'system' && !message.kind
      )
      expect(sys3).toEqual(sysContent)
    })
  })
})
