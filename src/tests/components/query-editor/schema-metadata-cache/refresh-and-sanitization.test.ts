import { describe, it, expect, beforeEach } from 'vitest'
import type { SchemaMetadataFull } from '../../../../types/schema'
import { createDeferred } from '../../../helpers/assertion-utils'
import {
  getCache,
  loadCache,
  invalidateCache,
  refreshCacheInBackground,
  getPendingLoad,
  hydrateFromSnapshot,
  sanitizeSchemaMetadata,
} from '../../../../components/query-editor/schema-metadata-cache'
import { mockFetchSchema, mockMetadata, namesOf, resetSchemaCacheMocks } from './test-helpers'
import {
  EXPECTED_SANITIZED_COLUMNS,
  EXPECTED_SANITIZED_ROUTINES,
  EXPECTED_SANITIZED_TABLES,
  EXPECTED_SANITIZED_TRIGGERS,
  EXPECTED_SANITIZED_VIEWS,
  MALFORMED_SCHEMA_METADATA,
  NEW_TABLE_META,
  OLD_TABLE_META,
} from './sanitization.fixtures'

beforeEach(() => {
  resetSchemaCacheMocks()
})

describe('schema-metadata-cache — refresh and sanitization', () => {
  it('filters malformed schema metadata entries before storing cache', async () => {
    mockFetchSchema().mockResolvedValue(MALFORMED_SCHEMA_METADATA)

    await loadCache('conn-malformed')

    const cache = getCache('conn-malformed')
    expect(cache.status).toBe('ready')
    expect(cache.databases).toEqual(['valid_db'])
    expect(cache.tables).toEqual(EXPECTED_SANITIZED_TABLES)
    expect(cache.columns).toEqual(EXPECTED_SANITIZED_COLUMNS)
    expect(cache.views).toEqual(EXPECTED_SANITIZED_VIEWS)
    expect(cache.routines).toEqual(EXPECTED_SANITIZED_ROUTINES)
    expect(cache.triggers).toEqual(EXPECTED_SANITIZED_TRIGGERS)
  })

  describe('refreshCacheInBackground', () => {
    it('updates cache with fresh data without invalidating existing data during fetch', async () => {
      hydrateFromSnapshot(
        JSON.stringify(
          mockMetadata({
            databases: ['stale_db'],
            tables: { stale_db: [OLD_TABLE_META] },
          })
        ),
        'conn-bg'
      )

      expect(getCache('conn-bg').status).toBe('ready')
      expect(getCache('conn-bg').databases).toEqual(['stale_db'])

      const deferredRefresh = createDeferred<SchemaMetadataFull>()
      mockFetchSchema().mockReturnValue(deferredRefresh.promise)

      const refreshPromise = refreshCacheInBackground('conn-bg')

      expect(getCache('conn-bg').status).toBe('ready')
      expect(getCache('conn-bg').databases).toEqual(['stale_db'])
      expect(getPendingLoad('conn-bg')).toBeNull()

      deferredRefresh.resolve(
        mockMetadata({
          databases: ['fresh_db'],
          tables: { fresh_db: [NEW_TABLE_META] },
        })
      )
      await refreshPromise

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

      expect(getCache('conn-bg-err').status).toBe('ready')
      expect(getCache('conn-bg-err').databases).toEqual(['existing_db'])
    })

    it('discards result if cache was invalidated during fetch', async () => {
      hydrateFromSnapshot(
        JSON.stringify(mockMetadata({ databases: ['initial_db'] })),
        'conn-bg-inv'
      )

      const deferredRefresh = createDeferred<SchemaMetadataFull>()
      mockFetchSchema().mockReturnValue(deferredRefresh.promise)

      const refreshPromise = refreshCacheInBackground('conn-bg-inv')

      invalidateCache('conn-bg-inv')
      expect(getCache('conn-bg-inv').status).toBe('empty')

      deferredRefresh.resolve(mockMetadata({ databases: ['should_discard'] }))
      await refreshPromise

      expect(getCache('conn-bg-inv').status).toBe('empty')
    })
  })

  describe('schema metadata snapshot lifecycle', () => {
    it('sanitizes views and triggers in the additive schema contract', () => {
      const appViews = [{ name: 'active_users' }, { name: '' }]
      Reflect.set(appViews, appViews.length, null)
      const appTriggers = [{ name: 'before_insert_users' }, { name: '   ' }]
      Reflect.set(appTriggers, appTriggers.length, undefined)

      const sanitized = sanitizeSchemaMetadata(
        mockMetadata({
          databases: ['app_db', '', '  '],
          views: {
            app_db: appViews,
            '': [{ name: 'ignored_view' }],
          },
          triggers: {
            app_db: appTriggers,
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
})
