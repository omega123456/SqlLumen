import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import {
  playwrightIpcMockHandler,
  resetPlaywrightSessionAllocator,
} from '../../lib/playwright-ipc-mock'
import {
  overrideFixture,
  overrideStaticFixture,
  resetFixtureOverrides,
} from '../playwright-fixtures'
import {
  COPY_TO_HOST_OBJECTS,
  COPY_TO_HOST_TARGET_DATABASES,
} from '../playwright-fixtures/copy-to-host'
import { PLAYWRIGHT_MOCK_DATABASE } from '../playwright-fixtures/connections'
import { PROCESS_LIST } from '../playwright-fixtures/processlist'
import { USERS_ANALYZE_QUERY_RESULT } from '../playwright-fixtures/users'
import {
  COPY_TO_HOST_START_JOB_ID,
  DEFAULT_PAGE_SIZE,
  SQL_DUMP_JOB_ID,
  SQL_IMPORT_JOB_ID,
} from '../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../helpers/test-constants'
import type {
  MultiQueryResult,
  MultiQueryResultItem,
  SchemaMetadataFull,
  SchemaMetadataResponse,
} from '../../types/schema'
import {
  EXPECTED_CALL_QUERY_RESULTS,
  EXPECTED_CUSTOM_COPY_PROGRESS,
  EXPECTED_CUSTOM_RESULT_EXPORT_FAILED,
  EXPECTED_CUSTOM_RESULT_EXPORT_RUNNING,
  EXPECTED_DEFAULT_COPY_PROGRESS,
  EXPECTED_DEFAULT_RESULT_EXPORT_PROGRESS,
  EXPECTED_DESIGNER_COLUMN_NAMES,
  EXPECTED_DESIGNER_CREATED_AT_COLUMN,
  EXPECTED_DESIGNER_FK_COMPOSITE_FLAGS,
  EXPECTED_DESIGNER_ID_COLUMN,
  EXPECTED_DESIGNER_PROPERTIES,
  EXPECTED_DESIGNER_STATUS_COLUMN,
  EXPECTED_FILTERED_USER_COUNTS,
  EXPECTED_FIRST_WINDOW_BASE_INDICES,
  EXPECTED_LARGE_RESULT_FIRST_WINDOW_ROWS,
  EXPECTED_MULTI_QUERY_RESULTS,
  EXPECTED_REEXECUTE_USERS_RESULT,
  EXPECTED_REMOVED_ROWS_RESPONSE,
  EXPECTED_SORTED_USER_NAMES,
  EXPECTED_TAIL_WINDOW_BASE_INDICES,
  EXPECTED_TRUNCATED_CALL_RESULT,
  EXPECTED_UPDATER_DOWNLOAD_EVENTS,
  EXPECTED_USERS_TABLE_ROWS,
} from './playwright-ipc-mock.expected'
import {
  AI_CHAT_REQUEST_FIXTURE,
  CUSTOM_COPY_JOB_ID,
  CUSTOM_COPY_PROGRESS_OVERRIDE,
  CUSTOM_RESULT_EXPORT_FAILED_PROGRESS,
  CUSTOM_RESULT_EXPORT_JOB_ID,
  CUSTOM_RESULT_EXPORT_RUNNING_PROGRESS,
  OVERRIDDEN_HISTORY_PAGE,
  REMOVED_ROW_BASE_INDICES,
  SCHEMA_METADATA_FULL_OVERRIDE,
  SCHEMA_METADATA_OVERRIDE,
  STREAM_EVENT_HANDLERS,
} from './playwright-ipc-mock.fixtures'

const USERS_TABLE_PAGE_SIZE = 100
const SAMPLE_PNG_BYTE_LENGTH = 70
const SAMPLE_FILE_PATH = '/tmp/x'
const DEFAULT_RESULT_EXPORT_JOB_ID = 'result-export-job-1'
const MOCK_UPDATE_RID = 101
const MOCK_UPDATE_BYTES_RID = 201
const CUSTOM_ROW_LIMIT = 500
const LARGE_RESULT_TOTAL_ROWS = 12340
const TAIL_WINDOW_OFFSET = 3
const LARGE_WINDOW_REQUEST_LIMIT = 5000
const SMALL_WINDOW_REQUEST_LIMIT = 10
const SECOND_VIEW_VERSION = 2
const MOCK_EVENT_HANDLER_ID = 42
const OVERRIDDEN_HISTORY_TOTAL = 7
const DEFAULT_HISTORY_TOTAL = 3
const FIRST_PLAYWRIGHT_SESSION_ID = 'session-playwright-1'
const SECOND_PLAYWRIGHT_SESSION_ID = 'session-playwright-2'
const THIRD_PLAYWRIGHT_SESSION_ID = 'session-playwright-3'
const MOCK_DESIGNER_DATABASE = 'mock_db'
const PLUGIN_EVENT_LISTEN_COMMAND = 'plugin:event|listen'
const PLUGIN_EVENT_UNLISTEN_COMMAND = 'plugin:event|unlisten'

type PlaywrightWindow = typeof globalThis & {
  __PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__?: SchemaMetadataResponse
  __PLAYWRIGHT_UPDATE_OVERRIDE__?: { available?: boolean; version?: string }
}

function clearPlaywrightOverrides() {
  delete (globalThis as PlaywrightWindow).__PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__
  delete (globalThis as PlaywrightWindow).__PLAYWRIGHT_UPDATE_OVERRIDE__
}

describe('playwrightIpcMockHandler', () => {
  afterEach(() => {
    clearPlaywrightOverrides()
    resetFixtureOverrides()
  })

  it('returns the schema metadata override for fetch_schema_metadata when present', () => {
    ;(globalThis as PlaywrightWindow).__PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__ =
      SCHEMA_METADATA_OVERRIDE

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
    const result = playwrightIpcMockHandler('fetch_table_data', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        database: PLAYWRIGHT_MOCK_DATABASE,
        table: 'users',
        page: 1,
        pageSize: USERS_TABLE_PAGE_SIZE,
      },
    }) as Record<string, unknown>

    expect(result.currentPage).toBe(1)
    expect(result.pageSize).toBe(USERS_TABLE_PAGE_SIZE)
    expect(result.rows).toEqual(EXPECTED_USERS_TABLE_ROWS)
    expect(result).not.toHaveProperty('totalRows')
    expect(result).not.toHaveProperty('totalPages')
  })

  it('serves fetch_blob_value from the blob fixture', () => {
    const result = playwrightIpcMockHandler('fetch_blob_value', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        database: 'db',
        table: 'photos',
        column: 'photo',
        primaryKeyPairs: [['id', 1]],
      },
    }) as Record<string, unknown>

    expect(result.tooLarge).toBe(false)
    expect(typeof result.base64).toBe('string')
    expect(result.byteLength).toBe(SAMPLE_PNG_BYTE_LENGTH)
  })

  it('serves an overridden fetch_blob_value fixture keyed by column', () => {
    overrideFixture('blobValue', 'photo', { base64: null, byteLength: 0, tooLarge: false })
    const result = playwrightIpcMockHandler('fetch_blob_value', {
      payload: {
        column: 'photo',
      },
    }) as Record<string, unknown>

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
    const result = playwrightIpcMockHandler('list_copyable_objects', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        database: PLAYWRIGHT_MOCK_DATABASE,
      },
    }) as Record<string, unknown>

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

  it('serves the result export job from the fixture registry', () => {
    expect(playwrightIpcMockHandler('start_result_export', { payload: {} })).toBe(
      DEFAULT_RESULT_EXPORT_JOB_ID
    )
    expect(
      playwrightIpcMockHandler('get_result_export_progress', {
        jobId: DEFAULT_RESULT_EXPORT_JOB_ID,
      })
    ).toMatchObject(EXPECTED_DEFAULT_RESULT_EXPORT_PROGRESS)
    expect(
      playwrightIpcMockHandler('cancel_result_export', { jobId: DEFAULT_RESULT_EXPORT_JOB_ID })
    ).toBeNull()
  })

  it('serves overridden result export fixtures', () => {
    overrideFixture('resultExportStart', 'default', CUSTOM_RESULT_EXPORT_JOB_ID)
    overrideFixture(
      'resultExportProgress',
      CUSTOM_RESULT_EXPORT_JOB_ID,
      CUSTOM_RESULT_EXPORT_RUNNING_PROGRESS
    )
    overrideFixture('resultExportProgress', 'default', CUSTOM_RESULT_EXPORT_FAILED_PROGRESS)
    overrideFixture('resultExportCancel', 'default', null)

    expect(playwrightIpcMockHandler('start_result_export', { payload: {} })).toBe(
      CUSTOM_RESULT_EXPORT_JOB_ID
    )
    expect(
      playwrightIpcMockHandler('get_result_export_progress', {
        jobId: CUSTOM_RESULT_EXPORT_JOB_ID,
      })
    ).toMatchObject(EXPECTED_CUSTOM_RESULT_EXPORT_RUNNING)
    expect(
      playwrightIpcMockHandler('get_result_export_progress', { jobId: 'other-job' })
    ).toMatchObject(EXPECTED_CUSTOM_RESULT_EXPORT_FAILED)
    expect(
      playwrightIpcMockHandler('cancel_result_export', { jobId: CUSTOM_RESULT_EXPORT_JOB_ID })
    ).toBeNull()
  })

  it('returns completed copy progress by default', () => {
    expect(
      playwrightIpcMockHandler('get_copy_progress', { jobId: COPY_TO_HOST_START_JOB_ID })
    ).toMatchObject(EXPECTED_DEFAULT_COPY_PROGRESS)
  })

  it('returns a realistic table designer schema mock', () => {
    const result = playwrightIpcMockHandler('load_table_for_designer', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        database: MOCK_DESIGNER_DATABASE,
        tableName: 'users',
      },
    }) as Record<string, unknown>

    expect(result.tableName).toBe('users')
    expect(result.properties).toMatchObject(EXPECTED_DESIGNER_PROPERTIES)

    const columns = result.columns as Array<Record<string, unknown>>
    expect(columns.map((column) => column.name)).toEqual(EXPECTED_DESIGNER_COLUMN_NAMES)
    expect(columns[0]).toMatchObject(EXPECTED_DESIGNER_ID_COLUMN)
    expect(columns[3]).toMatchObject(EXPECTED_DESIGNER_STATUS_COLUMN)
    expect(columns[4]).toMatchObject(EXPECTED_DESIGNER_CREATED_AT_COLUMN)

    const foreignKeys = result.foreignKeys as Array<Record<string, unknown>>
    expect(foreignKeys.map((foreignKey) => foreignKey.isComposite)).toEqual(
      EXPECTED_DESIGNER_FK_COMPOSITE_FLAGS
    )
  })

  it('returns create-table DDL in create mode', () => {
    const result = playwrightIpcMockHandler('generate_table_ddl', {
      request: { mode: 'create' },
    }) as Record<string, unknown>

    expect(result.ddl).toContain('CREATE TABLE `mock_db`.`__new_table__`')
    expect(result.warnings).toEqual([])
  })

  it('returns alter-table DDL in alter mode', () => {
    const result = playwrightIpcMockHandler('generate_table_ddl', {
      request: { mode: 'alter' },
    }) as Record<string, unknown>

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

  it('returns null for updater and process plugin commands by default', () => {
    expect(playwrightIpcMockHandler('plugin:updater|check')).toBeNull()
    expect(playwrightIpcMockHandler('plugin:os|platform')).toBe('linux')
    expect(playwrightIpcMockHandler('plugin:process|relaunch')).toBeNull()
  })

  it('returns update metadata and install command mocks when overridden', () => {
    ;(globalThis as PlaywrightWindow).__PLAYWRIGHT_UPDATE_OVERRIDE__ = {
      available: true,
      version: '9.9.9',
    }

    const result = playwrightIpcMockHandler('plugin:updater|check') as {
      version: string
      rid: number
    }
    expect(result.version).toBe('9.9.9')
    expect(result.rid).toBe(MOCK_UPDATE_RID)

    const events: unknown[] = []
    const onEvent = {
      onmessage: (payload: unknown) => {
        events.push(payload)
      },
    }
    const installResult = playwrightIpcMockHandler('plugin:updater|download_and_install', {
      onEvent: onEvent,
      rid: MOCK_UPDATE_RID,
    })

    expect(installResult).toBeNull()
    expect(events).toEqual(EXPECTED_UPDATER_DOWNLOAD_EVENTS)

    const downloadResult = playwrightIpcMockHandler('plugin:updater|download', {
      onEvent: onEvent,
      rid: MOCK_UPDATE_RID,
    })
    expect(downloadResult).toBe(MOCK_UPDATE_BYTES_RID)
    expect(
      playwrightIpcMockHandler('plugin:updater|install', {
        updateRid: MOCK_UPDATE_RID,
        bytesRid: MOCK_UPDATE_BYTES_RID,
      })
    ).toBeNull()
  })

  it('returns a MultiQueryResult with 3 results for execute_multi_query', () => {
    const result = playwrightIpcMockHandler('execute_multi_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        statements: [
          'SELECT id, name FROM users',
          'SELECT product_id, price FROM products',
          "UPDATE users SET status = 'active' WHERE id = 1",
        ],
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    }) as MultiQueryResult

    expect(result.results).toEqual(EXPECTED_MULTI_QUERY_RESULTS)
  })

  it('returns a MultiQueryResult with 2 results for execute_call_query', () => {
    const result = playwrightIpcMockHandler('execute_call_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        sql: 'CALL sp_get_orders()',
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    }) as MultiQueryResult

    expect(result.results).toEqual(EXPECTED_CALL_QUERY_RESULTS)
  })

  it('returns a single MultiQueryResultItem for reexecute_single_result', () => {
    const result = playwrightIpcMockHandler('reexecute_single_result', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        resultIndex: 0,
        sql: 'SELECT id, name FROM users',
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    }) as MultiQueryResultItem

    expect(result).toEqual(EXPECTED_REEXECUTE_USERS_RESULT)
  })

  it('reexecute_single_result uses the provided sql in sourceSql', () => {
    const result = playwrightIpcMockHandler('reexecute_single_result', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        resultIndex: 1,
        sql: 'SELECT product_id FROM products',
        rowLimit: CUSTOM_ROW_LIMIT,
      },
    }) as MultiQueryResultItem

    expect(result.sourceSql).toBe('SELECT product_id FROM products')
  })

  it('execute_query returns a windowed response (first window, never the full result)', () => {
    const result = playwrightIpcMockHandler('execute_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: 'tab-w',
        sql: 'SELECT * FROM large_result',
        rowLimit: DEFAULT_PAGE_SIZE,
      },
    }) as Record<string, unknown> & { firstWindow: { rows: unknown[][]; baseIndices: number[] } }

    expect('rows' in result).toBe(false)
    expect(result.totalRows).toBe(LARGE_RESULT_TOTAL_ROWS)
    expect(result.viewRowCount).toBe(LARGE_RESULT_TOTAL_ROWS)
    expect(result.viewVersion).toBe(1)
    expect(result.truncated).toBe(false)
    expect(result.firstWindow.rows).toEqual(EXPECTED_LARGE_RESULT_FIRST_WINDOW_ROWS)
    expect(result.firstWindow.baseIndices).toEqual(EXPECTED_FIRST_WINDOW_BASE_INDICES)
  })

  it('serves windows, applies view specs with compare-and-swap and refuses stale windows', () => {
    const slot = { connectionId: TEST_CONNECTION_ID, tabId: 'tab-v', resultIndex: 0 }
    const executed = playwrightIpcMockHandler('execute_query', {
      payload: {
        ...slot,
        sql: 'SELECT * FROM users',
      },
    }) as { queryId: string }
    const queryId = executed.queryId

    const fetchedWindow = playwrightIpcMockHandler('fetch_result_window', {
      payload: {
        ...slot,
        queryId: queryId,
        viewVersion: 1,
        offset: TAIL_WINDOW_OFFSET,
        limit: LARGE_WINDOW_REQUEST_LIMIT,
      },
    }) as { offset: number; rows: unknown[][]; baseIndices: number[] }
    expect(fetchedWindow.offset).toBe(TAIL_WINDOW_OFFSET)
    expect(fetchedWindow.baseIndices).toEqual(EXPECTED_TAIL_WINDOW_BASE_INDICES)

    const sorted = playwrightIpcMockHandler('set_result_view', {
      payload: {
        ...slot,
        queryId: queryId,
        baseViewVersion: 1,
        viewSpec: { sort: { column: 'name', direction: 'asc' }, filters: [] },
      },
    }) as { viewVersion: number; firstWindow: { rows: unknown[][] } }
    expect(sorted.viewVersion).toBe(SECOND_VIEW_VERSION)
    expect(sorted.firstWindow.rows.map((row) => row[1])).toEqual(EXPECTED_SORTED_USER_NAMES)

    expect(() =>
      playwrightIpcMockHandler('set_result_view', {
        payload: {
          ...slot,
          queryId: queryId,
          baseViewVersion: 1,
          viewSpec: { sort: null, filters: [] },
        },
      })
    ).toThrow('view_superseded: current=2')
    expect(() =>
      playwrightIpcMockHandler('fetch_result_window', {
        payload: {
          ...slot,
          queryId: queryId,
          viewVersion: 1,
          offset: 0,
          limit: SMALL_WINDOW_REQUEST_LIMIT,
        },
      })
    ).toThrow(/^view_stale:/)
    expect(() =>
      playwrightIpcMockHandler('set_result_view', {
        payload: {
          ...slot,
          queryId: queryId,
          baseViewVersion: SECOND_VIEW_VERSION,
          viewSpec: { sort: { column: 'missing', direction: 'asc' }, filters: [] },
        },
      })
    ).toThrow(/missing/)

    const filtered = playwrightIpcMockHandler('set_result_view', {
      payload: {
        ...slot,
        queryId: queryId,
        baseViewVersion: SECOND_VIEW_VERSION,
        viewSpec: {
          sort: null,
          filters: [
            { column: 'status', operator: '==', value: 'active' },
            { column: 'gone', operator: '==', value: 'x' },
          ],
        },
      },
    }) as { viewRowCount: number; totalRows: number }
    expect(filtered).toMatchObject(EXPECTED_FILTERED_USER_COUNTS)
  })

  it('tombstones removed rows and serves rows by base index', () => {
    const slot = { connectionId: TEST_CONNECTION_ID, tabId: 'tab-d', resultIndex: 0 }
    const { queryId } = playwrightIpcMockHandler('execute_query', {
      payload: {
        ...slot,
        sql: 'SELECT * FROM users',
      },
    }) as { queryId: string }

    const removed = playwrightIpcMockHandler('remove_result_rows', {
      payload: {
        ...slot,
        queryId: queryId,
        baseViewVersion: 1,
        baseIndices: REMOVED_ROW_BASE_INDICES,
      },
    })
    expect(removed).toEqual(EXPECTED_REMOVED_ROWS_RESPONSE)

    expect(() =>
      playwrightIpcMockHandler('fetch_result_window', {
        payload: {
          ...slot,
          queryId: 'other-query',
          viewVersion: SECOND_VIEW_VERSION,
          offset: 0,
          limit: SMALL_WINDOW_REQUEST_LIMIT,
        },
      })
    ).toThrow(/Results were refreshed/)
    expect(() =>
      playwrightIpcMockHandler('fetch_result_window', {
        payload: {
          ...slot,
          tabId: 'no-such-tab',
          queryId: queryId,
          viewVersion: 1,
          offset: 0,
          limit: 1,
        },
      })
    ).toThrow(/^results_expired/)
  })

  it('serves a truncated CALL fixture with the call blocked reason', () => {
    const result = playwrightIpcMockHandler('execute_call_query', {
      payload: {
        connectionId: TEST_CONNECTION_ID,
        tabId: 'tab-c',
        sql: 'CALL sp_truncated_call()',
      },
    }) as { results: Array<Record<string, unknown>> }
    expect(result.results[0]).toMatchObject(EXPECTED_TRUNCATED_CALL_RESULT)
  })

  it('returns null for ai_chat (async streaming happens via events)', () => {
    const result = playwrightIpcMockHandler('ai_chat', {
      request: AI_CHAT_REQUEST_FIXTURE,
    })
    expect(result).toBeNull()
  })

  it('returns null for ai_cancel', () => {
    const result = playwrightIpcMockHandler('ai_cancel', {
      streamId: 'mock-stream-1',
    })
    expect(result).toBeNull()
  })

  it('returns null for invalidate_metadata_cache', () => {
    const result = playwrightIpcMockHandler('invalidate_metadata_cache', {
      connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
    })
    expect(result).toBeNull()
  })

  it('serves fetch_schema_metadata_full from the fixture registry with views and triggers', async () => {
    overrideFixture('schemaMetadataFull', 'default', SCHEMA_METADATA_FULL_OVERRIDE)

    const result = (await playwrightIpcMockHandler('fetch_schema_metadata_full', {
      connectionId: TEST_CONNECTION_ID,
    })) as SchemaMetadataFull

    expect(result.tables.fixture_db[0]?.name).toBe('fixture_table')
    expect(result.views.fixture_db).toEqual([{ name: 'fixture_view' }])
    expect(result.triggers.fixture_db).toEqual([{ name: 'fixture_trigger' }])
  })

  it('captures event listener callback IDs via plugin:event|listen', () => {
    const result = playwrightIpcMockHandler(PLUGIN_EVENT_LISTEN_COMMAND, {
      event: 'ai-stream-chunk',
      handler: MOCK_EVENT_HANDLER_ID,
      target: { kind: 'Any' },
    })
    expect(result).toBe(MOCK_EVENT_HANDLER_ID)
  })

  it('returns null for plugin:event|unlisten', () => {
    const result = playwrightIpcMockHandler(PLUGIN_EVENT_UNLISTEN_COMMAND, {
      event: 'ai-stream-chunk',
      eventId: MOCK_EVENT_HANDLER_ID,
    })
    expect(result).toBeNull()
  })

  it('serves AI setting defaults from the fixture registry and null for other keys', () => {
    expect(playwrightIpcMockHandler('get_setting', { key: 'ai.temperature' })).toBe('0.3')
    expect(playwrightIpcMockHandler('get_setting', { key: 'ai.endpoint' })).toBe('')
    expect(playwrightIpcMockHandler('get_setting', { key: 'theme' })).toBeNull()

    overrideStaticFixture('aiDefaultSettings', { 'ai.temperature': '0.9' })
    expect(playwrightIpcMockHandler('get_setting', { key: 'ai.temperature' })).toBe('0.9')
    expect(playwrightIpcMockHandler('get_setting', { key: 'ai.endpoint' })).toBeNull()
  })

  it('serves all settings with the command palette recents', () => {
    const settings = playwrightIpcMockHandler('get_all_settings') as Record<string, string>

    expect(settings.theme).toBe('system')
    expect(settings['ai.maxTokens']).toBe('2048')
    expect(typeof settings['commandPalette.recents']).toBe('string')
  })

  it('echoes the requested job id in dump and import progress', () => {
    expect(playwrightIpcMockHandler('get_dump_progress', { jobId: 'dump-7' })).toMatchObject({
      jobId: 'dump-7',
      status: 'completed',
    })
    expect(playwrightIpcMockHandler('get_dump_progress', {})).toMatchObject({
      jobId: SQL_DUMP_JOB_ID,
    })
    expect(playwrightIpcMockHandler('get_import_progress', { jobId: 'import-3' })).toMatchObject({
      jobId: 'import-3',
      status: 'running',
    })
    expect(playwrightIpcMockHandler('get_import_progress', {})).toMatchObject({
      jobId: SQL_IMPORT_JOB_ID,
    })
  })

  it('serves overridden table DDL previews keyed by mode', () => {
    overrideFixture('tableDdlPreview', 'create', {
      ddl: 'CREATE TABLE `t` (id INT);',
      warnings: [],
    })

    expect(playwrightIpcMockHandler('generate_table_ddl', { request: { mode: 'create' } })).toEqual(
      { ddl: 'CREATE TABLE `t` (id INT);', warnings: [] }
    )
  })

  it('serves overridden static fixtures until the overrides are reset', () => {
    overrideStaticFixture('processList', [])
    overrideStaticFixture('historyPage', OVERRIDDEN_HISTORY_PAGE)

    expect(playwrightIpcMockHandler('get_processlist', { sessionId: 's-1' })).toEqual([])
    expect(playwrightIpcMockHandler('clear_history', {})).toBe(OVERRIDDEN_HISTORY_TOTAL)

    resetFixtureOverrides()

    expect(playwrightIpcMockHandler('get_processlist', { sessionId: 's-1' })).toEqual(PROCESS_LIST)
    expect(playwrightIpcMockHandler('clear_history', {})).toBe(DEFAULT_HISTORY_TOTAL)
  })

  it('serves the derived exportable objects for every schema metadata database', () => {
    const exportable = playwrightIpcMockHandler('list_exportable_objects', {
      connectionId: TEST_CONNECTION_ID,
    }) as Array<{ name: string; tables: Array<{ name: string; objectType: string }> }>

    expect(exportable.map((database) => database.name)).toEqual([
      PLAYWRIGHT_MOCK_DATABASE,
      'analytics_db',
    ])
    expect(exportable[0].tables.map((table) => table.name)).toEqual([
      'users',
      'orders',
      'products',
      'bit_test',
      'user_stats_view',
    ])
  })

  describe('ai_chat streaming simulation', () => {
    type MockAiWindow = typeof window & {
      __mockAiThinking__?: boolean
      __mockAiError__?: boolean
      __TAURI_INTERNALS__: { runCallback: (id: number, data: unknown) => void }
    }

    type RunCallbackMock = Mock<(id: number, data: unknown) => void>

    function lastOf(events: string[]): string | undefined {
      return events[events.length - 1]
    }

    function listenToStreamEvents(): void {
      for (const [eventName, handlerId] of Object.entries(STREAM_EVENT_HANDLERS)) {
        playwrightIpcMockHandler(PLUGIN_EVENT_LISTEN_COMMAND, {
          event: eventName,
          handler: handlerId,
        })
      }
    }

    function unlistenStreamEvents(): void {
      for (const [eventName, handlerId] of Object.entries(STREAM_EVENT_HANDLERS)) {
        playwrightIpcMockHandler(PLUGIN_EVENT_UNLISTEN_COMMAND, {
          event: eventName,
          eventId: handlerId,
        })
      }
    }

    function emittedEvents(runCallback: RunCallbackMock): string[] {
      return runCallback.mock.calls.map(([, data]) => (data as { event: string }).event)
    }

    let runCallback: RunCallbackMock

    beforeEach(() => {
      vi.useFakeTimers()
      runCallback = vi.fn<(id: number, data: unknown) => void>()
      vi.spyOn((window as MockAiWindow).__TAURI_INTERNALS__, 'runCallback').mockImplementation(
        runCallback
      )
      listenToStreamEvents()
    })

    afterEach(() => {
      unlistenStreamEvents()
      delete (window as MockAiWindow).__mockAiThinking__
      delete (window as MockAiWindow).__mockAiError__
      vi.restoreAllMocks()
      vi.useRealTimers()
    })

    it('streams content chunks and then a done event', () => {
      playwrightIpcMockHandler('ai_chat', { request: { streamId: 'stream-content' } })
      vi.runAllTimers()

      const events = emittedEvents(runCallback)
      expect(events[0]).toBe('ai-stream-chunk')
      expect(lastOf(events)).toBe('ai-stream-done')
    })

    it('streams a thinking chunk before the content when thinking is simulated', () => {
      ;(window as MockAiWindow).__mockAiThinking__ = true

      playwrightIpcMockHandler('ai_chat', { request: { streamId: 'stream-thinking' } })
      vi.runAllTimers()

      const firstPayload = runCallback.mock.calls[0][1] as {
        payload: { kind: string; content: string }
      }
      expect(firstPayload.payload.kind).toBe('thinking')
      expect(lastOf(emittedEvents(runCallback))).toBe('ai-stream-done')
    })

    it('emits a stream error when the AI error is simulated', () => {
      ;(window as MockAiWindow).__mockAiError__ = true

      playwrightIpcMockHandler('ai_chat', { request: {} })
      vi.runAllTimers()

      expect(runCallback).toHaveBeenCalledWith(STREAM_EVENT_HANDLERS['ai-stream-error'], {
        event: 'ai-stream-error',
        payload: {
          streamId: 'mock-stream-id',
          error: 'Connection refused: unable to reach AI endpoint',
        },
      })
    })
  })

  describe('open_connection session allocation', () => {
    beforeEach(() => {
      resetPlaywrightSessionAllocator()
    })

    afterEach(() => {
      resetPlaywrightSessionAllocator()
    })

    it('returns session-playwright-1 for the first open_connection call', () => {
      const result = playwrightIpcMockHandler('open_connection', {
        payload: {
          connectionId: 'conn-playwright-1',
        },
      }) as { sessionId: string; serverVersion: string }

      expect(result.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
      expect(result.serverVersion).toBe('8.0.33-mock')
    })

    it('allocates distinct sequential session IDs for repeated open_connection calls', () => {
      const first = playwrightIpcMockHandler('open_connection', { payload: {} }) as {
        sessionId: string
      }
      const second = playwrightIpcMockHandler('open_connection', { payload: {} }) as {
        sessionId: string
      }
      const third = playwrightIpcMockHandler('open_connection', { payload: {} }) as {
        sessionId: string
      }

      expect(first.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
      expect(second.sessionId).toBe(SECOND_PLAYWRIGHT_SESSION_ID)
      expect(third.sessionId).toBe(THIRD_PLAYWRIGHT_SESSION_ID)
    })

    it('preserves the unchanged response shape across allocations', () => {
      const result = playwrightIpcMockHandler('open_connection', { payload: {} }) as Record<
        string,
        unknown
      >
      expect(Object.keys(result).sort()).toEqual(['lastConnectedAt', 'serverVersion', 'sessionId'])
    })

    it('resets the allocator so a fresh page load starts at session-playwright-1', () => {
      playwrightIpcMockHandler('open_connection', { payload: {} })
      playwrightIpcMockHandler('open_connection', { payload: {} })

      resetPlaywrightSessionAllocator()

      const afterReset = playwrightIpcMockHandler('open_connection', { payload: {} }) as {
        sessionId: string
      }
      expect(afterReset.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
    })
  })
})
