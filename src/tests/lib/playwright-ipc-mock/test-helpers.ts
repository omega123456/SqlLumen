import { playwrightIpcMockHandler } from '../../../lib/playwright-ipc-mock'
import { resetFixtureOverrides } from '../../playwright-fixtures'
import type { SchemaMetadataResponse } from '../../../types/schema'

export const USERS_TABLE_PAGE_SIZE = 100
export const SAMPLE_PNG_BYTE_LENGTH = 70
export const SAMPLE_FILE_PATH = '/tmp/x'
export const DEFAULT_RESULT_EXPORT_JOB_ID = 'result-export-job-1'
export const MOCK_UPDATE_RID = 101
export const MOCK_UPDATE_BYTES_RID = 201
export const CUSTOM_ROW_LIMIT = 500
export const LARGE_RESULT_TOTAL_ROWS = 12340
export const TAIL_WINDOW_OFFSET = 3
export const LARGE_WINDOW_REQUEST_LIMIT = 5000
export const SMALL_WINDOW_REQUEST_LIMIT = 10
export const SECOND_VIEW_VERSION = 2
export const MOCK_EVENT_HANDLER_ID = 42
export const OVERRIDDEN_HISTORY_TOTAL = 7
export const DEFAULT_HISTORY_TOTAL = 3
export const FIRST_PLAYWRIGHT_SESSION_ID = 'session-playwright-1'
export const SECOND_PLAYWRIGHT_SESSION_ID = 'session-playwright-2'
export const THIRD_PLAYWRIGHT_SESSION_ID = 'session-playwright-3'
export const MOCK_DESIGNER_DATABASE = 'mock_db'
export const PLUGIN_EVENT_LISTEN_COMMAND = 'plugin:event|listen'
export const PLUGIN_EVENT_UNLISTEN_COMMAND = 'plugin:event|unlisten'

export type PlaywrightWindow = typeof globalThis & {
  __PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__?: SchemaMetadataResponse
  __PLAYWRIGHT_UPDATE_OVERRIDE__?: { available?: boolean; version?: string }
}

export function playwrightGlobal(): PlaywrightWindow {
  return globalThis
}

export function invokeMock<TResult = Record<string, unknown>>(
  command: string,
  args?: Record<string, unknown>
): TResult {
  return playwrightIpcMockHandler(command, args) as TResult
}

export function clearPlaywrightOverrides() {
  delete playwrightGlobal().__PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__
  delete playwrightGlobal().__PLAYWRIGHT_UPDATE_OVERRIDE__
}

export function clearPlaywrightMockState(): void {
  clearPlaywrightOverrides()
  resetFixtureOverrides()
}
