import type { AiModelInfo } from '../../lib/ai-commands'
import type { CopyProgress, CopyableObjects } from '../../lib/copy-to-host-commands'
import type { ResultExportProgress, RunExportStart } from '../../lib/export-commands'
import type { LogLevelFilter, LogPage } from '../../lib/log-commands'
import type { SnapshotSummary } from '../../lib/session-snapshot-commands'
import type { DumpJobProgress, ImportJobProgress } from '../../lib/sql-dump-commands'
import type { WindowBackdrop } from '../../lib/window-commands'
import type { OpenConnectionSession } from '../../types/connection'
import type { BlobValueResponse } from '../../types/schema'
import { AI_MODELS_BY_ENDPOINT, DEFAULT_AI_MODELS } from './ai-models'
import { DEFAULT_BLOB_VALUE, DEFAULT_BLOB_VALUE_BY_KEY } from './blob-value'
import { COMMAND_PALETTE_RECENTS_FIXTURE } from './command-palette'
import { DEFAULT_OPEN_CONNECTION_SESSIONS } from './connections'
import {
  COPY_TO_HOST_OBJECTS,
  COPY_TO_HOST_PROGRESS_COMPLETED,
  COPY_TO_HOST_START_JOB_ID,
  COPY_TO_HOST_TARGET_DATABASES,
} from './copy-to-host'
import {
  getExportLogsFixture as getDefaultExportLogsFixture,
  getLogsPageFixture as getDefaultLogsPageFixture,
} from './logs'
import { getOverrides, normalizeLookupKey } from './registry-state'
import { RESULT_EXPORT_JOB_ID, RESULT_EXPORT_PROGRESS_COMPLETED } from './result-export'
import { RUN_EXPORT_START } from './run-export'
import {
  DEFAULT_CREATED_SNAPSHOT_ID,
  DEFAULT_SNAPSHOT_STATE_JSON,
  DEFAULT_SNAPSHOT_SUMMARIES,
} from './snapshots'
import {
  DEFAULT_STATIC_FIXTURES,
  type PlaywrightStaticFixtureName,
  type PlaywrightStaticFixtures,
} from './static-fixtures'
import { DEFAULT_WINDOW_BACKDROP } from './window-chrome'

const DEFAULT_COPYABLE_OBJECTS_BY_KEY: Record<string, CopyableObjects> = {
  ecommerce_db: COPY_TO_HOST_OBJECTS,
  default: COPY_TO_HOST_OBJECTS,
}

const DEFAULT_TARGET_DATABASES_BY_KEY: Record<string, string[]> = {
  default: COPY_TO_HOST_TARGET_DATABASES,
}

const DEFAULT_COPY_TO_HOST_START_BY_KEY: Record<string, string> = {
  default: COPY_TO_HOST_START_JOB_ID,
}

const DEFAULT_COPY_PROGRESS_BY_KEY: Record<string, CopyProgress> = {
  [COPY_TO_HOST_START_JOB_ID]: COPY_TO_HOST_PROGRESS_COMPLETED,
  default: COPY_TO_HOST_PROGRESS_COMPLETED,
}

const DEFAULT_COPY_CANCEL_BY_KEY: Record<string, null> = {
  default: null,
}

const DEFAULT_RESULT_EXPORT_START_BY_KEY: Record<string, string> = {
  default: RESULT_EXPORT_JOB_ID,
}

const DEFAULT_RESULT_EXPORT_PROGRESS_BY_KEY: Record<string, ResultExportProgress> = {
  [RESULT_EXPORT_JOB_ID]: RESULT_EXPORT_PROGRESS_COMPLETED,
}

const DEFAULT_BLOB_VALUE_LOOKUP: Record<string, BlobValueResponse> = DEFAULT_BLOB_VALUE_BY_KEY
const DEFAULT_COMMAND_PALETTE_RECENTS_BY_KEY: Record<string, string> = {
  default: COMMAND_PALETTE_RECENTS_FIXTURE,
}

function getLogsPageLookupKey(
  page: number | null | undefined,
  level: LogLevelFilter | null | undefined
): string {
  const normalizedPage = Number.isFinite(page) && typeof page === 'number' && page > 0 ? page : 1
  const normalizedLevel = normalizeLookupKey(level ?? 'all')
  return `${normalizedLevel}__${normalizedPage}`
}

function getLogsExportLookupKey(
  startTimestamp: string | null | undefined,
  endTimestamp: string | null | undefined
): string {
  return `${normalizeLookupKey(startTimestamp)}__${normalizeLookupKey(endTimestamp)}`
}

export function getCopyableObjectsFixture(database: string | null | undefined): CopyableObjects {
  const databaseKey = normalizeLookupKey(database)
  const overrides = getOverrides()

  return (
    overrides.copyableObjects[databaseKey] ??
    DEFAULT_COPYABLE_OBJECTS_BY_KEY[databaseKey] ??
    overrides.copyableObjects.default ??
    DEFAULT_COPYABLE_OBJECTS_BY_KEY.default
  )
}

export function getTargetDatabasesFixture(): string[] {
  return getOverrides().targetDatabases.default ?? DEFAULT_TARGET_DATABASES_BY_KEY.default
}

export function getCopyToHostStartFixture(): string {
  return getOverrides().copyToHostStart.default ?? DEFAULT_COPY_TO_HOST_START_BY_KEY.default
}

export function getCopyProgressFixture(jobId: string | null | undefined): CopyProgress {
  const jobKey = normalizeLookupKey(jobId)
  const overrides = getOverrides()

  return (
    overrides.copyProgress[jobKey] ??
    DEFAULT_COPY_PROGRESS_BY_KEY[jobKey] ??
    overrides.copyProgress.default ??
    DEFAULT_COPY_PROGRESS_BY_KEY.default
  )
}

export function getCancelCopyFixture(jobId: string | null | undefined): null {
  const jobKey = normalizeLookupKey(jobId)
  const overrides = getOverrides()

  return (
    overrides.copyCancel[jobKey] ??
    DEFAULT_COPY_CANCEL_BY_KEY[jobKey] ??
    overrides.copyCancel.default ??
    DEFAULT_COPY_CANCEL_BY_KEY.default
  )
}

export function getResultExportStartFixture(): string {
  return getOverrides().resultExportStart.default ?? DEFAULT_RESULT_EXPORT_START_BY_KEY.default
}

export function getResultExportProgressFixture(
  jobId: string | null | undefined
): ResultExportProgress {
  const jobKey = normalizeLookupKey(jobId)
  const overrides = getOverrides()

  return (
    overrides.resultExportProgress[jobKey] ??
    DEFAULT_RESULT_EXPORT_PROGRESS_BY_KEY[jobKey] ??
    overrides.resultExportProgress.default ??
    RESULT_EXPORT_PROGRESS_COMPLETED
  )
}

export function getCancelResultExportFixture(jobId: string | null | undefined): null {
  const jobKey = normalizeLookupKey(jobId)
  const overrides = getOverrides()

  return overrides.resultExportCancel[jobKey] ?? overrides.resultExportCancel.default ?? null
}

export function getRunExportFixture(): RunExportStart {
  return getOverrides().runExport.default ?? RUN_EXPORT_START
}

export function getBlobValueFixture(column: string | null | undefined): BlobValueResponse {
  const columnKey = normalizeLookupKey(column)
  const overrides = getOverrides()

  return (
    overrides.blobValue[columnKey] ??
    DEFAULT_BLOB_VALUE_LOOKUP[columnKey] ??
    overrides.blobValue.default ??
    DEFAULT_BLOB_VALUE_LOOKUP.default ??
    DEFAULT_BLOB_VALUE
  )
}

export function getAiModelsFixture(endpoint: string | null | undefined): AiModelInfo[] {
  const endpointKey = String(endpoint ?? '').trim()
  return (
    getOverrides().aiModels[endpointKey] ?? AI_MODELS_BY_ENDPOINT[endpointKey] ?? DEFAULT_AI_MODELS
  )
}

export function getLogsPageFixture(
  page: number | null | undefined,
  level: LogLevelFilter | null | undefined
): LogPage {
  const lookupKey = getLogsPageLookupKey(page, level)

  return (
    getOverrides().logsPage[lookupKey] ??
    getDefaultLogsPageFixture(typeof page === 'number' ? page : 1, level ?? 'all')
  )
}

export function getExportLogsFixture(
  startTimestamp: string | null | undefined,
  endTimestamp: string | null | undefined
): number {
  const lookupKey = getLogsExportLookupKey(startTimestamp, endTimestamp)
  const overrides = getOverrides()

  return (
    overrides.logsExport[lookupKey] ??
    overrides.logsExport.default ??
    getDefaultExportLogsFixture(String(startTimestamp ?? ''), String(endTimestamp ?? ''))
  )
}

export function getSnapshotListFixture(): SnapshotSummary[] {
  return getOverrides().snapshotList.default ?? DEFAULT_SNAPSHOT_SUMMARIES
}

export function getSnapshotStateFixture(id: number | null | undefined): string | null {
  const idKey = normalizeLookupKey(id == null ? null : String(id))
  const snapshotOverrides = getOverrides().snapshotState
  if (idKey in snapshotOverrides) {
    return snapshotOverrides[idKey]
  }
  if ('default' in snapshotOverrides) {
    return snapshotOverrides.default
  }
  return DEFAULT_SNAPSHOT_STATE_JSON
}

export function getSnapshotCreatedIdFixture(): number {
  return getOverrides().snapshotCreatedId.default ?? DEFAULT_CREATED_SNAPSHOT_ID
}

export function getCommandPaletteRecentsFixture(): string {
  return (
    getOverrides().commandPaletteRecents.default ?? DEFAULT_COMMAND_PALETTE_RECENTS_BY_KEY.default
  )
}

export function getOpenConnectionSessionsFixture(): OpenConnectionSession[] {
  return getOverrides().openConnectionSessions.default ?? DEFAULT_OPEN_CONNECTION_SESSIONS
}

export function getWindowBackdropFixture(): WindowBackdrop {
  return getOverrides().windowBackdrop.default ?? DEFAULT_WINDOW_BACKDROP
}

export function getStaticFixture<TName extends PlaywrightStaticFixtureName>(
  name: TName
): PlaywrightStaticFixtures[TName] {
  return getOverrides().staticFixtures[name] ?? DEFAULT_STATIC_FIXTURES[name]
}

export function getAiDefaultSettingFixture(key: string): string | null {
  const aiDefaultSettings = getStaticFixture('aiDefaultSettings')
  const isAiSetting = key in aiDefaultSettings
  if (!isAiSetting) return null
  return aiDefaultSettings[key]
}

export function getSqlDumpProgressFixture(jobId: string | null | undefined): DumpJobProgress {
  return {
    ...getStaticFixture('sqlDumpProgress'),
    jobId: jobId ?? getStaticFixture('sqlDumpJobId'),
  }
}

export function getSqlImportProgressFixture(jobId: string | null | undefined): ImportJobProgress {
  return {
    ...getStaticFixture('sqlImportProgress'),
    jobId: jobId ?? getStaticFixture('sqlImportJobId'),
  }
}
