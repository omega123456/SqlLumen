import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  buildSchemaIndex,
  forceRebuildSchemaIndex,
  semanticSearch,
  getIndexStatus,
  invalidateSchemaIndex,
  listIndexedTables,
} from '../../lib/schema-index-commands'
import { TEST_DATABASE } from '../helpers/test-constants'

const SAMPLE_SEARCH_SCORE = 0.95

const EXPECTED_SEARCH_RESULTS = [
  {
    chunkId: 1,
    chunkKey: 'db.users:table',
    dbName: 'db',
    tableName: 'users',
    chunkType: 'table',
    ddlText: 'CREATE TABLE users (...)',
    refDbName: null,
    refTableName: null,
    score: SAMPLE_SEARCH_SCORE,
  },
]

const EXPECTED_INDEXED_TABLES = [
  {
    dbName: TEST_DATABASE,
    tableName: 'users',
    chunkType: 'table',
    embeddedAt: '2025-01-01T00:00:00Z',
    modelId: 'text-embedding-3-small',
  },
]

beforeEach(() => {
  ipc.override('build_schema_index', () => undefined)
  ipc.override('force_rebuild_schema_index', () => undefined)
  ipc.override('semantic_search', () => EXPECTED_SEARCH_RESULTS)
  ipc.override('get_index_status', () => ({ status: 'ready' }))
  ipc.override('invalidate_schema_index', () => undefined)
  ipc.override('list_indexed_tables', () => EXPECTED_INDEXED_TABLES)
})

describe('schema-index-commands', () => {
  describe('index commands', () => {
    it('sends the schema index commands with their session id and returns the results', async () => {
      await buildSchemaIndex('session-123')
      expect(ipc.calls('build_schema_index')).toEqual([{ sessionId: 'session-123' }])

      await forceRebuildSchemaIndex('session-123')
      expect(ipc.calls('force_rebuild_schema_index')).toEqual([{ sessionId: 'session-123' }])

      const results = await semanticSearch('session-1', ['query1', 'query2'])
      expect(ipc.payloads('semantic_search')).toEqual([
        { sessionId: 'session-1', queries: ['query1', 'query2'], hints: null },
      ])
      expect(results).toEqual(EXPECTED_SEARCH_RESULTS)

      const status = await getIndexStatus('session-1')
      expect(ipc.calls('get_index_status')).toEqual([{ sessionId: 'session-1' }])
      expect(status.status).toBe('ready')

      await invalidateSchemaIndex('session-1', ['db.users', 'db.orders'])
      expect(ipc.payloads('invalidate_schema_index')).toEqual([
        { sessionId: 'session-1', tables: ['db.users', 'db.orders'] },
      ])

      const tables = await listIndexedTables('session-1')
      expect(ipc.calls('list_indexed_tables')).toEqual([{ sessionId: 'session-1' }])
      expect(tables).toEqual(EXPECTED_INDEXED_TABLES)
    })
  })
})
