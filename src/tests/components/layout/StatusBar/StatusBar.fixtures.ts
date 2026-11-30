import type { RowActionProgress } from '../../../../stores/data-view/data-view-types'
import type { ConnectionIndexState } from '../../../../stores/schema-index-store'

export const WRITING_RUN_EXPORT_PROGRESS = {
  runFilePath: '/tmp/run.md',
  phase: 'writing' as const,
  statementNumber: 2,
  statementCount: 5,
  rowsWritten: 1_234_567,
  bytesWritten: 88_290_918,
}

export const QUERY_INFO_FIXTURES = {
  success: {
    totalRows: 42,
    viewRowCount: 42,
    executionTimeMs: 12,
    totalTimeMs: 150,
  },
  truncated: {
    totalRows: 100000,
    viewRowCount: 100000,
    executionTimeMs: 42,
    totalTimeMs: 51,
  },
  filtered: {
    totalRows: 12340,
    viewRowCount: 2340,
  },
  autoLimited: {
    totalRows: 1000,
    viewRowCount: 1000,
    appliedRowLimit: 1000,
  },
}

export const TABLE_COPY_ACTION = {
  total: 5,
  done: 2,
}

export const TABLE_FORM_EXECUTION_TIME_MS = 42

export const QUERY_PENDING_WORK_FIXTURES = {
  settledRowCount: 100000,
  copyTotal: 12340,
  copyDone: 4000,
  deleteRowAction: {
    actionId: 1,
    verb: 'Deleting',
    done: 1200,
    total: 4200,
    cancellable: false,
    visible: true,
  } satisfies RowActionProgress,
}

export const SCHEMA_INDEX_FIXTURES = {
  embeddingComplete: {
    status: 'building',
    phase: 'embedding',
    tablesDone: 10,
    tablesTotal: 10,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  readyComplete: {
    status: 'ready',
    phase: null,
    tablesDone: 10,
    tablesTotal: 10,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  embeddingHalfway: {
    status: 'building',
    phase: 'embedding',
    tablesDone: 5,
    tablesTotal: 10,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  errorConnectionLost: {
    status: 'error',
    phase: null,
    tablesDone: 5,
    tablesTotal: 10,
    lastBuildTimestamp: 0,
    error: 'Connection lost',
  } satisfies ConnectionIndexState,
  errorFailed: {
    status: 'error',
    phase: null,
    tablesDone: 5,
    tablesTotal: 10,
    lastBuildTimestamp: 0,
    error: 'Failed',
  } satisfies ConnectionIndexState,
  embeddingThreeOfTen: {
    status: 'building',
    phase: 'embedding',
    tablesDone: 3,
    tablesTotal: 10,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  loadingTwelveTables: {
    status: 'building',
    phase: 'loading_schema',
    tablesDone: 12,
    tablesTotal: 0,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  finalizingTwenty: {
    status: 'building',
    phase: 'finalizing',
    tablesDone: 20,
    tablesTotal: 20,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  loadingFourTables: {
    status: 'building',
    phase: 'loading_schema',
    tablesDone: 4,
    tablesTotal: 0,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  embeddingSevenOfFifteen: {
    status: 'building',
    phase: 'embedding',
    tablesDone: 7,
    tablesTotal: 15,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
  embeddingOneOfFive: {
    status: 'building',
    phase: 'embedding',
    tablesDone: 1,
    tablesTotal: 5,
    lastBuildTimestamp: 0,
  } satisfies ConnectionIndexState,
}
