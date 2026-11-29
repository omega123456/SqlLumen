import { afterEach, describe, expect, it } from 'vitest'
import { playwrightIpcMockHandler } from '../../../lib/playwright-ipc-mock'
import { overrideFixture } from '../../playwright-fixtures'
import {
  COPY_TO_HOST_OBJECTS,
  COPY_TO_HOST_TARGET_DATABASES,
} from '../../playwright-fixtures/copy-to-host'
import { PLAYWRIGHT_MOCK_DATABASE } from '../../playwright-fixtures/connections'
import { USERS_ANALYZE_QUERY_RESULT } from '../../playwright-fixtures/users'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  EXPECTED_CUSTOM_COPY_PROGRESS,
  EXPECTED_DESIGNER_COLUMN_NAMES,
  EXPECTED_DESIGNER_CREATED_AT_COLUMN,
  EXPECTED_DESIGNER_FK_COMPOSITE_FLAGS,
  EXPECTED_DESIGNER_ID_COLUMN,
  EXPECTED_DESIGNER_PROPERTIES,
  EXPECTED_DESIGNER_STATUS_COLUMN,
  EXPECTED_USERS_TABLE_ROWS,
} from './playwright-ipc-mock.expected'
import {
  CUSTOM_COPY_JOB_ID,
  CUSTOM_COPY_PROGRESS_OVERRIDE,
  SCHEMA_METADATA_OVERRIDE,
} from './playwright-ipc-mock.fixtures'
import {
  USERS_TABLE_PAGE_SIZE,
  SAMPLE_PNG_BYTE_LENGTH,
  SAMPLE_FILE_PATH,
  MOCK_DESIGNER_DATABASE,
  playwrightGlobal,
  invokeMock,
  clearPlaywrightMockState,
} from './test-helpers'

describe('playwrightIpcMockHandler', () => {
  afterEach(() => {
    clearPlaywrightMockState()
  })

  it('returns the schema metadata override for fetch_schema_metadata when present', () => {
    playwrightGlobal().__PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__ = SCHEMA_METADATA_OVERRIDE

    expect(
      playwrightIpcMockHandler('fetch_schema_metadata', { connectionId: TEST_CONNECTION_ID })
    ).toEqual(SCHEMA_METADATA_OVERRIDE)
  })

  it('returns table edit info for analyze_query_for_edit', () => {
    const result = playwrightIpcMockHandler('analyze_query_for_edit', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        sql: 'SELECT * FROM users',
      },
    })
    expect(result).toEqual(USERS_ANALYZE_QUERY_RESULT)
  })

  it('returns null for update_result_cell', () => {
    const result = playwrightIpcMockHandler('update_result_cell', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        rowIndex: 0,
        updates: { 1: 'new value' },
      },
    })
    expect(result).toBeNull()
  })

  it('returns available status for touch_results', () => {
    expect(
      playwrightIpcMockHandler('touch_results', {
        payload: { connectionId: TEST_CONNECTION_ID, tabId: TEST_TAB_ID },
      })
    ).toEqual({ status: 'available' })
  })

  it('returns fetch_table_data results without removed total fields', () => {
    const result = invokeMock('fetch_table_data', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        database: PLAYWRIGHT_MOCK_DATABASE,
        table: 'users',
        page: 1,
        pageSize: USERS_TABLE_PAGE_SIZE,
      },
    })

    expect(result.currentPage).toBe(1)
    expect(result.pageSize).toBe(USERS_TABLE_PAGE_SIZE)
    expect(result.rows).toEqual(EXPECTED_USERS_TABLE_ROWS)
    expect(result).not.toHaveProperty('totalRows')
    expect(result).not.toHaveProperty('totalPages')
  })

  it('serves fetch_blob_value from the blob fixture', () => {
    const result = invokeMock('fetch_blob_value', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        database: 'db',
        table: 'photos',
        column: 'photo',
        primaryKeyPairs: [['id', 1]],
      },
    })

    expect(result.tooLarge).toBe(false)
    expect(typeof result.base64).toBe('string')
    expect(result.byteLength).toBe(SAMPLE_PNG_BYTE_LENGTH)
  })

  it('serves an overridden fetch_blob_value fixture keyed by column', () => {
    overrideFixture('blobValue', 'photo', { base64: null, byteLength: 0, tooLarge: false })
    const result = invokeMock('fetch_blob_value', {
      payload: {
        column: 'photo',
      },
    })

    expect(result.base64).toBeNull()
  })

  it('serves list_schema_objects from the fixture registry by object type', () => {
    expect(
      playwrightIpcMockHandler('list_schema_objects', { payload: { objectType: 'table' } })
    ).toEqual(['users', 'orders', 'products', 'bit_test'])
    expect(
      playwrightIpcMockHandler('list_schema_objects', { payload: { objectType: 'event' } })
    ).toEqual([])
    expect(
      playwrightIpcMockHandler('list_schema_objects', { payload: { objectType: 'unknown' } })
    ).toEqual([])
    expect(playwrightIpcMockHandler('list_schema_objects', { payload: {} })).toEqual([])

    overrideFixture('schemaObjects', 'table', ['t1', 't2'])
    expect(
      playwrightIpcMockHandler('list_schema_objects', { payload: { objectType: 'table' } })
    ).toEqual(['t1', 't2'])
  })

  it('serves read_file_bytes as base64 and write_file_bytes as null', () => {
    expect(typeof playwrightIpcMockHandler('read_file_bytes', { path: SAMPLE_FILE_PATH })).toBe(
      'string'
    )
    expect(
      playwrightIpcMockHandler('write_file_bytes', {
        payload: { path: SAMPLE_FILE_PATH, base64: 'aGk=' },
      })
    ).toBeNull()
  })

  it('returns copy-to-host object fixtures for list_copyable_objects', () => {
    const result = invokeMock('list_copyable_objects', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        database: PLAYWRIGHT_MOCK_DATABASE,
      },
    })

    expect(result.tables).toEqual(COPY_TO_HOST_OBJECTS.tables)
    expect(result.procedures).toEqual(COPY_TO_HOST_OBJECTS.procedures)
  })

  it('returns target database fixtures for database listing', () => {
    const result = playwrightIpcMockHandler('list_databases', { connectionId: 'session-target' })

    expect(result).toEqual(COPY_TO_HOST_TARGET_DATABASES)
  })

  it('returns registry-backed copy progress fixtures', () => {
    overrideFixture('copyToHostStart', 'default', CUSTOM_COPY_JOB_ID)
    overrideFixture('copyProgress', CUSTOM_COPY_JOB_ID, CUSTOM_COPY_PROGRESS_OVERRIDE)

    expect(playwrightIpcMockHandler('start_copy_to_host', { params: {} })).toBe(CUSTOM_COPY_JOB_ID)
    expect(
      playwrightIpcMockHandler('get_copy_progress', { jobId: CUSTOM_COPY_JOB_ID })
    ).toMatchObject(EXPECTED_CUSTOM_COPY_PROGRESS)
    expect(playwrightIpcMockHandler('cancel_copy', { jobId: CUSTOM_COPY_JOB_ID })).toBeNull()
  })

  it('returns a realistic table designer schema mock', () => {
    const result = invokeMock<{
      tableName: string
      properties: Record<string, unknown>
      columns: Array<Record<string, unknown>>
      foreignKeys: Array<Record<string, unknown>>
    }>('load_table_for_designer', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        database: MOCK_DESIGNER_DATABASE,
        tableName: 'users',
      },
    })

    expect(result.tableName).toBe('users')
    expect(result.properties).toMatchObject(EXPECTED_DESIGNER_PROPERTIES)

    const columns = result.columns
    expect(columns.map((column) => column.name)).toEqual(EXPECTED_DESIGNER_COLUMN_NAMES)
    expect(columns[0]).toMatchObject(EXPECTED_DESIGNER_ID_COLUMN)
    expect(columns[3]).toMatchObject(EXPECTED_DESIGNER_STATUS_COLUMN)
    expect(columns[4]).toMatchObject(EXPECTED_DESIGNER_CREATED_AT_COLUMN)

    const foreignKeys = result.foreignKeys
    expect(foreignKeys.map((foreignKey) => foreignKey.isComposite)).toEqual(
      EXPECTED_DESIGNER_FK_COMPOSITE_FLAGS
    )
  })

  it('returns create-table DDL in create mode', () => {
    const result = invokeMock('generate_table_ddl', {
      request: { mode: 'create' },
    })

    expect(result.ddl).toContain('CREATE TABLE `mock_db`.`__new_table__`')
    expect(result.warnings).toEqual([])
  })

  it('returns alter-table DDL in alter mode', () => {
    const result = invokeMock('generate_table_ddl', {
      request: { mode: 'alter' },
    })

    expect(result.ddl).toContain('ALTER TABLE `mock_db`.`users`')
    expect(result.warnings).toEqual([])
  })

  it('returns undefined for apply_table_ddl', () => {
    const result = playwrightIpcMockHandler('apply_table_ddl', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        database: MOCK_DESIGNER_DATABASE,
        ddl: 'ALTER TABLE `users` MODIFY COLUMN `email` VARCHAR(320) NOT NULL;',
      },
    })

    expect(result).toBeUndefined()
  })
})
