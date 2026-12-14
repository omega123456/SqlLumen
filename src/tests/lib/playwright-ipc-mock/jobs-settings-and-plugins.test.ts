import { afterEach, describe, expect, it } from 'vitest'
import { playwrightIpcMockHandler } from '../../../lib/playwright-ipc-mock'
import {
  overrideFixture,
  overrideStaticFixture,
  resetFixtureOverrides,
} from '../../playwright-fixtures'
import { PLAYWRIGHT_MOCK_DATABASE } from '../../playwright-fixtures/connections'
import { PROCESS_LIST } from '../../playwright-fixtures/processlist'
import {
  COPY_TO_HOST_START_JOB_ID,
  SQL_DUMP_JOB_ID,
  SQL_IMPORT_JOB_ID,
} from '../../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import type { SchemaMetadataFull } from '../../../types/schema'
import {
  EXPECTED_CUSTOM_RESULT_EXPORT_FAILED,
  EXPECTED_CUSTOM_RESULT_EXPORT_RUNNING,
  EXPECTED_DEFAULT_COPY_PROGRESS,
  EXPECTED_DEFAULT_RESULT_EXPORT_PROGRESS,
  EXPECTED_UPDATER_DOWNLOAD_EVENTS,
} from './playwright-ipc-mock.expected'
import {
  CUSTOM_RESULT_EXPORT_FAILED_PROGRESS,
  CUSTOM_RESULT_EXPORT_JOB_ID,
  CUSTOM_RESULT_EXPORT_RUNNING_PROGRESS,
  MCP_DESTINATION_FIXTURE,
  OVERRIDDEN_HISTORY_PAGE,
  SCHEMA_METADATA_FULL_OVERRIDE,
} from './playwright-ipc-mock.fixtures'
import {
  DEFAULT_RESULT_EXPORT_JOB_ID,
  MOCK_UPDATE_RID,
  MOCK_UPDATE_BYTES_RID,
  MOCK_EVENT_HANDLER_ID,
  OVERRIDDEN_HISTORY_TOTAL,
  DEFAULT_HISTORY_TOTAL,
  FIRST_PLAYWRIGHT_SESSION_ID,
  PLUGIN_EVENT_LISTEN_COMMAND,
  PLUGIN_EVENT_UNLISTEN_COMMAND,
  playwrightGlobal,
  invokeMock,
  clearPlaywrightMockState,
} from './test-helpers'

describe('playwrightIpcMockHandler', () => {
  afterEach(() => {
    clearPlaywrightMockState()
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

  it('returns null for updater and process plugin commands by default', () => {
    expect(playwrightIpcMockHandler('plugin:updater|check')).toBeNull()
    expect(playwrightIpcMockHandler('plugin:os|platform')).toBe('linux')
    expect(playwrightIpcMockHandler('plugin:process|relaunch')).toBeNull()
  })

  it('returns update metadata and install command mocks when overridden', () => {
    playwrightGlobal().__PLAYWRIGHT_UPDATE_OVERRIDE__ = {
      available: true,
      version: '9.9.9',
    }

    const result = invokeMock<{ version: string; rid: number }>('plugin:updater|check')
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

  it('serves assistant access defaults and MCP server configuration commands', () => {
    expect(playwrightIpcMockHandler('assistant_access_defaults')).toEqual({
      allowSelect: false,
      requireApproval: true,
    })
    expect(
      playwrightIpcMockHandler('assistant_set_access_defaults', {
        payload: { allowSelect: true, requireApproval: false },
      })
    ).toEqual({ allowSelect: true, requireApproval: false })

    const configured = invokeMock<Array<{ id: string; destination: { name: string } }>>(
      'assistant_configure_mcp_server',
      { payload: { serverId: null, destination: MCP_DESTINATION_FIXTURE } }
    )
    expect(configured.map((server) => server.destination.name)).toContain('Runbooks')
  })

  it('returns null for invalidate_metadata_cache', () => {
    const result = playwrightIpcMockHandler('invalidate_metadata_cache', {
      connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
    })
    expect(result).toBeNull()
  })

  it('serves fetch_schema_metadata_full from the fixture registry with views and triggers', async () => {
    overrideFixture('schemaMetadataFull', 'default', SCHEMA_METADATA_FULL_OVERRIDE)

    const result = await invokeMock<Promise<SchemaMetadataFull>>('fetch_schema_metadata_full', {
      connectionId: TEST_CONNECTION_ID,
    })

    expect(result.tables.fixture_db[0]?.name).toBe('fixture_table')
    expect(result.views.fixture_db).toEqual([{ name: 'fixture_view' }])
    expect(result.triggers.fixture_db).toEqual([{ name: 'fixture_trigger' }])
  })

  it('captures event listener callback IDs via plugin:event|listen', () => {
    const result = playwrightIpcMockHandler(PLUGIN_EVENT_LISTEN_COMMAND, {
      event: 'assistant-event',
      handler: MOCK_EVENT_HANDLER_ID,
      target: { kind: 'Any' },
    })
    expect(result).toBe(MOCK_EVENT_HANDLER_ID)
  })

  it('returns null for plugin:event|unlisten', () => {
    const result = playwrightIpcMockHandler(PLUGIN_EVENT_UNLISTEN_COMMAND, {
      event: 'assistant-event',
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
    const settings = invokeMock<Record<string, string>>('get_all_settings')

    expect(settings.theme).toBe('system')
    expect(settings['ai.reasoningLevel']).toBe('medium')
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
    const exportable = invokeMock<
      Array<{ name: string; tables: Array<{ name: string; objectType: string }> }>
    >('list_exportable_objects', {
      connectionId: TEST_CONNECTION_ID,
    })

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
})
