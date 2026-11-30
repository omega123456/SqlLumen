import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { DEFAULT_SCHEMA_TOKEN_BUDGET, DEFAULT_SEMANTIC_CHUNKS } from './store.fixtures'
import {
  CLEAR_CONVERSATION_MEMORIES,
  CUMULATIVE_BUDGET_CHUNKS,
  LARGE_DDL_TEXT,
  RETRY_TURN_ONE_RETRIEVAL,
  RETRY_TURN_TWO_RETRIEVAL,
} from './token-budget-and-retry-indices.fixtures'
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

function mockTurnRetrieval(retrieval: typeof RETRY_TURN_ONE_RETRIEVAL): void {
  mockSearchMemories.mockResolvedValueOnce(retrieval.memories)
  mockSemanticSearch.mockResolvedValueOnce(retrieval.chunks)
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
      mockSemanticSearch.mockResolvedValueOnce(CUMULATIVE_BUDGET_CHUNKS.turnOne)

      await sendTurn({ tabId: 'tab-cum', message: 'Turn 1', expectedPrompts: ['Turn 1'] })

      const tab1 = requireTab('tab-cum')
      expect(tab1.cumulativeSchemaTokens).toBeGreaterThan(0)
      expect(tab1.messages.filter((message) => message.kind === 'schema-context')).toEqual([
        expect.objectContaining({ content: LARGE_DDL_TEXT }),
      ])

      completeActiveStream('tab-cum', 'Answer')

      mockSemanticSearch.mockResolvedValueOnce(CUMULATIVE_BUDGET_CHUNKS.turnTwo)

      await sendTurn({ tabId: 'tab-cum', message: 'Turn 2', expectedPrompts: ['Turn 1', 'Turn 2'] })

      completeActiveStream('tab-cum', 'Answer')

      mockSemanticSearch.mockResolvedValueOnce(CUMULATIVE_BUDGET_CHUNKS.turnThree)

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
        expect.objectContaining({ content: LARGE_DDL_TEXT }),
        expect.objectContaining({ content: LARGE_DDL_TEXT }),
      ])
      expect(tabFinal.cumulativeSchemaTokens).toBeLessThanOrEqual(DEFAULT_SCHEMA_TOKEN_BUDGET)
    })
  })

  describe('clearConversation resets all dedup indices', () => {
    it('resets providedChunkKeys, providedMemoryIds, and cumulativeSchemaTokens', async () => {
      mockSearchMemories.mockResolvedValueOnce(CLEAR_CONVERSATION_MEMORIES)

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
      mockTurnRetrieval(RETRY_TURN_ONE_RETRIEVAL)

      await sendTurn({ tabId: 'tab-retry2', message: 'Turn 1', expectedPrompts: ['Turn 1'] })

      completeActiveStream('tab-retry2', 'A1')

      const tokenAfterTurn1 = requireTab('tab-retry2').cumulativeSchemaTokens
      expect(tokenAfterTurn1).toBeGreaterThan(0)

      mockTurnRetrieval(RETRY_TURN_TWO_RETRIEVAL)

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

      mockSemanticSearch.mockResolvedValueOnce([])
      mockSearchMemories.mockResolvedValueOnce([])

      useAiStore.getState().retryLastMessage('tab-retry2', TEST_CONNECTION_ID, {})
      await waitForChatPrompts(['Turn 1', 'Turn 2', 'Turn 2'])

      const tabAfter = requireTab('tab-retry2')

      expect(tabAfter.providedChunkKeys['db.t1:table']).toBe(true)
      expect(tabAfter.providedMemoryIds['connection-1']).toBe(true)

      expect(tabAfter.providedChunkKeys['db.t2:table']).toBeUndefined()

      expect(tabAfter.providedMemoryIds['connection-2']).toBeUndefined()

      const retryParams = mockSendAiChat.mock.calls[2][0]
      const retryMessages = retryParams.messages

      const historyBeforeRetryUser = messagesBeforeLastUserMessage(retryMessages)

      const turn2SchemaInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('CREATE TABLE t2')
      )
      expect(turn2SchemaInHistory).toEqual([])

      const turn2MemoryInHistory = historyBeforeRetryUser.filter((message) =>
        message.content.includes('Memory turn 2')
      )
      expect(turn2MemoryInHistory).toEqual([])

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

      expect(tabAfter.cumulativeSchemaTokens).toBeLessThan(tokenAfterTurn2)
    })
  })
})
