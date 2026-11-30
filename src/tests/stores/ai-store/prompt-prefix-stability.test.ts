import type { AiMessage } from '../../../lib/ai-commands'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import {
  DEFAULT_SEMANTIC_CHUNKS,
  ORDERS_SEMANTIC_CHUNK,
  READY_FIXED_INDEX_STATUS,
} from './store.fixtures'
import {
  mockSendAiChat,
  mockSemanticSearch,
  mockSearchMemories,
  SCHEMA_SESSION_ID,
  setSchemaIndexStatus,
  systemMessagesOf,
  requireTab,
  requireActiveStreamId,
  waitForChatPrompts,
  cleanUpAiStoreTest,
  setUpAiStoreTest,
} from './test-helpers'

function activeUsersMemory() {
  return {
    id: 7,
    connectionId: TEST_CONNECTION_ID,
    content: 'Prefer active users only',
    createdAt: 1000,
    source: 'manual',
  }
}

function requireMessageContaining(messages: AiMessage[], text: string): AiMessage {
  return requireDefined(
    messages.find((message) => message.content.includes(text)),
    text
  )
}

function contextMessageRoles(messages: AiMessage[]): string[] {
  return [
    requireMessageContaining(messages, 'CREATE TABLE `testdb`.`users`').role,
    requireMessageContaining(messages, '## User Notes (from memory)').role,
    requireMessageContaining(messages, 'The following SQL statement is the context').role,
  ]
}

async function sendPrompt(tabId: string, message: string, expectedPrompts: string[]) {
  useAiStore.getState().sendMessage(tabId, {
    connectionId: TEST_CONNECTION_ID,
    message: message,
    settings: {},
  })
  await waitForChatPrompts(expectedPrompts)
}

beforeEach(() => {
  setUpAiStoreTest()
})
afterEach(() => {
  cleanUpAiStoreTest()
})

describe('useAiStore', () => {
  describe('chat-completions prompt prefix stability', () => {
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

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages
      expect(systemMessagesOf(firstMessages)).toEqual([firstMessages[0]])

      completeCurrentStream(TEST_TAB_ID, 'First answer')

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })

      await waitForChatPrompts(['Hello', 'Follow up'])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages
      expect(systemMessagesOf(secondMessages)).toEqual([firstMessages[0]])

      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      const schemaContextMessages = requireTab(TEST_TAB_ID).messages.filter(
        (message) => message.kind === 'schema-context'
      )
      expect(schemaContextMessages).toEqual([
        expect.objectContaining({ content: DEFAULT_SEMANTIC_CHUNKS[0].ddlText }),
      ])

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

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages

      completeCurrentStream(TEST_TAB_ID, 'First answer')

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

      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

      expect(secondMessages[firstMessages.length]).toEqual({
        role: 'assistant',
        content: 'First answer',
      })

      const afterPrefix = secondMessages.slice(firstMessages.length)
      const ordersContextIdx = afterPrefix.findIndex(
        (message) =>
          message.role === 'user' && message.content.includes('CREATE TABLE `testdb`.`orders`')
      )
      expect(ordersContextIdx).toBeGreaterThan(0)

      expect(secondMessages[secondMessages.length - 1]).toEqual({
        role: 'user',
        content: 'Show me orders',
      })

      expect(
        secondMessages.some((message) => message.content.includes('CREATE TABLE `testdb`.`users`'))
      ).toBe(true)
    })

    it('preserves first request as exact prefix when second turn appends novel memory context', async () => {
      setSchemaIndexStatus(SCHEMA_SESSION_ID, READY_FIXED_INDEX_STATUS)

      mockSearchMemories.mockResolvedValueOnce([])
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })

      await waitForChatPrompts(['Hello'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages

      completeCurrentStream(TEST_TAB_ID, 'First answer')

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

      expect(secondMessages.slice(0, firstMessages.length)).toEqual(firstMessages)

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
      mockSearchMemories.mockResolvedValueOnce([activeUsersMemory()])
      useAiStore.getState().setAttachedContext('tab-vllm', {
        sql: 'SELECT id, name FROM users WHERE active = 1',
        range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 38 },
      })

      await sendPrompt('tab-vllm', 'Explain this query', ['Explain this query'])

      const firstMessages = mockSendAiChat.mock.calls[0][0].messages

      expect(systemMessagesOf(firstMessages)).toEqual([firstMessages[0]])
      expect(firstMessages[0].role).toBe('system')
      expect(firstMessages[0].content).toContain(
        'additional context messages containing relevant schema, SQL, or user-note context'
      )

      expect(contextMessageRoles(firstMessages)).toEqual(['user', 'user', 'user'])
      expect(firstMessages[firstMessages.length - 1]).toEqual({
        role: 'user',
        content: 'Explain this query',
      })

      completeCurrentStream('tab-vllm', 'Here is what the query does')

      mockSearchMemories.mockResolvedValueOnce([activeUsersMemory()])

      await sendPrompt('tab-vllm', 'How should I optimize it?', [
        'Explain this query',
        'How should I optimize it?',
      ])

      const secondMessages = mockSendAiChat.mock.calls[1][0].messages

      expect(systemMessagesOf(secondMessages)).toEqual([firstMessages[0]])
      expect(secondMessages[0]).toEqual(firstMessages[0])

      expect(contextMessageRoles(secondMessages)).toEqual(['user', 'user', 'user'])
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
