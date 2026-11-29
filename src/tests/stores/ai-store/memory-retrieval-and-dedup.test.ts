import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import {
  COMPOSITE_DEDUP_MEMORIES,
  DEDUP_MEMORIES,
  DEDUP_MEMORY_IDS,
  MEMORY_SEARCH_LIMIT,
  MULTI_SCOPE_MEMORIES,
  NOVEL_DEDUP_MEMORY,
  NOVEL_DEDUP_MEMORY_IDS,
} from './store.fixtures'
import {
  mockAiQueryExpand,
  mockSearchMemories,
  requireTab,
  requireActiveStreamId,
  waitForChatPrompts,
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
})
