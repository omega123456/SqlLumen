import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import {
  DEFAULT_SCHEMA_TOKEN_BUDGET,
  DEFAULT_SEMANTIC_CHUNKS,
  LARGE_DDL_LENGTH,
} from './store.fixtures'
import {
  mockSendAiChat,
  mockSemanticSearch,
  mockSearchMemories,
  requireTab,
  requireActiveStreamId,
  waitForChatPrompts,
  cleanUpAiStoreTest,
  setUpAiStoreTest,
} from './test-helpers'

interface TableChunkParams {
  chunkId: number
  tableName: string
  ddlText: string
  score: number
}

function tableChunk(params: TableChunkParams) {
  return {
    chunkId: params.chunkId,
    chunkKey: `db.${params.tableName}:table`,
    dbName: 'db',
    tableName: params.tableName,
    chunkType: 'table',
    ddlText: params.ddlText,
    refDbName: null,
    refTableName: null,
    score: params.score,
  }
}

interface ManualMemoryParams {
  id: number
  content: string
  createdAt: number
}

function manualMemory(params: ManualMemoryParams) {
  return {
    id: params.id,
    connectionId: TEST_CONNECTION_ID,
    content: params.content,
    createdAt: params.createdAt,
    source: 'manual',
  }
}

interface TurnParams {
  tabId: string
  message: string
  expectedPrompts: string[]
}

async function sendTurn(params: TurnParams): Promise<void> {
  useAiStore.getState().sendMessage(params.tabId, {
    connectionId: TEST_CONNECTION_ID,
    message: params.message,
    settings: {},
  })
  await waitForChatPrompts(params.expectedPrompts)
}

function completeActiveStream(tabId: string, content: string): void {
  useAiStore.getState().onStreamChunk(tabId, requireActiveStreamId(tabId), {
    content: content,
    kind: 'content',
  })
  useAiStore.getState().onStreamDone(tabId, requireActiveStreamId(tabId), {
    transport: 'chat_completions',
  })
}

interface TurnRetrievalParams {
  turn: number
  createdAt: number
  score: number
}

function mockTurnRetrieval(params: TurnRetrievalParams): void {
  mockSearchMemories.mockResolvedValueOnce([
    manualMemory({
      id: params.turn,
      content: `Memory turn ${params.turn}`,
      createdAt: params.createdAt,
    }),
  ])
  mockSemanticSearch.mockResolvedValueOnce([
    tableChunk({
      chunkId: params.turn,
      tableName: `t${params.turn}`,
      ddlText: `CREATE TABLE t${params.turn} (id INT);`,
      score: params.score,
    }),
  ])
}

function messagesBeforeLastUserMessage<TMessage extends { role: string }>(
  messages: TMessage[]
): TMessage[] {
  const lastUserMessageIndex = messages.map((message) => message.role).lastIndexOf('user')
  return messages.slice(0, lastUserMessageIndex)
}

beforeEach(() => {
  setUpAiStoreTest()
})
afterEach(() => {
  cleanUpAiStoreTest()
})

describe('useAiStore', () => {
  describe('cross-turn cumulative token budget enforcement', () => {
    it('stops appending schema-context once cumulative budget is exhausted across turns', async () => {
      const largeDdl = 'X'.repeat(LARGE_DDL_LENGTH)

      mockSemanticSearch.mockResolvedValueOnce([
        tableChunk({ chunkId: 1, tableName: 'a', ddlText: largeDdl, score: 0.9 }),
      ])

      await sendTurn({ tabId: 'tab-cum', message: 'Turn 1', expectedPrompts: ['Turn 1'] })

      const tab1 = requireTab('tab-cum')
      expect(tab1.cumulativeSchemaTokens).toBeGreaterThan(0)
      expect(tab1.messages.filter((message) => message.kind === 'schema-context')).toEqual([
        expect.objectContaining({ content: largeDdl }),
      ])

      completeActiveStream('tab-cum', 'Answer')

      mockSemanticSearch.mockResolvedValueOnce([
        tableChunk({ chunkId: 2, tableName: 'b', ddlText: largeDdl, score: 0.85 }),
      ])

      await sendTurn({ tabId: 'tab-cum', message: 'Turn 2', expectedPrompts: ['Turn 1', 'Turn 2'] })

      completeActiveStream('tab-cum', 'Answer')

      mockSemanticSearch.mockResolvedValueOnce([
        tableChunk({ chunkId: 3, tableName: 'c', ddlText: largeDdl, score: 0.8 }),
      ])

      await sendTurn({
        tabId: 'tab-cum',
        message: 'Turn 3',
        expectedPrompts: ['Turn 1', 'Turn 2', 'Turn 3'],
      })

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
        manualMemory({ id: 1, content: 'A memory', createdAt: 1000 }),
      ])

      await sendTurn({ tabId: 'tab-clr', message: 'Hello', expectedPrompts: ['Hello'] })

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
      mockTurnRetrieval({ turn: 1, createdAt: 1000, score: 0.9 })

      await sendTurn({ tabId: 'tab-retry2', message: 'Turn 1', expectedPrompts: ['Turn 1'] })

      completeActiveStream('tab-retry2', 'A1')

      const tokenAfterTurn1 = requireTab('tab-retry2').cumulativeSchemaTokens
      expect(tokenAfterTurn1).toBeGreaterThan(0)

      mockTurnRetrieval({ turn: 2, createdAt: 2000, score: 0.85 })

      await sendTurn({
        tabId: 'tab-retry2',
        message: 'Turn 2',
        expectedPrompts: ['Turn 1', 'Turn 2'],
      })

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
      const historyBeforeRetryUser = messagesBeforeLastUserMessage(retryMessages)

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
})
