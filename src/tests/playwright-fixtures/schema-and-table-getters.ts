import type { GenerateDdlResponse, SchemaMetadataFull } from '../../types/schema'
import { BIT_TEST_LIST_COLUMNS, BIT_TEST_TABLE_DATA } from './bit-test'
import { BLOB_SAMPLE_LIST_COLUMNS, BLOB_SAMPLE_TABLE_DATA } from './blob-sample'
import { COMMAND_PALETTE_SCHEMA_FIXTURE } from './command-palette'
import { DEFAULT_TABLE_DATA, DEFAULT_TABLE_LIST_COLUMNS } from './default-table'
import { JSON_ANALYZE_QUERY_RESULT, JSON_TABLE_DATA, JSON_TABLE_LIST_COLUMNS } from './json-table'
import {
  DEFAULT_OBJECT_BODY,
  DEFAULT_ROUTINE_PARAMETERS_WITH_RETURN_TYPE,
  FUNCTION_ROUTINE_PARAMETERS_WITH_RETURN_TYPE,
  OBJECT_BODY_BY_TYPE,
} from './object-editor'
import { ORDERS_FOREIGN_KEYS, ORDERS_LIST_COLUMNS, ORDERS_TABLE_DATA } from './orders'
import {
  BLOB_QUERY_RESULT,
  createCurrentDatabaseQueryResult,
  createLargeQueryResult,
  createTruncatedQueryResult,
  DEFAULT_EXECUTE_QUERY_RESULT,
  JSON_QUERY_RESULT,
  SCROLL_TEST_QUERY_RESULT,
} from './query-results'
import {
  getOverrideOrDefault,
  getOverrides,
  normalizeLookupKey,
  type QueryResultFixtureFactory,
} from './registry-state'
import { DEFAULT_SCHEMA_INFO, SCHEMA_INFO_BY_OBJECT_TYPE } from './schema-info'
import { DEFAULT_SCHEMA_OBJECTS_BY_TYPE } from './schema-objects'
import { SCROLL_TEST_TABLE_DATA } from './scroll-test'
import { TABLE_DDL_PREVIEW_BY_MODE } from './table-designer'
import type {
  PlaywrightAnalyzeQueryResult,
  PlaywrightForeignKey,
  PlaywrightListColumn,
  PlaywrightQueryResultFixture,
  PlaywrightRoutineParametersResponse,
  PlaywrightSchemaInfo,
  PlaywrightTableDataResult,
} from './types'
import { USER_STATS_VIEW_TABLE_DATA } from './user-stats-view'
import {
  USERS_ANALYZE_QUERY_RESULT,
  USERS_FOREIGN_KEYS,
  USERS_LIST_COLUMNS,
  USERS_TABLE_DATA,
} from './users'

const DEFAULT_TABLE_DATA_BY_TABLE: Record<string, PlaywrightTableDataResult> = {
  scroll_test: SCROLL_TEST_TABLE_DATA,
  users: USERS_TABLE_DATA,
  bit_test: BIT_TEST_TABLE_DATA,
  json_sample: JSON_TABLE_DATA,
  orders: ORDERS_TABLE_DATA,
  user_stats_view: USER_STATS_VIEW_TABLE_DATA,
  blob_sample: BLOB_SAMPLE_TABLE_DATA,
}

const DEFAULT_COLUMNS_BY_TABLE: Record<string, PlaywrightListColumn[]> = {
  users: USERS_LIST_COLUMNS,
  orders: ORDERS_LIST_COLUMNS,
  bit_test: BIT_TEST_LIST_COLUMNS,
  json_sample: JSON_TABLE_LIST_COLUMNS,
  blob_sample: BLOB_SAMPLE_LIST_COLUMNS,
}

const DEFAULT_FOREIGN_KEYS_BY_TABLE: Record<string, PlaywrightForeignKey[]> = {
  users: USERS_FOREIGN_KEYS,
  orders: ORDERS_FOREIGN_KEYS,
}

const DEFAULT_QUERY_RESULT_BY_KEY: Record<string, QueryResultFixtureFactory> = {
  current_database: (activeMockDb) => createCurrentDatabaseQueryResult(activeMockDb),
  scroll_test: () => SCROLL_TEST_QUERY_RESULT,
  large_result: () => createLargeQueryResult(),
  truncated_result: () => createTruncatedQueryResult(),
  json_sample: () => JSON_QUERY_RESULT,
  blob_sample: () => BLOB_QUERY_RESULT,
  default: () => DEFAULT_EXECUTE_QUERY_RESULT,
}

const DEFAULT_ANALYZE_QUERY_FOR_EDIT_BY_KEY: Record<string, PlaywrightAnalyzeQueryResult> = {
  json_sample: JSON_ANALYZE_QUERY_RESULT,
  default: USERS_ANALYZE_QUERY_RESULT,
}

const DEFAULT_SCHEMA_METADATA_FULL_BY_KEY: Record<string, SchemaMetadataFull> = {
  default: COMMAND_PALETTE_SCHEMA_FIXTURE,
}

function getQueryResultLookupKey(sql: string | null | undefined): string {
  const normalizedSql = String(sql ?? '').trim()

  if (/^\s*SELECT\s+DATABASE\s*\(\s*\)\s*;?\s*$/i.test(normalizedSql)) {
    return 'current_database'
  }

  if (/scroll_test/i.test(normalizedSql)) {
    return 'scroll_test'
  }

  if (/large_result/i.test(normalizedSql)) {
    return 'large_result'
  }

  if (/truncated_result/i.test(normalizedSql)) {
    return 'truncated_result'
  }

  if (/json_sample/i.test(normalizedSql)) {
    return 'json_sample'
  }

  if (/blob_sample/i.test(normalizedSql)) {
    return 'blob_sample'
  }

  return 'default'
}

export function getTableDataFixture(table: string | null | undefined): PlaywrightTableDataResult {
  const tableKey = normalizeLookupKey(table)

  return getOverrideOrDefault({
    overrideMap: getOverrides().tableData,
    defaultMap: DEFAULT_TABLE_DATA_BY_TABLE,
    key: tableKey,
    fallback: DEFAULT_TABLE_DATA,
  })
}

export function getColumnsFixture(table: string | null | undefined): PlaywrightListColumn[] {
  const tableKey = normalizeLookupKey(table)

  return getOverrideOrDefault({
    overrideMap: getOverrides().columns,
    defaultMap: DEFAULT_COLUMNS_BY_TABLE,
    key: tableKey,
    fallback: DEFAULT_TABLE_LIST_COLUMNS,
  })
}

export function getForeignKeysFixture(table: string | null | undefined): PlaywrightForeignKey[] {
  const tableKey = normalizeLookupKey(table)

  return getOverrideOrDefault({
    overrideMap: getOverrides().foreignKeys,
    defaultMap: DEFAULT_FOREIGN_KEYS_BY_TABLE,
    key: tableKey,
    fallback: [],
  })
}

export function getSchemaInfoFixture(objectType: string | null | undefined): PlaywrightSchemaInfo {
  const objectTypeKey = normalizeLookupKey(objectType)

  return getOverrideOrDefault({
    overrideMap: getOverrides().schemaInfo,
    defaultMap: SCHEMA_INFO_BY_OBJECT_TYPE,
    key: objectTypeKey,
    fallback: DEFAULT_SCHEMA_INFO,
  })
}

export function getSchemaObjectsFixture(objectType: string | null | undefined): string[] {
  const objectTypeKey = normalizeLookupKey(objectType)

  return getOverrideOrDefault({
    overrideMap: getOverrides().schemaObjects,
    defaultMap: DEFAULT_SCHEMA_OBJECTS_BY_TYPE,
    key: objectTypeKey,
    fallback: [],
  })
}

export function getQueryResultFixture(
  sql: string | null | undefined,
  activeMockDb: string | null
): PlaywrightQueryResultFixture {
  const queryKey = getQueryResultLookupKey(sql)
  const overrideFactory = getOverrides().queryResult[queryKey]
  const defaultFactory =
    DEFAULT_QUERY_RESULT_BY_KEY[queryKey] ?? DEFAULT_QUERY_RESULT_BY_KEY.default

  return (overrideFactory ?? defaultFactory)(activeMockDb)
}

export function getAnalyzeQueryForEditFixture(
  sql: string | null | undefined
): PlaywrightAnalyzeQueryResult {
  const queryKey = getQueryResultLookupKey(sql)
  return (
    getOverrides().analyzeQueryForEdit[queryKey] ??
    DEFAULT_ANALYZE_QUERY_FOR_EDIT_BY_KEY[queryKey] ??
    DEFAULT_ANALYZE_QUERY_FOR_EDIT_BY_KEY.default
  )
}

export function getObjectBodyFixture(objectType: string | null | undefined): string {
  const objectTypeKey = normalizeLookupKey(objectType)

  return getOverrideOrDefault({
    overrideMap: getOverrides().objectBody,
    defaultMap: OBJECT_BODY_BY_TYPE,
    key: objectTypeKey,
    fallback: DEFAULT_OBJECT_BODY,
  })
}

export function getRoutineParamsFixture(
  routineType: string | null | undefined
): PlaywrightRoutineParametersResponse {
  const routineTypeKey = normalizeLookupKey(routineType)

  return getOverrideOrDefault({
    overrideMap: getOverrides().routineParams,
    defaultMap: {
      function: FUNCTION_ROUTINE_PARAMETERS_WITH_RETURN_TYPE,
    },
    key: routineTypeKey,
    fallback: DEFAULT_ROUTINE_PARAMETERS_WITH_RETURN_TYPE,
  })
}

export function getSchemaMetadataFullFixture(): SchemaMetadataFull {
  return getOverrides().schemaMetadataFull.default ?? DEFAULT_SCHEMA_METADATA_FULL_BY_KEY.default
}

export function getTableDdlPreviewFixture(mode: string | null | undefined): GenerateDdlResponse {
  const modeKey = normalizeLookupKey(mode)

  return getOverrideOrDefault({
    overrideMap: getOverrides().tableDdlPreview,
    defaultMap: TABLE_DDL_PREVIEW_BY_MODE,
    key: modeKey,
    fallback: TABLE_DDL_PREVIEW_BY_MODE.default,
  })
}
