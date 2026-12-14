import type { AssistantEventPayload } from '../../../lib/ai-commands'
import type { CopyProgress } from '../../../lib/copy-to-host-commands'
import type { ResultExportProgress } from '../../../lib/export-commands'
import type { HistoryPage, SchemaMetadataFull, SchemaMetadataResponse } from '../../../types/schema'
import { COPY_TO_HOST_PROGRESS_COMPLETED } from '../../playwright-fixtures/copy-to-host'

export const FAILED_TURN: AssistantEventPayload = {
  kind: 'turnFinished',
  outcome: 'failed',
  finalRound: 0,
  readSummary: { successful: 0, limited: 0, unsuccessful: 0 },
  error: 'Connection refused: unable to reach AI endpoint',
}

export const SCHEMA_METADATA_OVERRIDE: SchemaMetadataResponse = {
  databases: ['valid_db'],
  tables: {
    valid_db: [
      {
        name: 'users',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 42,
        dataSize: 1024,
      },
    ],
  },
  columns: {
    'valid_db.users': [{ name: 'id', dataType: 'BIGINT' }],
  },
  routines: {
    valid_db: [{ name: 'get_users', routineType: 'FUNCTION' }],
  },
}

export const CUSTOM_COPY_JOB_ID = 'copy-job-custom'

export const CUSTOM_COPY_PROGRESS_OVERRIDE: CopyProgress = {
  ...COPY_TO_HOST_PROGRESS_COMPLETED,
  jobId: CUSTOM_COPY_JOB_ID,
  objectsTotal: 2,
  objectsDone: 2,
}

export const CUSTOM_RESULT_EXPORT_JOB_ID = 'job-custom'

export const CUSTOM_RESULT_EXPORT_RUNNING_PROGRESS: ResultExportProgress = {
  status: 'running',
  rowsWritten: 7,
  bytesWritten: 70,
  elapsedMs: 700,
  stoppedAtSheetLimit: false,
  error: null,
}

export const CUSTOM_RESULT_EXPORT_FAILED_PROGRESS: ResultExportProgress = {
  status: 'failed',
  rowsWritten: 0,
  bytesWritten: 0,
  elapsedMs: 0,
  stoppedAtSheetLimit: false,
  error: 'boom',
}

export const REMOVED_ROW_BASE_INDICES = [1, 3]

export const ASSISTANT_EVENT_HANDLER_ID = 901

export const SCHEMA_METADATA_FULL_OVERRIDE: SchemaMetadataFull = {
  databases: ['fixture_db'],
  tables: {
    fixture_db: [
      {
        name: 'fixture_table',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 10,
        dataSize: 2048,
      },
    ],
  },
  views: {
    fixture_db: [{ name: 'fixture_view' }],
  },
  columns: {
    'fixture_db.fixture_table': [{ name: 'id', dataType: 'BIGINT' }],
  },
  routines: {
    fixture_db: [{ name: 'fixture_proc', routineType: 'PROCEDURE' }],
  },
  triggers: {
    fixture_db: [{ name: 'fixture_trigger' }],
  },
  foreignKeys: {},
  indexes: {},
}

export const OVERRIDDEN_HISTORY_PAGE: HistoryPage = {
  entries: [],
  total: 7,
  page: 1,
  pageSize: 50,
}

export const MCP_DESTINATION_FIXTURE = {
  name: 'Runbooks',
  endpoint: 'https://runbooks.example.org/mcp',
  authentication: { kind: 'bearer' as const },
}
