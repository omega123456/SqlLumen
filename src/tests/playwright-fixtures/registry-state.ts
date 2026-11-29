import type { AiModelInfo } from '../../lib/ai-commands'
import type { CopyProgress, CopyableObjects } from '../../lib/copy-to-host-commands'
import type { ResultExportProgress, RunExportStart } from '../../lib/export-commands'
import type { LogLevelFilter, LogPage } from '../../lib/log-commands'
import type { SnapshotSummary } from '../../lib/session-snapshot-commands'
import type { DumpJobProgress, ImportJobProgress } from '../../lib/sql-dump-commands'
import type { WindowBackdrop } from '../../lib/window-commands'
import type { OpenConnectionSession } from '../../types/connection'
import type { BlobValueResponse, GenerateDdlResponse, SchemaMetadataFull } from '../../types/schema'
import type { PlaywrightStaticFixtureName, PlaywrightStaticFixtures } from './static-fixtures'
import type {
  PlaywrightAnalyzeQueryResult,
  PlaywrightForeignKey,
  PlaywrightListColumn,
  PlaywrightQueryResult,
  PlaywrightQueryResultFixture,
  PlaywrightResultWindow,
  PlaywrightRoutineParametersResponse,
  PlaywrightSchemaInfo,
  PlaywrightTableDataResult,
  PlaywrightViewSpec,
} from './types'

export type FixtureOverrideDomain =
  | 'tableData'
  | 'columns'
  | 'foreignKeys'
  | 'schemaInfo'
  | 'schemaObjects'
  | 'queryResult'
  | 'analyzeQueryForEdit'
  | 'objectBody'
  | 'routineParams'
  | 'copyableObjects'
  | 'targetDatabases'
  | 'copyToHostStart'
  | 'copyProgress'
  | 'copyCancel'
  | 'resultExportStart'
  | 'resultExportProgress'
  | 'resultExportCancel'
  | 'runExport'
  | 'blobValue'
  | 'aiModels'
  | 'logsPage'
  | 'logsExport'
  | 'snapshotList'
  | 'snapshotState'
  | 'snapshotCreatedId'
  | 'schemaMetadataFull'
  | 'commandPaletteRecents'
  | 'openConnectionSessions'
  | 'windowBackdrop'
  | 'tableDdlPreview'

export type QueryResultFixtureFactory = (
  activeMockDb: string | null
) => PlaywrightQueryResultFixture

export type FixtureOverrides = {
  tableData: Record<string, PlaywrightTableDataResult>
  columns: Record<string, PlaywrightListColumn[]>
  foreignKeys: Record<string, PlaywrightForeignKey[]>
  schemaInfo: Record<string, PlaywrightSchemaInfo>
  schemaObjects: Record<string, string[]>
  queryResult: Record<string, QueryResultFixtureFactory>
  analyzeQueryForEdit: Record<string, PlaywrightAnalyzeQueryResult>
  objectBody: Record<string, string>
  routineParams: Record<string, PlaywrightRoutineParametersResponse>
  copyableObjects: Record<string, CopyableObjects>
  targetDatabases: Record<string, string[]>
  copyToHostStart: Record<string, string>
  copyProgress: Record<string, CopyProgress>
  copyCancel: Record<string, null>
  resultExportStart: Record<string, string>
  resultExportProgress: Record<string, ResultExportProgress>
  resultExportCancel: Record<string, null>
  runExport: Record<string, RunExportStart>
  blobValue: Record<string, BlobValueResponse>
  aiModels: Record<string, AiModelInfo[]>
  logsPage: Record<string, LogPage>
  logsExport: Record<string, number>
  snapshotList: Record<string, SnapshotSummary[]>
  snapshotState: Record<string, string | null>
  snapshotCreatedId: Record<string, number>
  schemaMetadataFull: Record<string, SchemaMetadataFull>
  commandPaletteRecents: Record<string, string>
  openConnectionSessions: Record<string, OpenConnectionSession[]>
  windowBackdrop: Record<string, WindowBackdrop>
  tableDdlPreview: Record<string, GenerateDdlResponse>
  staticFixtures: Partial<PlaywrightStaticFixtures>
}

export type FixtureOverrideValueMap = {
  tableData: PlaywrightTableDataResult
  columns: PlaywrightListColumn[]
  foreignKeys: PlaywrightForeignKey[]
  schemaInfo: PlaywrightSchemaInfo
  schemaObjects: string[]
  queryResult: PlaywrightQueryResultFixture
  analyzeQueryForEdit: PlaywrightAnalyzeQueryResult
  objectBody: string
  routineParams: PlaywrightRoutineParametersResponse
  copyableObjects: CopyableObjects
  targetDatabases: string[]
  copyToHostStart: string
  copyProgress: CopyProgress
  copyCancel: null
  resultExportStart: string
  resultExportProgress: ResultExportProgress
  resultExportCancel: null
  runExport: RunExportStart
  blobValue: BlobValueResponse
  aiModels: AiModelInfo[]
  logsPage: LogPage
  logsExport: number
  snapshotList: SnapshotSummary[]
  snapshotState: string | null
  snapshotCreatedId: number
  schemaMetadataFull: SchemaMetadataFull
  commandPaletteRecents: string
  openConnectionSessions: OpenConnectionSession[]
  windowBackdrop: WindowBackdrop
  tableDdlPreview: GenerateDdlResponse
}

export interface ResultSlotArgs {
  tabId: string
  resultIndex: number
  queryId: string
}

export interface ExecuteQueryFixtureArgs {
  tabId: string
  sql: string
  activeMockDb: string | null
  viewSpec?: PlaywrightViewSpec | null
}

export interface ReexecuteFixtureArgs {
  tabId: string
  resultIndex: number
  sql: string
  viewSpec?: PlaywrightViewSpec | null
}

export interface SetResultViewFixtureArgs extends ResultSlotArgs {
  baseViewVersion: number
  viewSpec: PlaywrightViewSpec
}

export interface SetResultViewFixtureResult {
  viewVersion: number
  viewRowCount: number
  totalRows: number
  firstWindow: PlaywrightResultWindow
}

export interface FetchResultWindowFixtureArgs extends ResultSlotArgs {
  viewVersion: number
  offset: number
  limit: number
}

export type FetchResultWindowFixtureResult = PlaywrightResultWindow & {
  viewRowCount: number
  viewVersion: number
}

export interface RemoveResultRowsFixtureArgs extends ResultSlotArgs {
  baseViewVersion: number
  baseIndices: number[]
}

export interface RemoveResultRowsFixtureResult {
  viewVersion: number
  viewRowCount: number
  totalRows: number
}

export interface ResultWindowRequest {
  tabId: string
  resultIndex: number
  offset: number
  limit: number
}

export interface FetchTablePageFixtureArgs {
  tabId: string
  table: string
  page: number
}

export interface AppendResultRowFixtureArgs extends ResultSlotArgs {
  baseViewVersion: number
  row: unknown[]
}

export type FixtureRegistryApi = {
  getTableDataFixture: (table: string | null | undefined) => PlaywrightTableDataResult
  getColumnsFixture: (table: string | null | undefined) => PlaywrightListColumn[]
  getForeignKeysFixture: (table: string | null | undefined) => PlaywrightForeignKey[]
  getSchemaInfoFixture: (objectType: string | null | undefined) => PlaywrightSchemaInfo
  getSchemaObjectsFixture: (objectType: string | null | undefined) => string[]
  getQueryResultFixture: (
    sql: string | null | undefined,
    activeMockDb: string | null
  ) => PlaywrightQueryResultFixture
  executeQueryFixture: (args: ExecuteQueryFixtureArgs) => PlaywrightQueryResult
  executeMultiQueryFixture: (args: { tabId: string }) => { results: PlaywrightQueryResult[] }
  executeCallQueryFixture: (args: { tabId: string; sql: string }) => {
    results: PlaywrightQueryResult[]
  }
  reexecuteSingleResultFixture: (args: ReexecuteFixtureArgs) => PlaywrightQueryResult
  setResultViewFixture: (args: SetResultViewFixtureArgs) => SetResultViewFixtureResult
  fetchResultWindowFixture: (args: FetchResultWindowFixtureArgs) => FetchResultWindowFixtureResult
  removeResultRowsFixture: (args: RemoveResultRowsFixtureArgs) => RemoveResultRowsFixtureResult
  getResultWindowRequests: () => ResultWindowRequest[]
  getAnalyzeQueryForEditFixture: (sql: string | null | undefined) => PlaywrightAnalyzeQueryResult
  getObjectBodyFixture: (objectType: string | null | undefined) => string
  getRoutineParamsFixture: (
    routineType: string | null | undefined
  ) => PlaywrightRoutineParametersResponse
  getCopyableObjectsFixture: (database: string | null | undefined) => CopyableObjects
  getTargetDatabasesFixture: () => string[]
  getCopyToHostStartFixture: () => string
  getCopyProgressFixture: (jobId: string | null | undefined) => CopyProgress
  getCancelCopyFixture: (jobId: string | null | undefined) => null
  getResultExportStartFixture: () => string
  getRunExportFixture: () => RunExportStart
  getResultExportProgressFixture: (jobId: string | null | undefined) => ResultExportProgress
  getCancelResultExportFixture: (jobId: string | null | undefined) => null
  getBlobValueFixture: (column: string | null | undefined) => BlobValueResponse
  getAiModelsFixture: (endpoint: string | null | undefined) => AiModelInfo[]
  getLogsPageFixture: (
    page: number | null | undefined,
    level: LogLevelFilter | null | undefined
  ) => LogPage
  getExportLogsFixture: (
    startTimestamp: string | null | undefined,
    endTimestamp: string | null | undefined
  ) => number
  getSnapshotListFixture: () => SnapshotSummary[]
  getSnapshotStateFixture: (id: number | null | undefined) => string | null
  getSnapshotCreatedIdFixture: () => number
  getSchemaMetadataFullFixture: () => SchemaMetadataFull
  getCommandPaletteRecentsFixture: () => string
  getOpenConnectionSessionsFixture: () => OpenConnectionSession[]
  getWindowBackdropFixture: () => WindowBackdrop
  getTableDdlPreviewFixture: (mode: string | null | undefined) => GenerateDdlResponse
  getAiDefaultSettingFixture: (key: string) => string | null
  getSqlDumpProgressFixture: (jobId: string | null | undefined) => DumpJobProgress
  getSqlImportProgressFixture: (jobId: string | null | undefined) => ImportJobProgress
  getStaticFixture: <TName extends PlaywrightStaticFixtureName>(
    name: TName
  ) => PlaywrightStaticFixtures[TName]
  overrideStaticFixture: <TName extends PlaywrightStaticFixtureName>(
    name: TName,
    data: PlaywrightStaticFixtures[TName]
  ) => void
  overrideFixture: <TDomain extends FixtureOverrideDomain>(
    domain: TDomain,
    key: string,
    data: FixtureOverrideValueMap[TDomain]
  ) => void
  resetFixtureOverrides: () => void
}

function createEmptyFixtureOverrides(): FixtureOverrides {
  return {
    tableData: {},
    columns: {},
    foreignKeys: {},
    schemaInfo: {},
    schemaObjects: {},
    queryResult: {},
    analyzeQueryForEdit: {},
    objectBody: {},
    routineParams: {},
    copyableObjects: {},
    targetDatabases: {},
    copyToHostStart: {},
    copyProgress: {},
    copyCancel: {},
    resultExportStart: {},
    resultExportProgress: {},
    resultExportCancel: {},
    runExport: {},
    blobValue: {},
    aiModels: {},
    logsPage: {},
    logsExport: {},
    snapshotList: {},
    snapshotState: {},
    snapshotCreatedId: {},
    schemaMetadataFull: {},
    commandPaletteRecents: {},
    openConnectionSessions: {},
    windowBackdrop: {},
    tableDdlPreview: {},
    staticFixtures: {},
  }
}

let overrides = createEmptyFixtureOverrides()

export function getOverrides(): FixtureOverrides {
  return overrides
}

export function resetOverrides(): void {
  overrides = createEmptyFixtureOverrides()
}

export function normalizeLookupKey(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

export interface OverrideLookup<TKey extends string, TValue> {
  overrideMap: Record<string, TValue>
  defaultMap: Record<string, TValue>
  key: TKey
  fallback: TValue
}

export function getOverrideOrDefault<TKey extends string, TValue>(
  lookup: OverrideLookup<TKey, TValue>
): TValue {
  return lookup.overrideMap[lookup.key] ?? lookup.defaultMap[lookup.key] ?? lookup.fallback
}

export function overrideStaticFixture<TName extends PlaywrightStaticFixtureName>(
  name: TName,
  data: PlaywrightStaticFixtures[TName]
): void {
  overrides.staticFixtures[name] = data
}

export function overrideFixture<TDomain extends FixtureOverrideDomain>(
  domain: TDomain,
  key: string,
  data: FixtureOverrideValueMap[TDomain]
): void {
  const normalizedKey = normalizeLookupKey(key)

  if (!normalizedKey) {
    return
  }

  if (domain === 'queryResult') {
    overrides.queryResult[normalizedKey] = () => data as PlaywrightQueryResultFixture
    return
  }

  ;(overrides[domain] as Record<string, FixtureOverrideValueMap[TDomain]>)[normalizedKey] = data
}
