import { describe, it, expect, beforeEach } from 'vitest'
import {
  loadCache,
  filterDatabases,
  filterTables,
  filterColumns,
  filterRoutines,
  hydrateFromSnapshot,
  getSearchableObjects,
} from '../../../../components/query-editor/schema-metadata-cache'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { mockFetchSchema, mockMetadata, namesOf, resetSchemaCacheMocks } from './test-helpers'
import {
  ORDERS_TABLE_META,
  SEARCHABLE_USERS_TABLE_META,
  USERS_TABLE_META,
} from './sanitization.fixtures'

beforeEach(() => {
  resetSchemaCacheMocks()
})

describe('schema-metadata-cache — filtering and search', () => {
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
          db1: [USERS_TABLE_META, ORDERS_TABLE_META],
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
          db1: [USERS_TABLE_META],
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

  describe('getSearchableObjects', () => {
    it('returns flattened searchable objects with routine split and no events', () => {
      hydrateFromSnapshot(
        JSON.stringify(
          mockMetadata({
            databases: ['app_db'],
            tables: { app_db: [SEARCHABLE_USERS_TABLE_META] },
            views: { app_db: [{ name: 'active_users' }] },
            routines: {
              app_db: [
                { name: 'sync_users', routineType: 'PROCEDURE' },
                { name: 'count_users', routineType: 'FUNCTION' },
                { name: 'nightly_event', routineType: 'EVENT' },
              ],
            },
            triggers: { app_db: [{ name: 'before_insert_users' }] },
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
})
