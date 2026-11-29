import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import type { TabAiState } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import type { TabStatus } from '../../../stores/query-store'
import { useAiFeedbackStore } from '../../../stores/ai-feedback-store'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'

const defaultSettings: Record<string, string> = {
  'ai.endpoint': 'http://localhost:11434/v1',
  'ai.model': 'llama3',
  'ai.temperature': '0.3',
  'ai.maxTokens': '2048',
  'ai.enableReasoning': 'true',
  'ai.preferResponsesApi': 'false',
  'ai.embeddingModel': '',
  'ai.retrieval.hydeEnabled': 'true',
  'ai.retrieval.expansionMaxQueries': '8',
}

const DEFAULT_QUERY_EXPANSION = {
  text: '{"queries":["search query 1","search query 2","search query 3"],"hypotheticalSql":"SELECT * FROM users","entities":["users","orders"],"joins":["users → orders"],"metrics":["count"]}',
}

const DEFAULT_SEMANTIC_CHUNKS = [
  {
    chunkId: 1,
    chunkKey: 'testdb.users:table',
    dbName: 'testdb',
    tableName: 'users',
    chunkType: 'table',
    ddlText: 'CREATE TABLE `testdb`.`users` (`id` INT, `name` VARCHAR(255));',
    refDbName: null,
    refTableName: null,
    score: 0.9,
  },
]

function defaultIndexStatus() {
  return {
    status: 'ready',
    tablesDone: 0,
    tablesTotal: 0,
    lastBuildTimestamp: Date.now(),
  }
}

let mockSettings: Record<string, string> = { ...defaultSettings }
let mockPendingChanges: Record<string, string> = {}

const mockSendAiChat = vi.fn().mockResolvedValue(undefined)
const mockCancelAiStream = vi.fn().mockResolvedValue(undefined)
const mockAiQueryExpand = vi.fn().mockResolvedValue(DEFAULT_QUERY_EXPANSION)
const mockSemanticSearch = vi.fn().mockResolvedValue(DEFAULT_SEMANTIC_CHUNKS)
const mockSearchMemories = vi.fn().mockResolvedValue([])

let mockIndexStatus = defaultIndexStatus()

const SCHEMA_SESSION_ID = TEST_CONNECTION_ID

function setSchemaIndexStatus(sessionId: string, status: typeof mockIndexStatus): void {
  mockIndexStatus = status
  useSchemaIndexStore.setState({
    connections: {
      [sessionId]: {
        status: status.status as 'ready' | 'building' | 'stale' | 'not_configured' | 'error',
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

function getTab(tabId: string): TabAiState | undefined {
  return useAiStore.getState().tabs[tabId]
}

beforeEach(() => {
  mockSettings = { ...defaultSettings }
  mockPendingChanges = {}
  resetStores()
  vi.clearAllMocks()
  mockSendAiChat.mockResolvedValue(undefined)
  mockCancelAiStream.mockResolvedValue(undefined)
  mockAiQueryExpand.mockResolvedValue(DEFAULT_QUERY_EXPANSION)
  mockSemanticSearch.mockResolvedValue(DEFAULT_SEMANTIC_CHUNKS)
  mockIndexStatus = defaultIndexStatus()
  mockSearchMemories.mockResolvedValue([])
  ipc.override('ai_chat', (args) => mockSendAiChat(args?.request))
  ipc.override('ai_cancel', (args) => mockCancelAiStream(args?.streamId))
  ipc.override('ai_query_expand', (args) => mockAiQueryExpand(args?.req))
  ipc.overridePayload<{ sessionId: string; queries: unknown; hints: unknown }>(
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useAiStore', () => {
  describe('sendMessage', () => {
    it('adds the user message, starts generating and clears a previous error', () => {
      useAiStore.getState().setError('tab-1', 'some error')

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello AI', settings: {} })

      const tab = getTab('tab-1')!
      expect(tab.messages).toHaveLength(1)
      expect(tab.messages[0].role).toBe('user')
      expect(tab.messages[0].content).toBe('Hello AI')
      expect(tab.messages[0].id).toBeTruthy()
      expect(tab.messages[0].timestamp).toBeGreaterThan(0)
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBeTruthy()
      expect(tab.error).toBeNull()
    })

    it('replaces a trailing failed user message instead of duplicating it on resend', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello AI', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!

      useAiStore.getState().onStreamError('tab-1', streamId, 'Request failed')
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello AI', settings: {} })

      const userMessages = getTab('tab-1')!.messages.filter((message) => message.role === 'user')
      expect(userMessages).toHaveLength(1)
      expect(userMessages[0].content).toBe('Hello AI')
    })

    it('calls listenToAiStream and sendAiChat', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(getTab('tab-1')!._unlisten).toEqual(expect.any(Function))
      })

      expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.endpoint).toBe('http://localhost:11434/v1')
      expect(params.model).toBe('llama3')
      expect(params.temperature).toBe(0.3)
      expect(params.maxTokens).toBe(2048)
      expect(params.preferResponsesApi).toBe(false)
      expect(params.streamId).toBeTruthy()
      expect(params.messages).toEqual(
        expect.arrayContaining([expect.objectContaining({ role: 'user', content: 'Hello' })])
      )
    })

    it('passes override settings when provided', async () => {
      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Hello',
        settings: {
          model: 'gpt-4',
          temperature: 0.7,
          maxTokens: 4096,
        },
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.model).toBe('gpt-4')
      expect(params.temperature).toBe(0.7)
      expect(params.maxTokens).toBe(4096)
    })

    it('uses pending reasoning setting when building AI requests', async () => {
      mockSettings['ai.enableReasoning'] = 'true'
      mockPendingChanges['ai.enableReasoning'] = 'false'

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.enableReasoning).toBe(false)
    })

    it('uses pending responses transport setting when building AI requests', async () => {
      mockSettings['ai.preferResponsesApi'] = 'false'
      mockPendingChanges['ai.preferResponsesApi'] = 'true'

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.preferResponsesApi).toBe(true)
    })

    it('uses pending endpoint and model settings when building AI requests', async () => {
      mockPendingChanges['ai.endpoint'] = 'http://pending.example/v1'
      mockPendingChanges['ai.model'] = 'gemma-pending'

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const params = mockSendAiChat.mock.calls[0][0]
      expect(params.endpoint).toBe('http://pending.example/v1')
      expect(params.model).toBe('gemma-pending')
    })

    it('calls aiQueryExpand for query expansion before semantic search', async () => {
      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Show me all users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.userMessage).toContain('Show me all users')
      expect(expandCall.systemPrompt).toContain('SQL schema search assistant')
      expect(expandCall.systemPrompt).toContain('prefer database-qualified names')
    })

    it('calls semanticSearch with expanded queries including HyDE and entities', async () => {
      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Show me all users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      const searchCall = mockSemanticSearch.mock.calls[0]
      expect(searchCall[0]).toBe('conn-1') // sessionId
      // Should include: original message, 3 queries, hypotheticalSql, entities, joins, metrics
      const queries = searchCall[1] as string[]
      expect(queries[0]).toBe('Show me all users')
      expect(queries).toContain('search query 1')
      expect(queries).toContain('search query 2')
      expect(queries).toContain('search query 3')
      expect(queries).toContain('SELECT * FROM users') // HyDE
      expect(
        queries.some((query: string) => query.includes('users') && query.includes('orders'))
      ).toBe(true) // entities
      expect(queries.length).toBeLessThanOrEqual(8) // max queries default
    })

    it('passes retrieval hints including editor tables when attached context is set', async () => {
      // Set attached SQL context with table references
      useAiStore.getState().setAttachedContext('tab-1', {
        sql: 'SELECT * FROM `ecommerce_db`.`orders`',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 40 },
      })

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Explain this query',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      const searchCall = mockSemanticSearch.mock.calls[0]
      // Third argument should be the hints object
      const hints = searchCall[2]
      expect(hints).toBeDefined()
      expect(hints.editorTables).toBeDefined()
      expect(Array.isArray(hints.editorTables)).toBe(true)
      // Should contain orders table extracted from the attached SQL
      expect(
        hints.editorTables.some((table: { tableName: string }) => table.tableName === 'orders')
      ).toBe(true)
      expect(hints.recentTables).toBeDefined()
      expect(hints.acceptedTables).toBeDefined()
    })

    it('assembles recentTables hints from query store tab content', async () => {
      // Set up a query tab with SQL content
      useQueryStore.getState().setTabStatus('tab-1', 'idle')
      useQueryStore.setState((state) => ({
        tabs: {
          ...state.tabs,
          'tab-1': {
            ...state.tabs['tab-1'],
            content: 'SELECT * FROM `mydb`.`customers` WHERE active = 1',
          },
        },
      }))

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Query about customers',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      const hints = mockSemanticSearch.mock.calls[0][2]
      expect(hints).toBeDefined()
      expect(
        hints.recentTables.some((table: { tableName: string }) => table.tableName === 'customers')
      ).toBe(true)
    })

    it('dedupes and trims expanded queries while preserving the original message', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({
        text: '{"queries":["  Show me all users  ","search query 1","search query 1","   "],"hypotheticalSql":"","entities":[],"joins":[],"metrics":[]}',
      })

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Show me all users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      const searchCall = mockSemanticSearch.mock.calls[0]
      expect(searchCall[1]).toEqual(['Show me all users', 'search query 1'])
    })

    it('injects system message with retrieved DDL from semantic search', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        const tab = getTab('tab-1')!
        expect(tab.messages.length).toBe(3) // base system + schema context + user
      })

      const tab = getTab('tab-1')!
      expect(tab.messages[0].role).toBe('system')
      const baseSystemMessage = tab.messages.find(
        (message) => message.role === 'system' && !message.kind
      )
      const schemaContextMessage = tab.messages.find((message) => message.kind === 'schema-context')

      expect(baseSystemMessage).toBeDefined()
      expect(baseSystemMessage!.content).toContain(
        'You are an expert SQL assistant integrated into a database client'
      )
      expect(baseSystemMessage!.content).toContain(
        'additional context messages containing relevant schema, SQL, or user-note context'
      )
      expect(baseSystemMessage!.content).toContain('database-qualified name')
      expect(schemaContextMessage).toBeDefined()
      expect(schemaContextMessage!.role).toBe('user')
      expect(schemaContextMessage!.content).toContain('CREATE TABLE `testdb`.`users`')
      expect(schemaContextMessage!.content).toContain('CREATE TABLE `testdb`.`users`')
      const userMessages = tab.messages.filter((message) => message.role === 'user')
      expect(userMessages).toHaveLength(2)
      expect(userMessages[0].content).toContain('CREATE TABLE `testdb`.`users`')
      expect(userMessages[1].content).toBe('First message')
    })

    it('includes dbName in semantic search debug logging payload', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      expect(
        ipc.payloads('log_frontend').some((call) => {
          const payload = call as Record<string, unknown>
          return (
            payload.level === 'debug' && String(payload.message ?? '').includes('"dbName":"testdb"')
          )
        })
      ).toBe(true)
    })

    it('updates providedChunkKeys on the tab after retrieval', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        const tab = getTab('tab-1')!
        expect(Object.keys(tab.providedChunkKeys).length).toBeGreaterThan(0)
      })

      const tab = getTab('tab-1')!
      expect(tab.providedChunkKeys['testdb.users:table']).toBe(true)
      expect(tab.cumulativeSchemaTokens).toBeGreaterThan(0)
    })

    it('deduplicates schema context on second turn with same chunk keys', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      expect(mockSemanticSearch).toHaveBeenCalledTimes(1)

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      // Second turn with same results — should still search but no new schema-context
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      // Semantic search runs every turn
      expect(mockSemanticSearch).toHaveBeenCalledTimes(2)
      // Only 1 schema-context message (from first turn) — second turn's results are all dupes
      const schemaContextMessages = getTab('tab-1')!.messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages).toHaveLength(1)
    })

    it('appends a new schema-context message when second turn retrieves different tables', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 2,
          chunkKey: 'testdb.orders:table',
          dbName: 'testdb',
          tableName: 'orders',
          chunkType: 'table',
          ddlText: 'CREATE TABLE `testdb`.`orders` (`id` INT, `user_id` INT);',
          refDbName: null,
          refTableName: null,
          score: 0.91,
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Show me orders', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSemanticSearch).toHaveBeenCalledTimes(2)
      // Should have 2 schema-context messages — one from each turn
      const schemaContextMessages = getTab('tab-1')!.messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages).toHaveLength(2)
      expect(schemaContextMessages[1].content).toContain('CREATE TABLE `testdb`.`orders`')
    })

    it('appends schema-context when retrieval hints change for the same prompt', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      expect(mockSemanticSearch).toHaveBeenCalledTimes(1)

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      useAiFeedbackStore
        .getState()
        .recordAccepted('conn-1', [{ dbName: 'testdb', tableName: 'orders' }])

      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 2,
          chunkKey: 'testdb.orders:table',
          dbName: 'testdb',
          tableName: 'orders',
          chunkType: 'table',
          ddlText: 'CREATE TABLE `testdb`.`orders` (`id` INT, `user_id` INT);',
          refDbName: null,
          refTableName: null,
          score: 0.99,
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSemanticSearch).toHaveBeenCalledTimes(2)
      const schemaContextMessages = getTab('tab-1')!.messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages).toHaveLength(2)
      expect(schemaContextMessages[1].content).toContain('CREATE TABLE `testdb`.`orders`')
    })

    it('always runs semantic search on each turn even across tabs', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'First message', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      expect(mockSemanticSearch).toHaveBeenCalledTimes(1)

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      useAiStore.getState().sendMessage('tab-2', {
        connectionId: 'conn-1',
        message: 'Different request',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSemanticSearch).toHaveBeenCalledTimes(2)
    })

    it('passes previousResponseId on follow-up messages after a responses-api completion', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstStreamId = getTab('tab-1')!.activeStreamId!
      useAiStore
        .getState()
        .onStreamChunk('tab-1', firstStreamId, { content: 'Hello back', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-1', firstStreamId, {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      expect(getTab('tab-1')!.previousResponseId).toBe('resp_abc')

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Follow up', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBe('resp_abc')
    })

    it('reuses previousResponseId when new schema context is appended (cumulative model)', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 2,
          chunkKey: 'testdb.orders:table',
          dbName: 'testdb',
          tableName: 'orders',
          chunkType: 'table',
          ddlText: 'CREATE TABLE `testdb`.`orders` (`id` INT, `user_id` INT);',
          refDbName: null,
          refTableName: null,
          score: 0.95,
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Show me orders', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSemanticSearch).toHaveBeenCalledTimes(2)
      // With cumulative schema context, response chain IS reused (only append, no mutation)
      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBe('resp_abc')
    })

    it('does not reuse previousResponseId when the model changes', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Follow up',
        settings: { model: 'different-model' },
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('does not reuse previousResponseId when the endpoint changes', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        responseId: 'resp_abc',
        transport: 'responses',
      })

      mockSettings['ai.endpoint'] = 'http://localhost:8080/v1'

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Follow up', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('clears previousResponseId when a new conversation is started', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Hello back',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        responseId: 'resp_conversation',
        transport: 'responses',
      })

      useAiStore.getState().clearConversation('tab-1')
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Fresh start', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('sends system prompt without schema when semantic search returns empty', async () => {
      mockSemanticSearch.mockResolvedValueOnce([])

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        const tab = getTab('tab-1')!
        expect(tab.messages.length).toBe(2)
      })

      const tab = getTab('tab-1')!
      expect(tab.messages[0].role).toBe('system')
      const baseSystemMessage = tab.messages.find(
        (message) => message.role === 'system' && !message.kind
      )
      expect(baseSystemMessage).toBeDefined()
      expect(baseSystemMessage!.content).toContain(
        'You are an expert SQL assistant integrated into a database client'
      )
      // No schema DDL section
      expect(baseSystemMessage!.content).not.toContain('Database schema:')
      expect(tab.messages[1].role).toBe('user')
    })

    it('preserves old schema context and reuses response chain when follow-up retrieval returns empty', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstStreamId = getTab('tab-1')!.activeStreamId!
      useAiStore
        .getState()
        .onStreamChunk('tab-1', firstStreamId, { content: 'Hello back', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-1', firstStreamId, {
        responseId: 'resp_schema_clear',
        transport: 'responses',
      })

      mockSemanticSearch.mockResolvedValueOnce([])

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Unrelated follow up',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages as Array<{
        role: string
        content: string
      }>

      // Old schema context from turn 1 is preserved (cumulative)
      expect(
        secondMessages.some((message) => message.content.includes('CREATE TABLE `testdb`.`users`'))
      ).toBe(true)
      // Response chain is reused since messages are only appended
      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBe('resp_schema_clear')
    })

    it('sets error state when sendAiChat fails', async () => {
      mockSendAiChat.mockRejectedValueOnce(new Error('Network error'))

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        const tab = getTab('tab-1')!
        expect(tab.error).toBe('Network error')
      })

      const tab = getTab('tab-1')!
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
    })

    it('calls unlisten and clears it when sendAiChat fails', async () => {
      mockSendAiChat.mockRejectedValueOnce(new Error('Network error'))

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      // Wait for the error state to be set (async path completes)
      await vi.waitFor(() => {
        const tab = getTab('tab-1')!
        expect(tab.error).toBe('Network error')
      })

      // _unlisten should be cleared
      expect(getTab('tab-1')!._unlisten).toBeNull()
    })

    it('stream listeners call store onStreamChunk/onDone/onError', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!

      await vi.waitFor(() => {
        expect(getTab('tab-1')!._unlisten).toEqual(expect.any(Function))
      })

      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Hello ', kind: 'content' })
      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'world!', kind: 'content' })

      const tabBeforeDone = getTab('tab-1')!
      const assistantMessage = tabBeforeDone.messages.find(
        (message) => message.role === 'assistant'
      )
      expect(assistantMessage).toBeDefined()
      expect(assistantMessage!.content).toBe('Hello world!')
      expect(tabBeforeDone.isGenerating).toBe(true)

      await ipc.emit('ai-stream-done', { streamId: streamId, transport: 'chat_completions' })
      const tabAfterDone = getTab('tab-1')!
      expect(tabAfterDone.isGenerating).toBe(false)
    })

    it('stream listeners continue to accumulate tokens when no UI is subscribed (store ownership)', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!

      await vi.waitFor(() => {
        expect(getTab('tab-1')!._unlisten).toEqual(expect.any(Function))
      })

      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Token1 ', kind: 'content' })
      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Token2 ', kind: 'content' })
      await ipc.emit('ai-stream-chunk', { streamId: streamId, content: 'Token3', kind: 'content' })

      // Read state directly (no React subscriber needed)
      const tab = getTab('tab-1')!
      const assistantMsg = tab.messages.find((message) => message.role === 'assistant')
      expect(assistantMsg).toBeDefined()
      expect(assistantMsg!.content).toBe('Token1 Token2 Token3')
    })

    it('includes attached context SQL in the IPC messages', async () => {
      const context = {
        sql: 'SELECT * FROM users WHERE id = 1',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 34 },
      }
      useAiStore.getState().setAttachedContext('tab-1', context)

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Explain this query',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const params = mockSendAiChat.mock.calls[0][0]
      const systemMessages = params.messages.filter(
        (message: { role: string; content: string }) => message.role === 'system'
      )
      expect(systemMessages).toHaveLength(1)

      // Should have: base system, schema context, attached context, user messages
      const contextMsg = params.messages.find(
        (message: { role: string; content: string }) =>
          message.role === 'user' && message.content.includes('SELECT * FROM users WHERE id = 1')
      )
      expect(contextMsg).toBeDefined()
      expect(contextMsg.content).toContain('The following SQL statement is the context')
      expect(contextMsg.content).toContain('```sql')
    })

    it('preserves attached context after sending a message (not cleared prematurely)', () => {
      const context = {
        sql: 'SELECT 1',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 8 },
      }
      useAiStore.getState().setAttachedContext('tab-1', context)
      expect(getTab('tab-1')!.attachedContext).not.toBeNull()

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Explain', settings: {} })
      // attachedContext must remain set so the "Review Diff" button stays
      // visible when the streaming response arrives.
      expect(getTab('tab-1')!.attachedContext).toEqual(context)
    })

    it('clearing attached context removes hidden attached-context prompt messages and resets reuse', async () => {
      const context = {
        sql: 'SELECT * FROM users',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 },
      }
      useAiStore.getState().setAttachedContext('tab-1', context)

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Explain this query',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstStreamId = getTab('tab-1')!.activeStreamId!
      useAiStore
        .getState()
        .onStreamChunk('tab-1', firstStreamId, { content: 'Sure', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-1', firstStreamId, {
        responseId: 'resp_attached_clear',
        transport: 'responses',
      })

      useAiStore.getState().clearAttachedContext('tab-1')
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Follow up', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages as Array<{
        role: string
        content: string
      }>

      expect(
        secondMessages.some((message) =>
          message.content.includes('The following SQL statement is the context')
        )
      ).toBe(false)
      expect(mockSendAiChat.mock.calls[1][0].previousResponseId).toBeNull()
    })

    it('does not inject context message when no context is attached', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'General question', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const params = mockSendAiChat.mock.calls[0][0]
      const contextMsg = params.messages.find(
        (message: { role: string; content: string }) =>
          message.role === 'user' &&
          message.content.includes('The following SQL statement is the context')
      )
      expect(contextMsg).toBeUndefined()
    })

    it('aborts stream setup if cancelled during schema retrieval', async () => {
      // Make semantic search take a bit of time
      mockSemanticSearch.mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(() => resolve([]), 50))
      )

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      // Cancel immediately while schema is being retrieved
      useAiStore.getState().cancelStream('tab-1')

      // Wait for the async path to try to complete
      await new Promise((resolve) => setTimeout(resolve, 100))

      // sendAiChat should NOT have been called because the stream was cancelled
      expect(mockSendAiChat).not.toHaveBeenCalled()
    })

    it('waits for schema index when status is building then proceeds', async () => {
      // Start with building status, then switch to ready after a short delay
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'building',
        tablesDone: 0,
        tablesTotal: 5,
        lastBuildTimestamp: 0,
      })

      // Switch to ready after ~600ms (the poll interval is 500ms)
      setTimeout(() => {
        setSchemaIndexStatus(SCHEMA_SESSION_ID, {
          status: 'ready',
          tablesDone: 5,
          tablesTotal: 5,
          lastBuildTimestamp: Date.now(),
        })
      }, 600)

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      // The tab should initially be waiting for index
      await vi.waitFor(() => {
        expect(getTab('tab-1')!.isWaitingForIndex).toBe(true)
      })

      // Eventually it should proceed and call sendAiChat
      await vi.waitFor(
        () => {
          expect(mockSendAiChat).toHaveBeenCalled()
        },
        { timeout: 5000 }
      )

      // isWaitingForIndex should be cleared
      expect(getTab('tab-1')!.isWaitingForIndex).toBe(false)
    })

    it('handles schema retrieval error gracefully', async () => {
      // Make semantic search throw an error
      mockSemanticSearch.mockRejectedValueOnce(new Error('Search engine unavailable'))

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      // Should still proceed with sendAiChat (with empty schema context)
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalled()
      })

      // The system message should not contain any schema DDL
      const tab = getTab('tab-1')!
      const systemMsg = tab.messages.find((message) => message.role === 'system')
      expect(systemMsg).toBeDefined()
      // Since retrieval failed, schema DDL should be empty
      expect(systemMsg!.content).not.toContain('Database schema:')
      expect(tab.messages.find((message) => message.kind === 'schema-context')).toBeUndefined()
    })
  })

  describe('cancelStream', () => {
    it('stops generating, cancels the active stream over IPC and runs the unlisten function', async () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().setUnlisten('tab-1', unlisten)

      useAiStore.getState().cancelStream('tab-1')

      const tab = getTab('tab-1')!
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledTimes(1)
      expect(tab._unlisten).toBeNull()
      await vi.waitFor(() => {
        expect(mockCancelAiStream).toHaveBeenCalledWith(streamId)
      })
    })

    it('clears previousResponseId when cancelling an in-flight stream', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Response',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        responseId: 'resp_keep',
        transport: 'responses',
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Follow up', settings: {} })
      useAiStore.getState().cancelStream('tab-1')

      expect(getTab('tab-1')!.previousResponseId).toBeNull()
    })

    it('does nothing when no active stream exists', async () => {
      useAiStore.getState().openPanel('tab-1')
      useAiStore.getState().cancelStream('tab-1')

      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(mockCancelAiStream).not.toHaveBeenCalled()
    })

    it('handles cancelAiStream IPC failure gracefully', async () => {
      mockCancelAiStream.mockRejectedValueOnce(new Error('Cancel failed'))

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      useAiStore.getState().cancelStream('tab-1')

      // Give the fire-and-forget promise a tick
      await new Promise((resolve) => setTimeout(resolve, 10))

      // Should not throw, just log
      // State should still be updated
      expect(getTab('tab-1')!.isGenerating).toBe(false)
    })
  })

  describe('onStreamChunk', () => {
    it('creates a new assistant message when no assistant message exists', () => {
      // Set up a tab with an active stream so the chunk is not rejected
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().onStreamChunk('tab-1', streamId, { content: 'Hello', kind: 'content' })
      const tab = getTab('tab-1')!
      const assistantMsg = tab.messages.find((message) => message.role === 'assistant')
      expect(assistantMsg).toBeDefined()
      expect(assistantMsg!.content).toBe('Hello')
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
    })

    it('appends to existing assistant message', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().onStreamChunk('tab-1', streamId, { content: 'Hello', kind: 'content' })
      useAiStore.getState().onStreamChunk('tab-1', streamId, { content: ' world', kind: 'content' })
      const tab = getTab('tab-1')!
      const assistantMsgs = tab.messages.filter((message) => message.role === 'assistant')
      expect(assistantMsgs).toHaveLength(1)
      expect(assistantMsgs[0].content).toBe('Hello world')
      expect(assistantMsgs[0].thinkingContent).toBeUndefined()
    })

    it('ignores chunks with a stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      useAiStore.getState().onStreamChunk('tab-1', 'stale-stream-id', {
        content: 'Should be ignored',
        kind: 'content',
      })
      const tab = getTab('tab-1')!
      const assistantMsg = tab.messages.find((message) => message.role === 'assistant')
      expect(assistantMsg).toBeUndefined()
    })

    it('appends thinking chunks to thinkingContent without affecting content', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore
        .getState()
        .onStreamChunk('tab-1', streamId, { content: 'think1', kind: 'thinking' })
      useAiStore
        .getState()
        .onStreamChunk('tab-1', streamId, { content: 'think2', kind: 'thinking' })
      useAiStore
        .getState()
        .onStreamChunk('tab-1', streamId, { content: 'visible', kind: 'content' })
      const tab = getTab('tab-1')!
      const assistantMsg = tab.messages.find((message) => message.role === 'assistant')
      expect(assistantMsg!.thinkingContent).toBe('think1think2')
      expect(assistantMsg!.content).toBe('visible')
    })
  })

  describe('onStreamDone', () => {
    it('stops generating and runs the unlisten function when the stream is done', () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().setUnlisten('tab-1', unlisten)
      useAiStore.getState().onStreamChunk('tab-1', streamId, { content: 'chunk', kind: 'content' })

      useAiStore.getState().onStreamDone('tab-1', streamId, { transport: 'chat_completions' })

      const tab = getTab('tab-1')!
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledTimes(1)
      expect(tab._unlisten).toBeNull()
    })

    it('does not store previousResponseId for a responses completion without assistant output', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!

      useAiStore.getState().onStreamDone('tab-1', streamId, {
        responseId: 'resp_empty',
        transport: 'responses',
      })

      expect(getTab('tab-1')!.previousResponseId).toBeNull()
      expect(getTab('tab-1')!.lastCompletedSystemPrompt).toBe('')
      expect(getTab('tab-1')!.lastCompletedEndpoint).toBe('')
      expect(getTab('tab-1')!.lastCompletedModel).toBe('')
    })

    it('clears previousResponseId after a non-responses completion', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const firstStreamId = getTab('tab-1')!.activeStreamId!

      useAiStore
        .getState()
        .onStreamChunk('tab-1', firstStreamId, { content: 'Answer', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-1', firstStreamId, {
        responseId: 'resp_999',
        transport: 'responses',
      })
      expect(getTab('tab-1')!.previousResponseId).toBe('resp_999')

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Second turn', settings: {} })
      const secondStreamId = getTab('tab-1')!.activeStreamId!

      useAiStore.getState().onStreamDone('tab-1', secondStreamId, {
        transport: 'chat_completions',
      })

      expect(getTab('tab-1')!.previousResponseId).toBeNull()
      expect(getTab('tab-1')!.lastCompletedTransport).toBe('chat_completions')
    })

    it('ignores done event with stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!

      // Call with a stale streamId
      useAiStore.getState().onStreamDone('tab-1', 'stale-stream-id', {
        transport: 'chat_completions',
      })

      // State should not change — still generating
      const tab = getTab('tab-1')!
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
    })
  })

  describe('onStreamError', () => {
    it('stops generating, records the error and runs the unlisten function on stream error', () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().setUnlisten('tab-1', unlisten)
      useAiStore.getState().onStreamChunk('tab-1', streamId, { content: 'chunk', kind: 'content' })

      useAiStore.getState().onStreamError('tab-1', streamId, 'Connection failed')

      const tab = getTab('tab-1')!
      expect(tab.isGenerating).toBe(false)
      expect(tab.error).toBe('Connection failed')
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledTimes(1)
      expect(tab._unlisten).toBeNull()
    })

    it('clears previousResponseId on stream error', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      useAiStore.getState().onStreamChunk('tab-1', getTab('tab-1')!.activeStreamId!, {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        responseId: 'resp_previous',
        transport: 'responses',
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Second turn', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().onStreamError('tab-1', streamId, 'Connection failed')

      expect(getTab('tab-1')!.previousResponseId).toBeNull()
    })

    it('ignores error event with stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hi', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!

      useAiStore.getState().onStreamError('tab-1', 'stale-stream-id', 'Should be ignored')

      const tab = getTab('tab-1')!
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
      expect(tab.error).toBeNull()
    })
  })

  describe('panel actions', () => {
    it('opens, closes and toggles the panel, creating tab state on first access', () => {
      expect(getTab('tab-1')).toBeUndefined()

      useAiStore.getState().openPanel('tab-1')
      expect(getTab('tab-1')!.isPanelOpen).toBe(true)
      expect(getTab('tab-1')!.messages).toHaveLength(0)
      expect(getTab('tab-1')!.isGenerating).toBe(false)

      useAiStore.getState().closePanel('tab-1')
      expect(getTab('tab-1')!.isPanelOpen).toBe(false)

      useAiStore.getState().togglePanel('tab-1')
      expect(getTab('tab-1')!.isPanelOpen).toBe(true)

      useAiStore.getState().togglePanel('tab-1')
      expect(getTab('tab-1')!.isPanelOpen).toBe(false)
    })
  })

  describe('attached context', () => {
    it('stores the attached SQL context and clears it', () => {
      const context = {
        sql: 'SELECT * FROM users',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 },
      }

      useAiStore.getState().setAttachedContext('tab-1', context)
      expect(getTab('tab-1')!.attachedContext).toEqual(context)

      useAiStore.getState().clearAttachedContext('tab-1')
      expect(getTab('tab-1')!.attachedContext).toBeNull()
    })
  })

  describe('clearConversation', () => {
    it('clears messages but preserves panel state', () => {
      useAiStore.getState().openPanel('tab-1')
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      useAiStore.getState().setError('tab-1', 'some error')
      useAiStore.getState().onStreamDone('tab-1', getTab('tab-1')!.activeStreamId!, {
        responseId: 'resp_clear',
        transport: 'responses',
      })

      useAiStore.getState().clearConversation('tab-1')

      const tab = getTab('tab-1')!
      expect(tab.messages).toHaveLength(0)
      expect(tab.error).toBeNull()
      expect(tab.previousResponseId).toBeNull()
      expect(tab.isPanelOpen).toBe(true) // preserved
    })

    it('restores tab status and logs when active stream cancel fails', async () => {
      mockCancelAiStream.mockRejectedValueOnce(new Error('cancel failed'))
      useQueryStore.getState().setContent('tab-1', 'SELECT 1')
      useQueryStore.getState().setTabStatus('tab-1', 'running')
      useAiStore.getState().setAiReviewing('tab-1')

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      useAiStore.getState().clearConversation('tab-1')
      await vi.waitFor(() => {
        expect(mockCancelAiStream).toHaveBeenCalledTimes(1)
        expect(
          ipc.payloads('log_frontend').some((call) => {
            const payload = call as Record<string, unknown>
            return (
              payload.level === 'warn' &&
              String(payload.message ?? '').includes('AI cancel during clearConversation failed:')
            )
          })
        ).toBe(true)
      })

      expect(useQueryStore.getState().tabs['tab-1']?.tabStatus).toBe('running')
    })
  })

  describe('error management', () => {
    it('sets and clears the error string', () => {
      useAiStore.getState().setError('tab-1', 'Something went wrong')
      expect(getTab('tab-1')!.error).toBe('Something went wrong')

      useAiStore.getState().clearError('tab-1')
      expect(getTab('tab-1')!.error).toBeNull()
    })
  })

  describe('retryLastMessage', () => {
    it('re-sends the last user message', () => {
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'World', settings: {} })

      // Simulate an error response after "World"
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().onStreamError('tab-1', streamId, 'Failed')

      useAiStore.getState().retryLastMessage('tab-1', 'conn-1', {})

      const tab = getTab('tab-1')!
      // The last user message ("World") should be removed and re-added
      const userMessages = tab.messages.filter((message) => message.role === 'user')
      expect(userMessages[userMessages.length - 1].content).toBe('World')
      expect(tab.error).toBeNull()
    })

    it('does nothing if no user messages exist or the tab does not exist', () => {
      useAiStore.getState().togglePanel('tab-1')

      useAiStore.getState().retryLastMessage('tab-1', 'conn-1', {})
      useAiStore.getState().retryLastMessage('nonexistent', 'conn-1', {})

      expect(getTab('tab-1')!.messages).toHaveLength(0)
      expect(getTab('nonexistent')).toBeUndefined()
    })
  })

  describe('cleanupTab', () => {
    it('removes the tab, runs its unlisten function and cancels the in-flight request', async () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      const streamId = getTab('tab-1')!.activeStreamId!
      useAiStore.getState().setUnlisten('tab-1', unlisten)

      useAiStore.getState().cleanupTab('tab-1')

      expect(getTab('tab-1')).toBeUndefined()
      expect(unlisten).toHaveBeenCalledTimes(1)
      await vi.waitFor(() => {
        expect(mockCancelAiStream).toHaveBeenCalledWith(streamId)
      })
    })

    it('cleans up without cancelling when there is no active stream, unlisten or tab', async () => {
      useAiStore.getState().openPanel('tab-1')

      useAiStore.getState().cleanupTab('tab-1')
      useAiStore.getState().cleanupTab('nonexistent')

      expect(getTab('tab-1')).toBeUndefined()
      expect(getTab('nonexistent')).toBeUndefined()
      expect(mockCancelAiStream).not.toHaveBeenCalled()
    })

    it('handles unlisten function that throws', () => {
      const unlisten = vi.fn(() => {
        throw new Error('unlisten failed')
      })
      useAiStore.getState().setUnlisten('tab-1', unlisten)

      useAiStore.getState().cleanupTab('tab-1')

      expect(unlisten).toHaveBeenCalledTimes(1)
      expect(getTab('tab-1')).toBeUndefined()
    })

    it('handles cancelAiStream failure during cleanup gracefully', async () => {
      mockCancelAiStream.mockRejectedValueOnce(new Error('Cancel failed'))

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      useAiStore.getState().cleanupTab('tab-1')

      await new Promise((resolve) => setTimeout(resolve, 10))

      // Should not throw, just log
      expect(getTab('tab-1')).toBeUndefined()
    })
  })

  describe('attachedContext staleness after diff accept', () => {
    it('followup sendMessage uses updated SQL after setAttachedContext is called with new SQL', async () => {
      const originalRange = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }
      useAiStore.getState().setAttachedContext('tab-1', {
        sql: 'SELECT * FROM users',
        range: originalRange,
      })

      useAiStore.getState().setAttachedContext('tab-1', {
        sql: 'SELECT id, name FROM users WHERE active = 1',
        range: originalRange,
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Now add ORDER BY', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const params = mockSendAiChat.mock.calls[0][0]
      const contextMsg = params.messages.find(
        (message: { role: string; content: string }) =>
          message.role === 'user' &&
          message.content.includes('The following SQL statement is the context')
      )
      expect(contextMsg).toBeDefined()
      expect(contextMsg.content).toContain('SELECT id, name FROM users WHERE active = 1')
      expect(contextMsg.content).not.toContain('SELECT * FROM users')
    })

    it('reuses the same attached-context prompt prefix on follow-up messages until the context changes', async () => {
      const range = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }
      useAiStore.getState().setAttachedContext('tab-1', {
        sql: 'SELECT * FROM users',
        range: range,
      })

      useAiStore.getState().sendMessage('tab-1', {
        connectionId: 'conn-1',
        message: 'Explain this query',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages as Array<{
        role: string
        content: string
      }>

      const firstStreamId = getTab('tab-1')!.activeStreamId!
      useAiStore
        .getState()
        .onStreamChunk('tab-1', firstStreamId, { content: 'Sure', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-1', firstStreamId, {
        responseId: 'resp_attached',
        transport: 'responses',
      })

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Add an ORDER BY', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages as Array<{
        role: string
        content: string
      }>
      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      const attachedContextMessages = secondMessages.filter(
        (message) =>
          message.role === 'user' &&
          message.content.includes('The following SQL statement is the context')
      )
      expect(attachedContextMessages).toHaveLength(1)
      expect(attachedContextMessages[0].content).toContain('SELECT * FROM users')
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

      useAiStore
        .getState()
        .sendMessage('tab-lock', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      useAiStore.getState().sendMessage('tab-lock-success', {
        connectionId: 'conn-1',
        message: 'Hello',
        settings: {},
      })

      expect(getTab('tab-lock')!.connectionId).toBe('conn-1')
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
          .sendMessage(tabId, { connectionId: 'conn-1', message: 'Hello', settings: {} })
        expect(useQueryStore.getState().getTabState(tabId).tabStatus).toBe('ai-pending')
      })

      useAiStore.getState().onStreamDone('tab-done', getTab('tab-done')!.activeStreamId!, {
        transport: 'chat_completions',
      })
      useAiStore
        .getState()
        .onStreamError('tab-err', getTab('tab-err')!.activeStreamId!, 'Network error')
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

      useAiStore
        .getState()
        .sendMessage('tab-fail', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      expect(useQueryStore.getState().getTabState('tab-fail').tabStatus).toBe('ai-pending')

      await vi.waitFor(() => {
        expect(getTab('tab-fail')!.error).toBe('Network error')
      })

      expect(useQueryStore.getState().getTabState('tab-fail').tabStatus).toBe('idle')
    })
  })

  describe('context assembly — headers and token budget', () => {
    it('formats DDL as raw DDL without per-chunk headers or scores', async () => {
      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 1,
          chunkKey: 'testdb.users:table',
          dbName: 'testdb',
          tableName: 'users',
          chunkType: 'table',
          ddlText: 'CREATE TABLE `testdb`.`users` (id INT);',
          refDbName: null,
          refTableName: null,
          score: 0.91,
        },
        {
          chunkId: 2,
          chunkKey: 'testdb.orders_view:view',
          dbName: 'testdb',
          tableName: 'orders_view',
          chunkType: 'view',
          ddlText: 'CREATE VIEW orders_view AS SELECT 1;',
          refDbName: null,
          refTableName: null,
          score: 0.72,
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-hdr', { connectionId: 'conn-1', message: 'show tables', settings: {} })

      await vi.waitFor(() => {
        const schemaMsg = getTab('tab-hdr')?.messages.find(
          (message) => message.kind === 'schema-context'
        )
        expect(schemaMsg).toBeDefined()
      })

      const schemaMsg = getTab('tab-hdr')!.messages.find(
        (message) => message.kind === 'schema-context'
      )!
      // Raw DDL only — no headers, no scores, no "Database schema:" wrapper
      expect(schemaMsg.content).not.toContain('## Table')
      expect(schemaMsg.content).not.toContain('## View')
      expect(schemaMsg.content).not.toContain('score:')
      expect(schemaMsg.content).not.toContain('Database schema:')
      expect(schemaMsg.content).toContain('CREATE TABLE `testdb`.`users` (id INT);')
      expect(schemaMsg.content).toContain('CREATE VIEW orders_view AS SELECT 1;')
    })

    it('enforces token budget — all chunks fit under default budget', async () => {
      const bigDdl = 'X'.repeat(400)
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

      useAiStore
        .getState()
        .sendMessage('tab-budget', { connectionId: 'conn-1', message: 'show all', settings: {} })

      await vi.waitFor(() => {
        const schemaMsg = getTab('tab-budget')?.messages.find(
          (message) => message.kind === 'schema-context'
        )
        expect(schemaMsg).toBeDefined()
      })

      const ddl = getTab('tab-budget')!.messages.find(
        (message) => message.kind === 'schema-context'
      )!.content
      expect(ddl).toContain('X')
      // Both chunks should be present (both fit in budget)
      const parts = ddl.split('\n\n')
      expect(parts.length).toBeGreaterThanOrEqual(2)
    })

    it('sorts results: tables first, then views, then routines', async () => {
      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 3,
          chunkKey: 'db.proc1:procedure',
          dbName: 'db',
          tableName: 'proc1',
          chunkType: 'procedure',
          ddlText: 'PROCEDURE proc1',
          refDbName: null,
          refTableName: null,
          score: 0.95,
        },
        {
          chunkId: 1,
          chunkKey: 'db.users:table',
          dbName: 'db',
          tableName: 'users',
          chunkType: 'table',
          ddlText: 'TABLE users',
          refDbName: null,
          refTableName: null,
          score: 0.7,
        },
        {
          chunkId: 2,
          chunkKey: 'db.vw:view',
          dbName: 'db',
          tableName: 'vw',
          chunkType: 'view',
          ddlText: 'VIEW vw',
          refDbName: null,
          refTableName: null,
          score: 0.99,
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-sort', { connectionId: 'conn-1', message: 'show', settings: {} })

      await vi.waitFor(() => {
        const schemaMsg = getTab('tab-sort')?.messages.find(
          (message) => message.kind === 'schema-context'
        )
        expect(schemaMsg).toBeDefined()
      })

      const ddl = getTab('tab-sort')!.messages.find(
        (message) => message.kind === 'schema-context'
      )!.content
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
        connectionId: 'conn-1',
        message: 'revenue by user',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      const queries = mockSemanticSearch.mock.calls[0][1] as string[]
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

      useAiStore
        .getState()
        .sendMessage('tab-flat', { connectionId: 'conn-1', message: 'test', settings: {} })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      const queries = mockSemanticSearch.mock.calls[0][1] as string[]
      expect(queries[0]).toBe('test')
      expect(queries).toContain('flat query 1')
      expect(queries).toContain('flat query 2')
    })

    it('falls back to original message on malformed JSON', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({ text: '{broken json' })

      useAiStore
        .getState()
        .sendMessage('tab-bad', { connectionId: 'conn-1', message: 'my question', settings: {} })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      const queries = mockSemanticSearch.mock.calls[0][1] as string[]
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
        connectionId: 'conn-1',
        message: 'cacheable prompt',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      expect(mockSemanticSearch.mock.calls[0][1]).toContain('SELECT * FROM cached_hyde_table')

      useAiStore
        .getState()
        .onStreamDone('tab-hyde-cache', getTab('tab-hyde-cache')!.activeStreamId!, {
          transport: 'chat_completions',
        })
      useAiStore.getState().clearConversation('tab-hyde-cache')

      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()

      mockSettings['ai.retrieval.hydeEnabled'] = 'false'

      useAiStore.getState().sendMessage('tab-hyde-cache', {
        connectionId: 'conn-1',
        message: 'cacheable prompt',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      expect(mockAiQueryExpand).not.toHaveBeenCalled()
      expect(mockSemanticSearch.mock.calls[0][1]).not.toContain('SELECT * FROM cached_hyde_table')
    })
  })

  describe('conversation history threading', () => {
    it('threads conversation context into expansion request', async () => {
      // First send to create a conversation
      useAiStore
        .getState()
        .sendMessage('tab-ctx', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      // Simulate an assistant response
      const streamId = getTab('tab-ctx')!.activeStreamId!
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
        connectionId: 'conn-1',
        message: 'Now show me orders',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.conversationContext).toBeDefined()
      expect(expandCall.conversationContext).toContain('Hello')
    })

    it('includes attached SQL in expansion request', async () => {
      useAiStore.getState().setAttachedContext('tab-sql', {
        sql: 'SELECT id FROM customers',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 26 },
      })

      useAiStore
        .getState()
        .sendMessage('tab-sql', { connectionId: 'conn-1', message: 'Explain this', settings: {} })

      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.userMessage).toContain('SELECT id FROM customers')
    })
  })

  describe('expansion cache', () => {
    it('cache hit skips the IPC call on second identical message with same context', async () => {
      // First call — should invoke aiQueryExpand
      useAiStore
        .getState()
        .sendMessage('tab-cache', { connectionId: 'conn-1', message: 'cache test', settings: {} })
      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      // Wait for stream setup
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      // Simulate stream done
      const streamId = getTab('tab-cache')!.activeStreamId!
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
      useAiStore
        .getState()
        .sendMessage('tab-cache', { connectionId: 'conn-1', message: 'cache test', settings: {} })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      // aiQueryExpand should NOT have been called (cache hit)
      expect(mockAiQueryExpand).not.toHaveBeenCalled()
    })

    it('cache is cleared on cleanupTab', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-cleanup-cache', { connectionId: 'conn-1', message: 'test', settings: {} })
      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().cleanupTab('tab-cleanup-cache')

      // Re-create the tab and send same message — should call aiQueryExpand again
      mockAiQueryExpand.mockClear()
      useAiStore
        .getState()
        .sendMessage('tab-cleanup-cache', { connectionId: 'conn-1', message: 'test', settings: {} })
      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })
    })

    it('does not cache malformed expansion fallbacks and retries expansion on the next identical prompt', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({ text: '{broken json' })

      useAiStore.getState().sendMessage('tab-bad-cache', {
        connectionId: 'conn-1',
        message: 'same prompt',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt'])

      useAiStore
        .getState()
        .onStreamDone('tab-bad-cache', getTab('tab-bad-cache')!.activeStreamId!, {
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
        connectionId: 'conn-1',
        message: 'same prompt',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt', 'better expansion'])
    })

    it('does not cache JSON-valid but invalid-shaped expansion responses', async () => {
      mockAiQueryExpand.mockResolvedValueOnce({ text: '{}' })

      useAiStore.getState().sendMessage('tab-invalid-shape-cache', {
        connectionId: 'conn-1',
        message: 'same prompt',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt'])

      useAiStore
        .getState()
        .onStreamDone(
          'tab-invalid-shape-cache',
          getTab('tab-invalid-shape-cache')!.activeStreamId!,
          {
            transport: 'chat_completions',
          }
        )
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
        connectionId: 'conn-1',
        message: 'same prompt',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      expect(mockSemanticSearch.mock.calls[0][1]).toEqual(['same prompt', 'recovered expansion'])
    })

    it('treats endpoint changes as a cache miss', async () => {
      useAiStore.getState().sendMessage('tab-endpoint-cache', {
        connectionId: 'conn-1',
        message: 'cache test',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      useAiStore
        .getState()
        .onStreamDone('tab-endpoint-cache', getTab('tab-endpoint-cache')!.activeStreamId!, {
          transport: 'chat_completions',
        })
      useAiStore.getState().clearConversation('tab-endpoint-cache')

      mockSettings['ai.endpoint'] = 'http://localhost:8080/v1'

      mockAiQueryExpand.mockClear()
      mockSemanticSearch.mockClear()

      useAiStore.getState().sendMessage('tab-endpoint-cache', {
        connectionId: 'conn-1',
        message: 'cache test',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSemanticSearch).toHaveBeenCalledTimes(1)
      })

      expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
    })
  })

  describe('memory retrieval integration', () => {
    it('calls searchMemories before query expansion', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: 'conn-1',
          content: 'Users table has email column',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-mem', { connectionId: 'conn-1', message: 'Show users', settings: {} })

      await vi.waitFor(() => {
        expect(mockSearchMemories).toHaveBeenCalledTimes(1)
      })

      expect(mockSearchMemories).toHaveBeenCalledWith({
        sessionId: 'conn-1',
        query: 'Show users',
        limit: 5,
      })

      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      // Memory should be called before expansion
      const memoryCallOrder = mockSearchMemories.mock.invocationCallOrder[0]
      const expandCallOrder = mockAiQueryExpand.mock.invocationCallOrder[0]
      expect(memoryCallOrder).toBeLessThan(expandCallOrder)
    })

    it('includes memory content in a separate memory-context message', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: 'conn-1',
          content: 'The users table stores customer data',
          createdAt: 1000,
          source: 'manual',
        },
        {
          id: 2,
          connectionId: 'conn-1',
          content: 'Orders use soft deletes',
          createdAt: 2000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-prompt', {
        connectionId: 'conn-1',
        message: 'Show users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const tab = getTab('tab-mem-prompt')!
      const memMsg = tab.messages.find((message) => message.kind === 'memory-context')
      expect(memMsg).toBeDefined()
      expect(memMsg!.role).toBe('user')
      expect(memMsg!.content).toContain('## User Notes (from memory)')
      expect(memMsg!.content).toContain('- The users table stores customer data')
      expect(memMsg!.content).toContain('- Orders use soft deletes')
      // Base system prompt should NOT contain memory
      const baseSystem = tab.messages.find((message) => message.role === 'system' && !message.kind)
      expect(baseSystem!.content).not.toContain('User Notes')
    })

    it('schema-context appears before memory-context in message list', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: 'conn-1',
          content: 'Note about users',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-order', {
        connectionId: 'conn-1',
        message: 'Show users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const tab = getTab('tab-mem-order')!
      const schemaContext = tab.messages.find((message) => message.kind === 'schema-context')!
      const memContext = tab.messages.find((message) => message.kind === 'memory-context')!
      expect(schemaContext.content).toContain('CREATE TABLE')
      expect(memContext.content).toContain('User Notes')
      expect(tab.messages.indexOf(schemaContext)).toBeLessThan(tab.messages.indexOf(memContext))
    })

    it('failed memory retrieval does not prevent message sending', async () => {
      mockSearchMemories.mockRejectedValueOnce(new Error('Memory search failed'))

      useAiStore.getState().sendMessage('tab-mem-fail', {
        connectionId: 'conn-1',
        message: 'Show users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      // Should still work, just without memory-context
      const tab = getTab('tab-mem-fail')!
      const memMsg = tab.messages.find((message) => message.kind === 'memory-context')
      expect(memMsg).toBeUndefined()
    })

    it('no memory-context message when no memories exist', async () => {
      mockSearchMemories.mockResolvedValueOnce([])

      useAiStore.getState().sendMessage('tab-mem-empty', {
        connectionId: 'conn-1',
        message: 'Show users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const tab = getTab('tab-mem-empty')!
      const memMsg = tab.messages.find((message) => message.kind === 'memory-context')
      expect(memMsg).toBeUndefined()
    })

    it('memory content is in memory-context message, not in schema-context', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: 'conn-1',
          content: 'Important note',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-cache', {
        connectionId: 'conn-1',
        message: 'Show users',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const tab = getTab('tab-mem-cache')!
      const schemaMsg = tab.messages.find((message) => message.kind === 'schema-context')
      if (schemaMsg) {
        expect(schemaMsg.content).not.toContain('User Notes')
        expect(schemaMsg.content).not.toContain('Important note')
      }
      const memMsg = tab.messages.find((message) => message.kind === 'memory-context')
      expect(memMsg).toBeDefined()
      expect(memMsg!.content).toContain('Important note')
    })

    it('augments query expansion context with memory content', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: 'conn-1',
          content: 'Customers are in the crm database',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-mem-expand', {
        connectionId: 'conn-1',
        message: 'Show customers',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockAiQueryExpand).toHaveBeenCalledTimes(1)
      })

      const expandCall = mockAiQueryExpand.mock.calls[0][0]
      expect(expandCall.conversationContext).toContain('User notes:')
      expect(expandCall.conversationContext).toContain('Customers are in the crm database')
    })
  })

  describe('cross-turn cumulative token budget enforcement', () => {
    it('stops appending schema-context once cumulative budget is exhausted across turns', async () => {
      const largeDdl = 'X'.repeat(50000) // ~12500 tokens per chunk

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

      useAiStore
        .getState()
        .sendMessage('tab-cum', { connectionId: 'conn-1', message: 'Turn 1', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const tab1 = getTab('tab-cum')!
      expect(tab1.cumulativeSchemaTokens).toBeGreaterThan(0)
      expect(tab1.messages.filter((message) => message.kind === 'schema-context')).toHaveLength(1)

      useAiStore
        .getState()
        .onStreamChunk('tab-cum', tab1.activeStreamId!, { content: 'Answer', kind: 'content' })
      useAiStore.getState().onStreamDone('tab-cum', tab1.activeStreamId!, {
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

      useAiStore
        .getState()
        .sendMessage('tab-cum', { connectionId: 'conn-1', message: 'Turn 2', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      useAiStore.getState().onStreamChunk('tab-cum', getTab('tab-cum')!.activeStreamId!, {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-cum', getTab('tab-cum')!.activeStreamId!, {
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

      useAiStore
        .getState()
        .sendMessage('tab-cum', { connectionId: 'conn-1', message: 'Turn 3', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(3)
      })

      const tabFinal = getTab('tab-cum')!
      const allSchemaContexts = tabFinal.messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(allSchemaContexts.length).toBeLessThanOrEqual(2)
      expect(tabFinal.cumulativeSchemaTokens).toBeLessThanOrEqual(30000)
    })
  })

  describe('clearConversation resets all dedup indices', () => {
    it('resets providedChunkKeys, providedMemoryIds, and cumulativeSchemaTokens', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          connectionId: 'conn-1',
          content: 'A memory',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-clr', { connectionId: 'conn-1', message: 'Hello', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const tabBefore = getTab('tab-clr')!
      expect(Object.keys(tabBefore.providedChunkKeys).length).toBeGreaterThan(0)
      expect(tabBefore.cumulativeSchemaTokens).toBeGreaterThan(0)
      expect(Object.keys(tabBefore.providedMemoryIds).length).toBeGreaterThan(0)

      useAiStore.getState().clearConversation('tab-clr')

      const tabAfter = getTab('tab-clr')!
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
          connectionId: 'conn-1',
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

      useAiStore
        .getState()
        .sendMessage('tab-retry2', { connectionId: 'conn-1', message: 'Turn 1', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().onStreamChunk('tab-retry2', getTab('tab-retry2')!.activeStreamId!, {
        content: 'A1',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-retry2', getTab('tab-retry2')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      const tokenAfterTurn1 = getTab('tab-retry2')!.cumulativeSchemaTokens
      expect(tokenAfterTurn1).toBeGreaterThan(0)

      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 2,
          connectionId: 'conn-1',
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

      useAiStore
        .getState()
        .sendMessage('tab-retry2', { connectionId: 'conn-1', message: 'Turn 2', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const tabBefore = getTab('tab-retry2')!
      expect(tabBefore.providedChunkKeys['db.t2:table']).toBe(true)
      expect(tabBefore.providedMemoryIds['connection-2']).toBe(true)
      const tokenAfterTurn2 = tabBefore.cumulativeSchemaTokens
      expect(tokenAfterTurn2).toBeGreaterThan(tokenAfterTurn1)

      // Mock empty results for the retry's sendMessage call so no new context is added
      mockSemanticSearch.mockResolvedValueOnce([])
      mockSearchMemories.mockResolvedValueOnce([])

      useAiStore.getState().retryLastMessage('tab-retry2', 'conn-1', {})
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(3)
      })

      const tabAfter = getTab('tab-retry2')!

      // === Turn-1 keys/IDs still present ===
      expect(tabAfter.providedChunkKeys['db.t1:table']).toBe(true)
      expect(tabAfter.providedMemoryIds['connection-1']).toBe(true)

      // === Turn-2 chunk keys ABSENT from providedChunkKeys ===
      expect(tabAfter.providedChunkKeys['db.t2:table']).toBeUndefined()

      // === Turn-2 memory IDs ABSENT from providedMemoryIds ===
      expect(tabAfter.providedMemoryIds['connection-2']).toBeUndefined()

      // Verify via the messages sent to sendAiChat on call 3 (the retry)
      const retryParams = mockSendAiChat.mock.calls[2][0]
      const retryMessages = retryParams.messages as Array<{
        role: string
        content: string
      }>

      // Messages before the retry's user message should not contain turn-2 context
      const lastUserIdx = retryMessages.map((message) => message.role).lastIndexOf('user')
      const historyBeforeRetryUser = retryMessages.slice(0, lastUserIdx)

      // === Turn-2 schema-context message ABSENT ===
      const turn2SchemaInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('CREATE TABLE t2')
      )
      expect(turn2SchemaInHistory).toHaveLength(0)

      // === Turn-2 memory-context message ABSENT ===
      const turn2MemoryInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('Memory turn 2')
      )
      expect(turn2MemoryInHistory).toHaveLength(0)

      // === Turn-1 context still present in history ===
      const turn1SchemaInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('CREATE TABLE t1')
      )
      expect(turn1SchemaInHistory.length).toBeGreaterThan(0)

      const turn1MemoryInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('Memory turn 1')
      )
      expect(turn1MemoryInHistory.length).toBeGreaterThan(0)
      expect(turn1MemoryInHistory.length).toBeGreaterThan(0)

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
      const memories = [
        {
          id: 1,
          scope: 'connection',
          connectionId: 'conn-1',
          groupId: null,
          content: 'Note 1',
          createdAt: 1000,
          source: 'manual',
        },
        {
          id: 2,
          scope: 'connection',
          connectionId: 'conn-1',
          groupId: null,
          content: 'Note 2',
          createdAt: 2000,
          source: 'manual',
        },
        {
          id: 3,
          scope: 'connection',
          connectionId: 'conn-1',
          groupId: null,
          content: 'Note 3',
          createdAt: 3000,
          source: 'manual',
        },
      ]

      mockSearchMemories.mockResolvedValueOnce(memories)
      useAiStore
        .getState()
        .sendMessage('tab-md', { connectionId: 'conn-1', message: 'Turn 1', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      useAiStore.getState().onStreamChunk('tab-md', getTab('tab-md')!.activeStreamId!, {
        content: 'A1',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-md', getTab('tab-md')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      const mc1 = getTab('tab-md')!.messages.filter((message) => message.kind === 'memory-context')
      expect(mc1).toHaveLength(1)
      expect(mc1[0].memoryIds).toEqual(['connection-1', 'connection-2', 'connection-3'])

      // Turn 2: same IDs — no new memory-context
      mockSearchMemories.mockResolvedValueOnce(memories)
      useAiStore
        .getState()
        .sendMessage('tab-md', { connectionId: 'conn-1', message: 'Turn 2', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      expect(
        getTab('tab-md')!.messages.filter((message) => message.kind === 'memory-context')
      ).toHaveLength(1)

      useAiStore.getState().onStreamChunk('tab-md', getTab('tab-md')!.activeStreamId!, {
        content: 'A2',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-md', getTab('tab-md')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      // Turn 3: novel ID 4
      mockSearchMemories.mockResolvedValueOnce([
        ...memories,
        {
          id: 4,
          scope: 'connection',
          connectionId: 'conn-1',
          groupId: null,
          content: 'Note 4',
          createdAt: 4000,
          source: 'manual',
        },
      ])
      useAiStore
        .getState()
        .sendMessage('tab-md', { connectionId: 'conn-1', message: 'Turn 3', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(3)
      })

      const mc3 = getTab('tab-md')!.messages.filter((message) => message.kind === 'memory-context')
      expect(mc3).toHaveLength(2)
      expect(mc3[1].memoryIds).toEqual(['connection-4'])
    })
  })

  describe('multi-level memory scope ordering and dedup', () => {
    it('orders injected memories Global → Group → Connection', async () => {
      // Backend returns in distance order (connection first) — store must reorder.
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          scope: 'connection',
          connectionId: 'conn-1',
          groupId: null,
          content: 'Connection note',
          createdAt: 1000,
          source: 'manual',
        },
        {
          id: 2,
          scope: 'global',
          connectionId: null,
          groupId: null,
          content: 'Global note',
          createdAt: 2000,
          source: 'manual',
        },
        {
          id: 3,
          scope: 'group',
          connectionId: null,
          groupId: 'grp-1',
          content: 'Group note',
          createdAt: 3000,
          source: 'manual',
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-order', { connectionId: 'conn-1', message: 'Show users', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const memMsg = getTab('tab-order')!.messages.find(
        (message) => message.kind === 'memory-context'
      )!
      const globalIdx = memMsg.content.indexOf('Global note')
      const groupIdx = memMsg.content.indexOf('Group note')
      const connIdx = memMsg.content.indexOf('Connection note')
      expect(globalIdx).toBeGreaterThanOrEqual(0)
      expect(globalIdx).toBeLessThan(groupIdx)
      expect(groupIdx).toBeLessThan(connIdx)
      expect(memMsg.memoryIds).toEqual(['global-2', 'group-3', 'connection-1'])
    })

    it('dedups by composite scope+id so same id at different scopes are both included', async () => {
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 1,
          scope: 'global',
          connectionId: null,
          groupId: null,
          content: 'Global one',
          createdAt: 1000,
          source: 'manual',
        },
        {
          id: 1,
          scope: 'connection',
          connectionId: 'conn-1',
          groupId: null,
          content: 'Connection one',
          createdAt: 2000,
          source: 'manual',
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-dedup', { connectionId: 'conn-1', message: 'Show users', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const memMsg = getTab('tab-dedup')!.messages.find(
        (message) => message.kind === 'memory-context'
      )!
      expect(memMsg.content).toContain('Global one')
      expect(memMsg.content).toContain('Connection one')
      expect(memMsg.memoryIds).toEqual(['global-1', 'connection-1'])
      const tab = getTab('tab-dedup')!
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
      const tab = getTab(tabId)!
      const streamId = tab.activeStreamId!
      useAiStore.getState().onStreamChunk(tabId, streamId, { content: content, kind: 'content' })
      useAiStore.getState().onStreamDone(tabId, streamId, { transport })
    }

    it('preserves first request as exact prefix when second turn has unchanged retrieval', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      // ── Turn 1 ──
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages as Array<{
        role: string
        content: string
      }>
      expect(firstMessages.filter((message) => message.role === 'system')).toHaveLength(1)

      completeCurrentStream('tab-1', 'First answer')

      // ── Turn 2: same chunk key returned by semantic search ──
      // Default mock already returns testdb.users:table (same as turn 1)
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Follow up', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages as Array<{
        role: string
        content: string
      }>
      expect(secondMessages.filter((message) => message.role === 'system')).toHaveLength(1)

      // The first request's messages must be an exact prefix of the second request
      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      // No new schema-context message should be added (dedup — same chunk key)
      const schemaContextMessages = getTab('tab-1')!.messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages).toHaveLength(1)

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
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      // ── Turn 1 ──
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages as Array<{
        role: string
        content: string
      }>

      completeCurrentStream('tab-1', 'First answer')

      // ── Turn 2: different chunk key ──
      mockSemanticSearch.mockResolvedValueOnce([
        {
          chunkId: 2,
          chunkKey: 'testdb.orders:table',
          dbName: 'testdb',
          tableName: 'orders',
          chunkType: 'table',
          ddlText: 'CREATE TABLE `testdb`.`orders` (`id` INT, `user_id` INT);',
          refDbName: null,
          refTableName: null,
          score: 0.91,
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Show me orders', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages as Array<{
        role: string
        content: string
      }>
      expect(firstMessages.filter((message) => message.role === 'system')).toHaveLength(1)
      expect(secondMessages.filter((message) => message.role === 'system')).toHaveLength(1)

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
      setSchemaIndexStatus(SCHEMA_SESSION_ID, {
        status: 'ready',
        tablesDone: 1,
        tablesTotal: 1,
        lastBuildTimestamp: 1234,
      })

      // ── Turn 1: no memories ──
      mockSearchMemories.mockResolvedValueOnce([])
      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Hello', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages as Array<{
        role: string
        content: string
      }>

      completeCurrentStream('tab-1', 'First answer')

      // ── Turn 2: novel memory returned ──
      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 99,
          connectionId: 'conn-1',
          content: 'The users table stores customer data',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore
        .getState()
        .sendMessage('tab-1', { connectionId: 'conn-1', message: 'Follow up', settings: {} })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages as Array<{
        role: string
        content: string
      }>
      expect(firstMessages.filter((message) => message.role === 'system')).toHaveLength(1)
      expect(secondMessages.filter((message) => message.role === 'system')).toHaveLength(1)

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
          connectionId: 'conn-1',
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
        connectionId: 'conn-1',
        message: 'Explain this query',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages as Array<{
        role: string
        content: string
      }>

      expect(firstMessages.filter((message) => message.role === 'system')).toHaveLength(1)
      expect(firstMessages[0].role).toBe('system')
      expect(firstMessages[0].content).toContain(
        'additional context messages containing relevant schema, SQL, or user-note context'
      )

      const schemaContext = firstMessages.find((message) =>
        message.content.includes('CREATE TABLE `testdb`.`users`')
      )
      const memoryContext = firstMessages.find((message) =>
        message.content.includes('## User Notes (from memory)')
      )
      const attachedContext = firstMessages.find((message) =>
        message.content.includes('The following SQL statement is the context')
      )

      expect(schemaContext).toBeDefined()
      expect(schemaContext!.role).toBe('user')
      expect(memoryContext).toBeDefined()
      expect(memoryContext!.role).toBe('user')
      expect(attachedContext).toBeDefined()
      expect(attachedContext!.role).toBe('user')
      expect(firstMessages[firstMessages.length - 1]).toEqual({
        role: 'user',
        content: 'Explain this query',
      })

      completeCurrentStream('tab-vllm', 'Here is what the query does')

      mockSearchMemories.mockResolvedValueOnce([
        {
          id: 7,
          connectionId: 'conn-1',
          content: 'Prefer active users only',
          createdAt: 1000,
          source: 'manual',
        },
      ])

      useAiStore.getState().sendMessage('tab-vllm', {
        connectionId: 'conn-1',
        message: 'How should I optimize it?',
        settings: {},
      })

      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages as Array<{
        role: string
        content: string
      }>

      expect(secondMessages.filter((message) => message.role === 'system')).toHaveLength(1)
      expect(secondMessages[0]).toEqual(firstMessages[0])

      const secondSchemaContext = secondMessages.find((message) =>
        message.content.includes('CREATE TABLE `testdb`.`users`')
      )
      const secondMemoryContext = secondMessages.find((message) =>
        message.content.includes('## User Notes (from memory)')
      )
      const secondAttachedContext = secondMessages.find((message) =>
        message.content.includes('The following SQL statement is the context')
      )

      expect(secondSchemaContext).toBeDefined()
      expect(secondSchemaContext!.role).toBe('user')
      expect(secondMemoryContext).toBeDefined()
      expect(secondMemoryContext!.role).toBe('user')
      expect(secondAttachedContext).toBeDefined()
      expect(secondAttachedContext!.role).toBe('user')
      expect(secondMessages[secondMessages.length - 1]).toEqual({
        role: 'user',
        content: 'How should I optimize it?',
      })
    })
  })

  describe('system prompt immutability across turns', () => {
    it('system prompt is byte-for-byte identical and never duplicated across 3 turns', async () => {
      useAiStore
        .getState()
        .sendMessage('tab-spi', { connectionId: 'conn-1', message: 'Turn 1', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(1)
      })

      const sysContent = getTab('tab-spi')!.messages.filter(
        (message) => message.role === 'system' && !message.kind
      )
      expect(sysContent).toHaveLength(1)
      const content1 = sysContent[0].content

      useAiStore.getState().onStreamChunk('tab-spi', getTab('tab-spi')!.activeStreamId!, {
        content: 'A',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-spi', getTab('tab-spi')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      useAiStore
        .getState()
        .sendMessage('tab-spi', { connectionId: 'conn-1', message: 'Turn 2', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(2)
      })

      const sys2 = getTab('tab-spi')!.messages.filter(
        (message) => message.role === 'system' && !message.kind
      )
      expect(sys2).toHaveLength(1)
      expect(sys2[0].content).toBe(content1)

      useAiStore.getState().onStreamChunk('tab-spi', getTab('tab-spi')!.activeStreamId!, {
        content: 'B',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone('tab-spi', getTab('tab-spi')!.activeStreamId!, {
        transport: 'chat_completions',
      })

      useAiStore
        .getState()
        .sendMessage('tab-spi', { connectionId: 'conn-1', message: 'Turn 3', settings: {} })
      await vi.waitFor(() => {
        expect(mockSendAiChat).toHaveBeenCalledTimes(3)
      })

      const sys3 = getTab('tab-spi')!.messages.filter(
        (message) => message.role === 'system' && !message.kind
      )
      // System prompt should never be modified after first turn
      expect(sys3).toHaveLength(1)
      expect(sys3[0].content).toBe(content1)
    })
  })
})
