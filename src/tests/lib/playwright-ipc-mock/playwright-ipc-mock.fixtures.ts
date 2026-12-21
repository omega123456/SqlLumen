import type { AssistantEventPayload } from '../../../lib/ai-commands'
import type { CopyProgress } from '../../../lib/copy-to-host-commands'
import type { ResultExportProgress } from '../../../lib/export-commands'
import type { HistoryPage, SchemaMetadataFull, SchemaMetadataResponse } from '../../../types/schema'
import { COPY_TO_HOST_PROGRESS_COMPLETED } from '../../playwright-fixtures/copy-to-host'

export const FAILED_TURN: AssistantEventPayload = {
  kind: 'turnFinished',
  outcome: 'failed',
  finalRound: 0,
  roundLimit: 25,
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

export const MOCK_EFFECTIVE_SKILL_NAMES = [
  'connection:check-naming',
  'connection:explain-slow-query',
  'global:migration-review',
  'global:pii-scan',
]

export const MOCK_OVERRIDDEN = [
  {
    skill: {
      id: 3,
      scope: 'global',
      groupId: null,
      connectionId: null,
      name: 'explain-slow-query',
      description: 'Explain a slow query.',
      argumentHint: 'query',
      invocation: 'both',
      body: 'Explain the plan.',
      createdAt: '2026-12-14T09:00:00.000000+00:00',
      updatedAt: '2026-12-14T09:00:00.000000+00:00',
    },
    ownerLabel: 'Global',
    overriddenBy: 'Connection: Sample MySQL',
  },
]

export const MOCK_PREVIEW = {
  entries: [
    {
      scope: 'global',
      ownerLabel: 'Global',
      content:
        'Answer in British English.\nPrefer CTEs to nested subqueries.\nAlways show the SQL you ran.',
    },
    {
      scope: 'connection',
      ownerLabel: 'Sample MySQL',
      content:
        'Money columns are integers in pence; divide by 100 for pounds.\norders.status uses the codes in order_status.',
    },
  ],
  composed:
    'INSTRUCTIONS FROM THE USER\nThey apply in this order. When two conflict, follow the later one.\n\n[Global]\nAnswer in British English.\nPrefer CTEs to nested subqueries.\nAlways show the SQL you ran.\n\n[Connection: Sample MySQL]\nMoney columns are integers in pence; divide by 100 for pounds.\norders.status uses the codes in order_status.',
  tokens: 95,
}

export const MOCK_SAVED_SKILL = {
  id: null,
  scope: 'group',
  ownerId: 'grp-production',
  name: 'lock-check',
  description: 'Check for locks.',
  argumentHint: '',
  invocation: 'both',
  body: 'Look at locks.',
}

export const MOCK_SKILL_QUESTION = 'Use the /check-naming skill.'

export const MOCK_GLOBAL_TEXT = 'Be brief.'

export const MOCK_GLOBAL_PREVIEW = {
  entries: [{ scope: 'global', ownerLabel: 'Global', content: MOCK_GLOBAL_TEXT }],
  composed:
    'INSTRUCTIONS FROM THE USER\nThey apply in this order. When two conflict, follow the later one.\n\n[Global]\nBe brief.',
  tokens: 33,
}

export const MOCK_DELETED_SKILL_ID = 1

export const MOCK_REMAINING_SKILL_IDS = [2, 3, 4, 5]

export const HELD_REMOTE_CALL_DETAILS = {
  kind: 'remoteCall',
  label: 'search_documents',
  target: 'Operations handbook',
  statement: null,
  boundValues: [],
  timeLimitSeconds: null,
}
