import { windowedItem } from '../../helpers/query-test-utils'
import type { MultiQueryResult } from '../../../types/schema'
import type { RunExportProgress, RunOutcome } from '../../../types/run-export'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

export const RUN_ID = 'run-2'
export const RUN_FILE_PATH = '/tmp/sqllumen/agent-runs/run-2/run.md'
export const PROGRESS_POLL_WAIT_MS = 500
export const POST_FINISH_POLL_WAIT_MS = 2_000

export const TARGET = {
  connectionId: TEST_CONNECTION_ID,
  tabId: TEST_TAB_ID,
  statements: ['SELECT 1', 'SELECT missing', 'DROP TABLE t'],
}

export const PROGRESS: RunExportProgress = {
  runFilePath: RUN_FILE_PATH,
  phase: 'writing',
  statementNumber: 1,
  statementCount: 3,
  rowsWritten: 120_000,
  bytesWritten: 4_096,
}

export const TRUNCATED_RUN_ITEM = windowedItem({
  queryId: 'q1',
  columns: [{ name: 'n', dataType: 'BIGINT' }],
  totalRows: 100_000,
  exportedRowCount: 2_345_678,
})

export function runResult(outcome: RunOutcome): MultiQueryResult {
  return {
    results: [TRUNCATED_RUN_ITEM],
    runExport: { runFilePath: RUN_FILE_PATH, statementCount: 3, outcome: outcome },
  }
}

export const RUN_OUTCOME_CASES: [RunOutcome, 'warning' | 'error', string][] = [
  [{ kind: 'stopped', statementNumber: 2 }, 'warning', 'Run stopped at statement 2 of 3'],
  [
    { kind: 'writeFailed', statementNumber: 2, fileName: 'result-2.csv' },
    'error',
    "Run stopped: couldn't write result 2",
  ],
  [{ kind: 'failed', message: "Couldn't write the run file" }, 'warning', 'Run failed'],
]
