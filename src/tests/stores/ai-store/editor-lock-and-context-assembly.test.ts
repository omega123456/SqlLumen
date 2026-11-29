import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import type { TabStatus } from '../../../stores/query-store'
import {
  HEADER_TEST_SEMANTIC_CHUNKS,
  MEDIUM_DDL_LENGTH,
  SORT_ORDER_SEMANTIC_CHUNKS,
} from './store.fixtures'
import {
  mockSendAiChat,
  mockSemanticSearch,
  getTab,
  requireTab,
  requireActiveStreamId,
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
})
