import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SchemaMetadataFull } from '../../../types/schema'

import * as QueryCommandsModule from '../../../lib/query-commands'
import { spiedFn } from '../../helpers/monaco-fakes'
import { ipc } from '../../ipc-mock'

import {
  getCache,
  loadCache,
  invalidateCache,
  refreshCacheInBackground,
  setupSchemaInvalidationListener,
  filterDatabases,
  filterTables,
  filterColumns,
  filterRoutines,
  getPendingLoad,
  hydrateFromSnapshot,
  sanitizeSchemaMetadata,
  getSearchableObjects,
  onSchemaCacheChange,
  _clearAllCaches,
} from '../../../components/query-editor/schema-metadata-cache'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

function namesOf(items: Array<{ name: string }>): string[] {
  return items.map((item) => item.name)
}

/** Helper to build a full mock response with defaults for foreignKeys and indexes. */
function mockMetadata(partial: Partial<SchemaMetadataFull>): SchemaMetadataFull {
  return {
    databases: [],
    tables: {},
    views: {},
    columns: {},
    routines: {},
    triggers: {},
    foreignKeys: {},
    indexes: {},
    ...partial,
  }
}

function mockFetchSchema() {
  return spiedFn(QueryCommandsModule, 'fetchSchemaMetadataFull')
}

beforeEach(() => {
  _clearAllCaches()
  vi.spyOn(QueryCommandsModule, 'fetchSchemaMetadataFull')
    .mockReset()
    .mockResolvedValue(mockMetadata({}))
})

describe('schema-metadata-cache', () => {
  it('concurrent callers await the same in-flight fetch', async () => {
    let resolvePromise: (() => void) | null = null
    mockFetchSchema().mockReturnValue(
      new Promise((resolve) => {
        resolvePromise = () => resolve(mockMetadata({ databases: ['shared_db'] }))
      })
    )

    const p1 = loadCache('conn-concurrent')
    const p2 = loadCache('conn-concurrent')
    const p3 = loadCache('conn-concurrent')

    expect(mockFetchSchema()).toHaveBeenCalledExactlyOnceWith('conn-concurrent')

    resolvePromise!()
    await Promise.all([p1, p2, p3])

    expect(getCache('conn-concurrent').status).toBe('ready')
    expect(getCache('conn-concurrent').databases).toEqual(['shared_db'])
  })

  it('loadCache is a no-op if already ready', async () => {
    mockFetchSchema().mockResolvedValue(mockMetadata({}))

    await loadCache(TEST_CONNECTION_ID)
    expect(getCache(TEST_CONNECTION_ID).status).toBe('ready')

    await loadCache(TEST_CONNECTION_ID)
    expect(mockFetchSchema()).toHaveBeenCalledExactlyOnceWith(TEST_CONNECTION_ID)
  })

  it('filterDatabases returns prefix matches (case-insensitive)', async () => {
    mockFetchSchema().mockResolvedValue(
      mockMetadata({ databases: ['app_db', 'analytics_db', 'test_db'] })
    )

    await loadCache(TEST_CONNECTION_ID)

    expect(filterDatabases(TEST_CONNECTION_ID, 'a')).toEqual(['app_db', 'analytics_db'])
    expect(filterDatabases(TEST_CONNECTION_ID, 'A')).toEqual(['app_db', 'analytics_db'])
    expect(filterDatabases(TEST_CONNECTION_ID, 'test')).toEqual(['test_db'])
    expect(filterDatabases(TEST_CONNECTION_ID, 'z')).toEqual([])
    expect(filterDatabases(TEST_CONNECTION_ID, '')).toEqual(['app_db', 'analytics_db', 'test_db'])
  })

  it('filterDatabases returns empty when cache is not ready', () => {
    expect(filterDatabases(TEST_CONNECTION_ID, '')).toEqual([])
  })

  it('filterTables returns tables for a given database with prefix', async () => {
    mockFetchSchema().mockResolvedValue(
      mockMetadata({
        databases: ['db1'],
        tables: {
          db1: [
            {
              name: 'users',
              engine: 'InnoDB',
              charset: 'utf8mb4',
              rowCount: 100,
              dataSize: 1024,
            },
            {
              name: 'orders',
              engine: 'InnoDB',
              charset: 'utf8mb4',
              rowCount: 200,
              dataSize: 2048,
            },
          ],
        },
      })
    )

    await loadCache(TEST_CONNECTION_ID)

    expect(namesOf(filterTables(TEST_CONNECTION_ID, 'db1', 'u'))).toEqual(['users'])
    expect(namesOf(filterTables(TEST_CONNECTION_ID, 'db1', ''))).toEqual(['users', 'orders'])
    expect(filterTables(TEST_CONNECTION_ID, 'nonexistent', 'u')).toEqual([])
  })

  it('filterTables returns empty when cache is not ready', () => {
    expect(filterTables(TEST_CONNECTION_ID, 'db1', '')).toEqual([])
  })

  it('filterColumns returns columns for database.table', async () => {
    mockFetchSchema().mockResolvedValue(
      mockMetadata({
        databases: ['db1'],
        tables: {
          db1: [
            {
              name: 'users',
              engine: 'InnoDB',
              charset: 'utf8mb4',
              rowCount: 100,
              dataSize: 1024,
            },
          ],
        },
        columns: {
          'db1.users': [
            { name: 'id', dataType: 'int' },
            { name: 'email', dataType: 'varchar' },
            { name: 'name', dataType: 'varchar' },
          ],
        },
      })
    )

    await loadCache(TEST_CONNECTION_ID)

    const usersColumns = { connectionId: TEST_CONNECTION_ID, database: 'db1', table: 'users' }
    expect(namesOf(filterColumns({ ...usersColumns, prefix: 'i' }))).toEqual(['id'])
    expect(namesOf(filterColumns({ ...usersColumns, prefix: '' }))).toEqual(['id', 'email', 'name'])
    expect(namesOf(filterColumns({ ...usersColumns, prefix: 'E' }))).toEqual(['email'])
    expect(
      filterColumns({
        connectionId: TEST_CONNECTION_ID,
        database: 'db1',
        table: 'nonexistent',
        prefix: '',
      })
    ).toEqual([])
  })

  it('filterRoutines returns routines for a database', async () => {
    mockFetchSchema().mockResolvedValue(
      mockMetadata({
        databases: ['db1'],
        routines: {
          db1: [
            { name: 'get_user_count', routineType: 'FUNCTION' },
            { name: 'process_orders', routineType: 'PROCEDURE' },
          ],
        },
      })
    )

    await loadCache(TEST_CONNECTION_ID)

    expect(namesOf(filterRoutines(TEST_CONNECTION_ID, 'db1', 'get'))).toEqual(['get_user_count'])
    expect(namesOf(filterRoutines(TEST_CONNECTION_ID, 'db1', ''))).toEqual([
      'get_user_count',
      'process_orders',
    ])
    expect(filterRoutines(TEST_CONNECTION_ID, 'db1', 'z')).toEqual([])
    expect(filterRoutines(TEST_CONNECTION_ID, 'nonexistent', '')).toEqual([])
  })

  it('invalidateCache during in-flight load discards stale data', async () => {
    let resolveStale: (() => void) | null = null
    mockFetchSchema().mockReturnValueOnce(
      new Promise((resolve) => {
        resolveStale = () =>
          resolve(
            mockMetadata({
              databases: ['stale_db'],
              routines: { stale_db: [{ name: 'old_routine', routineType: 'FUNCTION' }] },
            })
          )
      })
    )

    const stalePromise = loadCache('conn-race')
    expect(getCache('conn-race').status).toBe('loading')

    invalidateCache('conn-race')
    expect(getCache('conn-race').status).toBe('empty')

    resolveStale!()
    await stalePromise

    expect(getCache('conn-race').status).toBe('empty')
    expect(getCache('conn-race').routines).toEqual({})
  })

  it('invalidateCache during in-flight load discards stale error', async () => {
    let rejectStale: ((err: Error) => void) | null = null
    mockFetchSchema().mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectStale = reject
      })
    )

    const stalePromise = loadCache('conn-err-race')
    expect(getCache('conn-err-race').status).toBe('loading')

    invalidateCache('conn-err-race')
    expect(getCache('conn-err-race').status).toBe('empty')

    rejectStale!(new Error('Stale error'))
    await stalePromise

    expect(getCache('conn-err-race').status).toBe('empty')
  })

  it('fresh load succeeds after invalidation discards stale in-flight', async () => {
    let resolveStale: (() => void) | null = null
    mockFetchSchema().mockReturnValueOnce(
      new Promise((resolve) => {
        resolveStale = () => resolve(mockMetadata({ databases: ['stale_db'] }))
      })
    )

    const stalePromise = loadCache('conn-fresh')
    expect(getCache('conn-fresh').status).toBe('loading')

    invalidateCache('conn-fresh')

    resolveStale!()
    await stalePromise
    expect(getCache('conn-fresh').status).toBe('empty')

    mockFetchSchema().mockResolvedValueOnce(
      mockMetadata({
        databases: ['fresh_db'],
        routines: { fresh_db: [{ name: 'new_routine', routineType: 'PROCEDURE' }] },
      })
    )

    await loadCache('conn-fresh')
    expect(getCache('conn-fresh').status).toBe('ready')
    expect(getCache('conn-fresh').databases).toEqual(['fresh_db'])
    expect(getCache('conn-fresh').routines).toEqual({
      fresh_db: [{ name: 'new_routine', routineType: 'PROCEDURE' }],
    })
  })

  it('filters malformed schema metadata entries before storing cache', async () => {
    mockFetchSchema().mockResolvedValue({
      databases: ['valid_db', '', '   '],
      tables: {
        valid_db: [
          { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 100, dataSize: 1024 },
          {
            name: ' leading_space_table',
            engine: 'InnoDB',
            charset: 'utf8mb4',
            rowCount: 10,
            dataSize: 256,
          },
          { name: '', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 },
          { name: '   ', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 },
          null,
        ],
        '': [
          { name: 'ghost_table', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 0, dataSize: 0 },
        ],
        invalid_container: null,
      },
      columns: {
        'valid_db.users': [
          { name: 'id', dataType: 'int' },
          { name: ' leading_space_column', dataType: 'varchar' },
          { name: '', dataType: 'varchar' },
          { name: '   ', dataType: 'varchar' },
          undefined,
        ],
        '.': [{ name: '', dataType: 'varchar' }],
        'valid_db.': [{ name: 'broken', dataType: 'varchar' }],
        'broken.container': null,
      },
      routines: {
        valid_db: [
          { name: 'get_users', routineType: 'FUNCTION' },
          { name: ' leading_space_routine', routineType: 'FUNCTION' },
          { name: '', routineType: 'FUNCTION' },
          { name: '   ', routineType: 'FUNCTION' },
          null,
        ],
        '': [{ name: 'ghost_routine', routineType: 'PROCEDURE' }],
        invalid_container: null,
      },
      views: {
        valid_db: [{ name: 'active_users' }, { name: '' }, null],
        '': [{ name: 'ghost_view' }],
        invalid_container: null,
      },
      triggers: {
        valid_db: [{ name: 'before_insert_users' }, { name: '   ' }, null],
        '': [{ name: 'ghost_trigger' }],
        invalid_container: null,
      },
      foreignKeys: {},
      indexes: {},
    })

    await loadCache('conn-malformed')

    const cache = getCache('conn-malformed')
    expect(cache.status).toBe('ready')
    expect(cache.databases).toEqual(['valid_db'])
    expect(cache.tables).toEqual({
      valid_db: [
        { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 100, dataSize: 1024 },
        {
          name: ' leading_space_table',
          engine: 'InnoDB',
          charset: 'utf8mb4',
          rowCount: 10,
          dataSize: 256,
        },
      ],
    })
    expect(cache.columns).toEqual({
      'valid_db.users': [
        { name: 'id', dataType: 'int' },
        { name: ' leading_space_column', dataType: 'varchar' },
      ],
    })
    expect(cache.views).toEqual({
      valid_db: [{ name: 'active_users' }],
    })
    expect(cache.routines).toEqual({
      valid_db: [
        { name: 'get_users', routineType: 'FUNCTION' },
        { name: ' leading_space_routine', routineType: 'FUNCTION' },
      ],
    })
    expect(cache.triggers).toEqual({
      valid_db: [{ name: 'before_insert_users' }],
    })
  })

  describe('refreshCacheInBackground', () => {
    it('updates cache with fresh data without invalidating existing data during fetch', async () => {
      // Hydrate stale data first
      hydrateFromSnapshot(
        JSON.stringify(
          mockMetadata({
            databases: ['stale_db'],
            tables: {
              stale_db: [
                {
                  name: 'old_table',
                  engine: 'InnoDB',
                  charset: 'utf8mb4',
                  rowCount: 10,
                  dataSize: 100,
                },
              ],
            },
          })
        ),
        'conn-bg'
      )

      expect(getCache('conn-bg').status).toBe('ready')
      expect(getCache('conn-bg').databases).toEqual(['stale_db'])

      // Set up a delayed fetch for fresh data
      let resolveRefresh: (() => void) | null = null
      mockFetchSchema().mockReturnValue(
        new Promise((resolve) => {
          resolveRefresh = () =>
            resolve(
              mockMetadata({
                databases: ['fresh_db'],
                tables: {
                  fresh_db: [
                    {
                      name: 'new_table',
                      engine: 'InnoDB',
                      charset: 'utf8mb4',
                      rowCount: 50,
                      dataSize: 500,
                    },
                  ],
                },
              })
            )
        })
      )

      const refreshPromise = refreshCacheInBackground('conn-bg')

      // While fetch is in progress, stale data is still available
      expect(getCache('conn-bg').status).toBe('ready')
      expect(getCache('conn-bg').databases).toEqual(['stale_db'])

      // Autocomplete should NOT block — getPendingLoad returns null
      expect(getPendingLoad('conn-bg')).toBeNull()

      resolveRefresh!()
      await refreshPromise

      // After refresh, fresh data replaces stale
      expect(getCache('conn-bg').status).toBe('ready')
      expect(getCache('conn-bg').databases).toEqual(['fresh_db'])
      expect(namesOf(getCache('conn-bg').tables['fresh_db'])).toEqual(['new_table'])
    })

    it('preserves existing cache when fetch fails (throws to caller)', async () => {
      hydrateFromSnapshot(
        JSON.stringify(mockMetadata({ databases: ['existing_db'] })),
        'conn-bg-err'
      )

      expect(getCache('conn-bg-err').status).toBe('ready')
      expect(getCache('conn-bg-err').databases).toEqual(['existing_db'])

      mockFetchSchema().mockRejectedValue(new Error('Network error'))

      await expect(refreshCacheInBackground('conn-bg-err')).rejects.toThrow('Network error')

      // Existing cache is preserved
      expect(getCache('conn-bg-err').status).toBe('ready')
      expect(getCache('conn-bg-err').databases).toEqual(['existing_db'])
    })

    it('discards result if cache was invalidated during fetch', async () => {
      hydrateFromSnapshot(
        JSON.stringify(mockMetadata({ databases: ['initial_db'] })),
        'conn-bg-inv'
      )

      let resolveRefresh: (() => void) | null = null
      mockFetchSchema().mockReturnValue(
        new Promise((resolve) => {
          resolveRefresh = () => resolve(mockMetadata({ databases: ['should_discard'] }))
        })
      )

      const refreshPromise = refreshCacheInBackground('conn-bg-inv')

      // Invalidate while fetch is in-flight
      invalidateCache('conn-bg-inv')
      expect(getCache('conn-bg-inv').status).toBe('empty')

      resolveRefresh!()
      await refreshPromise

      // The stale refresh result should be discarded — cache stays empty
      expect(getCache('conn-bg-inv').status).toBe('empty')
    })
  })

  describe('schema metadata snapshot lifecycle', () => {
    it('sanitizes views and triggers in the additive schema contract', () => {
      const sanitized = sanitizeSchemaMetadata(
        mockMetadata({
          databases: ['app_db', '', '  '],
          views: {
            app_db: [{ name: 'active_users' }, { name: '' }, null as never],
            '': [{ name: 'ignored_view' }],
          },
          triggers: {
            app_db: [{ name: 'before_insert_users' }, { name: '   ' }, undefined as never],
            '': [{ name: 'ignored_trigger' }],
          },
        })
      )

      expect(sanitized.databases).toEqual(['app_db'])
      expect(sanitized.views).toEqual({
        app_db: [{ name: 'active_users' }],
      })
      expect(sanitized.triggers).toEqual({
        app_db: [{ name: 'before_insert_users' }],
      })
    })
  })

  describe('getSearchableObjects', () => {
    it('returns flattened searchable objects with routine split and no events', () => {
      hydrateFromSnapshot(
        JSON.stringify(
          mockMetadata({
            databases: ['app_db'],
            tables: {
              app_db: [
                {
                  name: 'users',
                  engine: 'InnoDB',
                  charset: 'utf8mb4',
                  rowCount: 10,
                  dataSize: 100,
                },
              ],
            },
            views: {
              app_db: [{ name: 'active_users' }],
            },
            routines: {
              app_db: [
                { name: 'sync_users', routineType: 'PROCEDURE' },
                { name: 'count_users', routineType: 'FUNCTION' },
                { name: 'nightly_event', routineType: 'EVENT' },
              ],
            },
            triggers: {
              app_db: [{ name: 'before_insert_users' }],
            },
          })
        ),
        'conn-searchable'
      )

      expect(getSearchableObjects('conn-searchable')).toEqual([
        { database: 'app_db', objectType: 'table', name: 'users' },
        { database: 'app_db', objectType: 'view', name: 'active_users' },
        { database: 'app_db', objectType: 'procedure', name: 'sync_users' },
        { database: 'app_db', objectType: 'function', name: 'count_users' },
        { database: 'app_db', objectType: 'trigger', name: 'before_insert_users' },
      ])
    })
  })

  describe('setupSchemaInvalidationListener', () => {
    it('invalidates the connection cache and triggers a background refresh on event', async () => {
      hydrateFromSnapshot(
        JSON.stringify(
          mockMetadata({
            databases: ['stale_db'],
            tables: {
              stale_db: [
                {
                  name: 'old_table',
                  engine: 'InnoDB',
                  charset: 'utf8mb4',
                  rowCount: 1,
                  dataSize: 1,
                },
              ],
            },
          })
        ),
        'conn-event'
      )

      mockFetchSchema().mockResolvedValueOnce(
        mockMetadata({
          databases: ['fresh_db'],
          tables: {
            fresh_db: [
              {
                name: 'new_table',
                engine: 'InnoDB',
                charset: 'utf8mb4',
                rowCount: 2,
                dataSize: 2,
              },
            ],
          },
        })
      )

      const unlisten = await setupSchemaInvalidationListener()
      expect(unlisten).toBeTypeOf('function')

      await ipc.emit('schema-metadata-invalidated', {
        connectionId: 'conn-event',
        scope: 'connection',
        tables: [],
      })

      await vi.waitFor(() => {
        expect(getCache('conn-event').status).toBe('ready')
        expect(getCache('conn-event').databases).toEqual(['fresh_db'])
      })

      unlisten?.()
    })
  })

  describe('onSchemaCacheChange', () => {
    it('notifies listeners of the loading and ready writes of a load', async () => {
      const statuses: string[] = []
      const unsubscribe = onSchemaCacheChange((connectionId) =>
        statuses.push(`${connectionId}:${getCache(connectionId).status}`)
      )

      await loadCache(TEST_CONNECTION_ID)

      expect(statuses).toEqual(['conn-1:loading', 'conn-1:ready'])
      unsubscribe()
    })

    it('notifies listeners of a failed load', async () => {
      mockFetchSchema().mockRejectedValue(new Error('offline'))
      const listener = vi.fn()
      const unsubscribe = onSchemaCacheChange(listener)

      await loadCache(TEST_CONNECTION_ID)

      expect(listener.mock.calls).toEqual([[TEST_CONNECTION_ID], [TEST_CONNECTION_ID]])
      expect(getCache(TEST_CONNECTION_ID).status).toBe('error')
      unsubscribe()
    })
  })
})
