import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SchemaMetadataFull } from '../../../../types/schema'
import { createDeferred } from '../../../helpers/assertion-utils'
import { ipc } from '../../../ipc-mock'
import {
  getCache,
  loadCache,
  invalidateCache,
  setupSchemaInvalidationListener,
  hydrateFromSnapshot,
  onSchemaCacheChange,
} from '../../../../components/query-editor/schema-metadata-cache'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { mockFetchSchema, mockMetadata, resetSchemaCacheMocks } from './test-helpers'
import { EVENT_NEW_TABLE_META, EVENT_OLD_TABLE_META } from './sanitization.fixtures'

beforeEach(() => {
  resetSchemaCacheMocks()
})

describe('schema-metadata-cache — loading and invalidation', () => {
  it('concurrent callers await the same in-flight fetch', async () => {
    const deferred = createDeferred<SchemaMetadataFull>()
    mockFetchSchema().mockReturnValue(deferred.promise)

    const p1 = loadCache('conn-concurrent')
    const p2 = loadCache('conn-concurrent')
    const p3 = loadCache('conn-concurrent')

    expect(mockFetchSchema()).toHaveBeenCalledExactlyOnceWith('conn-concurrent')

    deferred.resolve(mockMetadata({ databases: ['shared_db'] }))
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

  it('invalidateCache during in-flight load discards stale data', async () => {
    const deferredStale = createDeferred<SchemaMetadataFull>()
    mockFetchSchema().mockReturnValueOnce(deferredStale.promise)

    const stalePromise = loadCache('conn-race')
    expect(getCache('conn-race').status).toBe('loading')

    invalidateCache('conn-race')
    expect(getCache('conn-race').status).toBe('empty')

    deferredStale.resolve(
      mockMetadata({
        databases: ['stale_db'],
        routines: { stale_db: [{ name: 'old_routine', routineType: 'FUNCTION' }] },
      })
    )
    await stalePromise

    expect(getCache('conn-race').status).toBe('empty')
    expect(getCache('conn-race').routines).toEqual({})
  })

  it('invalidateCache during in-flight load discards stale error', async () => {
    const deferredStale = createDeferred<SchemaMetadataFull>()
    mockFetchSchema().mockReturnValueOnce(deferredStale.promise)

    const stalePromise = loadCache('conn-err-race')
    expect(getCache('conn-err-race').status).toBe('loading')

    invalidateCache('conn-err-race')
    expect(getCache('conn-err-race').status).toBe('empty')

    deferredStale.reject(new Error('Stale error'))
    await stalePromise

    expect(getCache('conn-err-race').status).toBe('empty')
  })

  it('fresh load succeeds after invalidation discards stale in-flight', async () => {
    const deferredStale = createDeferred<SchemaMetadataFull>()
    mockFetchSchema().mockReturnValueOnce(deferredStale.promise)

    const stalePromise = loadCache('conn-fresh')
    expect(getCache('conn-fresh').status).toBe('loading')

    invalidateCache('conn-fresh')

    deferredStale.resolve(mockMetadata({ databases: ['stale_db'] }))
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

  describe('setupSchemaInvalidationListener', () => {
    it('invalidates the connection cache and triggers a background refresh on event', async () => {
      hydrateFromSnapshot(
        JSON.stringify(
          mockMetadata({
            databases: ['stale_db'],
            tables: { stale_db: [EVENT_OLD_TABLE_META] },
          })
        ),
        'conn-event'
      )

      mockFetchSchema().mockResolvedValueOnce(
        mockMetadata({
          databases: ['fresh_db'],
          tables: { fresh_db: [EVENT_NEW_TABLE_META] },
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
