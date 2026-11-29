import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { useAiFeedbackStore } from '../../../stores/ai-feedback-store'
import { ORDERS_SEMANTIC_CHUNK, READY_FIXED_INDEX_STATUS } from './store.fixtures'
import {
  mockSemanticSearch,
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
  })
})
